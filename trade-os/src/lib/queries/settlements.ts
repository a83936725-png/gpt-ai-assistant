import 'server-only';
import { db } from '../db';
import { D, sum } from '../calc';
import { isMonth } from '../dates';
import { isUuid } from '../validate';
import { SETTLEMENT_PAID_JOIN, allocatePaid, settlementPayStatusSql } from '../domain/accounting';

export const SETTLEMENT_SELECT = `
  select s.*, sup.name as supplier_name, sup.is_core, coalesce(sp.paid, 0) as paid, sp.last_paid_date,
         (s.total_amount - coalesce(sp.paid, 0)) as unpaid, ${settlementPayStatusSql} as pay_status,
         (select count(*)::int from settlement_items si where si.settlement_id = s.id) as item_count,
         lu.display_name as locked_by_name
    from settlements s
    join suppliers sup on sup.id = s.supplier_id
    left join users lu on lu.id = s.locked_by
    ${SETTLEMENT_PAID_JOIN}
   where s.deleted_at is null`;

export interface StFilters { supplier?: string; period?: string; status?: string; pay?: string; reconcile?: string }

export async function listSettlements(f: StFilters) {
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where: string[] = [];
  if (isUuid(f.supplier)) where.push(`s.supplier_id = ${p(f.supplier)}`);
  if (isMonth(f.period)) where.push(`s.period = ${p(f.period)}`);
  if (f.status === 'draft' || f.status === 'locked') where.push(`s.status = ${p(f.status)}`);
  if (f.pay && ['unpaid', 'partial', 'paid'].includes(f.pay)) where.push(`${settlementPayStatusSql} = ${p(f.pay)}`);
  if (f.pay === 'open') where.push(`${settlementPayStatusSql} <> 'paid'`);
  if (f.reconcile && ['pending', 'matched', 'difference'].includes(f.reconcile)) where.push(`s.reconcile_status = ${p(f.reconcile)}`);
  return db.q<any>(
    `${SETTLEMENT_SELECT}${where.length ? ` and ${where.join(' and ')}` : ''}
     order by s.period desc, sup.is_core desc, sup.sort_order, sup.name, s.currency limit 300`,
    params,
  );
}

/** 每家廠商「尚未進入結帳單」的應付（依幣別分開） */
export async function unsettledBySupplier() {
  return db.q<any>(
    `select p.supplier_id, s.name as supplier_name, s.is_core, p.currency, count(*)::int as n, sum(p.amount) as amount,
            min(sh.actual_ship_date) as first_ship
       from payables p join suppliers s on s.id = p.supplier_id join orders o on o.id = p.order_id
       join inquiries i on i.id = o.inquiry_id join shipments sh on sh.order_id = o.id
      where p.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled'
        and not exists (select 1 from settlement_items si where si.payable_id = p.id)
      group by p.supplier_id, s.name, s.is_core, s.sort_order, p.currency
      order by s.is_core desc, s.sort_order, s.name, p.currency`,
  );
}

/** 已結帳但未付清的金額（依廠商、幣別） */
export async function unpaidSettledBySupplier() {
  return db.q<any>(
    `select supplier_id, supplier_name, currency, sum(unpaid) as unpaid, count(*)::int as n, min(due_date) as next_due
       from (${SETTLEMENT_SELECT}) x where pay_status <> 'paid' and x.status = 'locked' group by supplier_id, supplier_name, currency`,
  );
}

export async function settlementDetail(id: string) {
  const s = await db.one<any>(`${SETTLEMENT_SELECT} and s.id = $1`, [id]);
  if (!s) return null;
  const [items, adjustments, payments] = await Promise.all([
    db.q<any>(
      `select si.*, p.order_id, (select sum(amount) from settlement_adjustments a where a.settlement_item_id = si.id) as adj
         from settlement_items si join payables p on p.id = si.payable_id where si.settlement_id = $1
        order by si.snapshot->>'basis_date', si.snapshot->>'order_no'`,
      [id],
    ),
    db.q<any>(
      `select a.*, u.display_name as by_name, si.snapshot->>'order_no' as order_no from settlement_adjustments a
         left join users u on u.id = a.created_by left join settlement_items si on si.id = a.settlement_item_id
        where a.settlement_id = $1 order by a.created_at`,
      [id],
    ),
    db.q<any>(
      `select p.*, u.display_name as by_name, v.display_name as void_name from payments p left join users u on u.id = p.created_by
         left join users v on v.id = p.voided_by where p.settlement_id = $1 order by p.paid_date, p.created_at`,
      [id],
    ),
  ]);
  // 每筆明細金額（含針對這筆的調整）；付款依明細順序分配，用來顯示每筆的已付／未付
  const lines = items.map((it) => ({ ...it, line_total: D(it.amount).add(D(it.adj)).toFixed(2) }));
  const generalAdj = sum(adjustments.filter((a) => !a.settlement_item_id).map((a) => a.amount));
  // 整張單的調整：正數視為一筆額外明細；負數（折讓）視為已抵付
  const alloc = allocatePaid(
    [...lines.map((l) => ({ id: l.id, amount: l.line_total })), { id: '_general', amount: D(generalAdj).gt(0) ? generalAdj : '0' }],
    D(s.paid).add(D(generalAdj).lt(0) ? D(generalAdj).neg() : 0).toFixed(2),
  );
  const totals = {
    pieces: lines.reduce((n, l) => n + Number(l.snapshot?.pieces ?? 0), 0),
    weight: sum(lines.map((l) => l.snapshot?.weight_kg), 3),
    cbm: sum(lines.map((l) => l.snapshot?.cbm), 6),
    freight: sum(lines.map((l) => l.freight_amount)),
    extra: sum(lines.map((l) => l.extra_amount)),
    items: sum(lines.map((l) => l.amount)),
    adjustments: String(s.adjustment_total),
    total: String(s.total_amount),
  };
  return {
    s,
    lines: lines.map((l) => ({ ...l, ...(alloc.get(l.id) ?? { paid: '0.00', unpaid: l.line_total }) })),
    adjustments,
    payments,
    totals,
    generalAdj,
  };
}
