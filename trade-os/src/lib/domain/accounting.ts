/**
 * 帳務規則：
 * - 只有「已成交」且「已出貨」的案件才會產生正式應收（客戶請款）與應付（廠商結帳）。
 * - 未成交、已取消的詢價永遠不會進入帳務。
 * - 出貨不會自動標記已請款／已收款，一定要使用者按下確認。
 * - 應收在「待請款」且沒有收款紀錄前，金額會跟著出貨的實際銷售金額更新；之後就固定，改動要另外記錄。
 * - 應付在還沒進入結帳單前，金額跟著出貨的實際運費更新；進入結帳單後要用結帳單的「金額調整」。
 */
import 'server-only';
import type { Db } from '../db';
import { addDays, dayInMonth, addMonths, settlementPeriod, today as todayFn } from '../dates';
import { D, money, sum } from '../calc';
import { nextNo } from '../numbering';
import { audit } from '../audit';
import type { SessionUser } from '../auth';
import { getSettings } from '../settings';
import { UserError } from '../errors';

// ───────────── 應收 ─────────────
export const AR_RECEIVED_JOIN = `left join (
  select receivable_id, sum(amount) as received, max(paid_date) as last_paid_date
    from payments where direction = 'in' and voided_at is null group by receivable_id
) rp on rp.receivable_id = r.id`;

/** 請款狀態（$n = 今天）：已收款 > 逾期 > 部分收款 > 已請款 > 待請款 */
export const arStatusSql = (todayParam: string) => `(case
  when r.amount > 0 and coalesce(rp.received, 0) >= r.amount then 'paid'
  when r.billed_date is not null and r.due_date is not null and r.due_date < ${todayParam} then 'overdue'
  when coalesce(rp.received, 0) > 0 then 'partial'
  when r.billed_date is not null then 'billed'
  else 'to_bill' end)`;

export const AR_SELECT = (todayParam: string) => `
  select r.*, c.name as customer_name, o.order_no, o.inquiry_id, i.inquiry_no, i.product_name, i.direction, i.transport_mode,
         sh.actual_ship_date, coalesce(rp.received, 0) as received, rp.last_paid_date,
         (r.amount - coalesce(rp.received, 0)) as outstanding, ${arStatusSql(todayParam)} as status
    from receivables r
    join customers c on c.id = r.customer_id
    join orders o on o.id = r.order_id
    join inquiries i on i.id = o.inquiry_id
    left join shipments sh on sh.order_id = o.id
    ${AR_RECEIVED_JOIN}
   where r.deleted_at is null`;

/** 依客戶請款週期建議請款日：每筆出貨→出貨日；月結→出貨日當月（或下個月）的請款日 */
export function plannedBillDate(shipDate: string, cycle: string, billingDay: number | null): string {
  if (cycle !== 'monthly') return shipDate;
  const month = shipDate.slice(0, 7);
  const day = billingDay || 31;
  const thisMonth = dayInMonth(month, day);
  return thisMonth >= shipDate ? thisMonth : dayInMonth(addMonths(month, 1), day);
}

// ───────────── 應付 ─────────────
export const basisColumn = (basis: string) => (
  basis === 'arrival_date' ? 'sh.actual_arrival_date' : basis === 'confirmed_date' ? 'o.confirmed_date' : 'sh.actual_ship_date'
);

/** 出貨後建立（或同步）應收與應付。回傳是否有建立新的帳務。 */
export async function syncAccounting(t: Db, orderId: string, user: SessionUser): Promise<{ created: boolean }> {
  const o = await t.one<any>(
    `select o.*, sh.id as shipment_id, sh.actual_ship_date, sh.actual_sales_amount, sh.sales_rate as sh_sales_rate,
            sh.actual_freight, sh.extra_cost, sh.cost_currency, sh.cost_rate,
            c.billing_cycle, c.billing_day, c.payment_terms_days, i.status as inquiry_status
       from orders o join shipments sh on sh.order_id = o.id join customers c on c.id = o.customer_id
       join inquiries i on i.id = o.inquiry_id
      where o.id = $1 and o.deleted_at is null`,
    [orderId],
  );
  if (!o || !o.actual_ship_date) return { created: false };
  if (o.inquiry_status === 'cancelled') return { created: false };
  let created = false;

  // 應收
  const salesAmount = money(o.actual_sales_amount ?? o.sales_amount).toFixed(2);
  const ar = await t.one<any>(
    `select r.*, coalesce((select sum(amount) from payments p where p.receivable_id = r.id and p.voided_at is null), 0) as received
       from receivables r where r.order_id = $1`,
    [orderId],
  );
  if (!ar) {
    const no = await nextNo(t, 'receivable', o.actual_ship_date);
    const row = await t.one<{ id: string }>(
      `insert into receivables (receivable_no, order_id, customer_id, currency, exchange_rate, amount, planned_bill_date, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $8) returning id`,
      [no, orderId, o.customer_id, o.sales_currency, o.sh_sales_rate || o.sales_rate, salesAmount,
        plannedBillDate(o.actual_ship_date, o.billing_cycle, o.billing_day), user.id],
    );
    await audit(t, user, { action: 'create', entity: 'receivable', id: row!.id, summary: `出貨後建立應收 ${no}：${o.sales_currency} ${salesAmount}（待請款）` });
    created = true;
  } else if (!ar.billed_date && D(ar.received).isZero() && !ar.deleted_at && D(ar.amount).cmp(salesAmount) !== 0) {
    await t.q('update receivables set amount = $2, exchange_rate = $3, updated_at = now(), updated_by = $4 where id = $1',
      [ar.id, salesAmount, o.sh_sales_rate || o.sales_rate, user.id]);
    await audit(t, user, { action: 'update', entity: 'receivable', id: ar.id, summary: `依出貨實際銷售金額更新應收`, before: { amount: ar.amount }, after: { amount: salesAmount } });
  }

  // 應付
  const freight = money(o.actual_freight ?? (o.cost_currency === o.est_cost_currency ? o.est_cost : 0)).toFixed(2);
  const extra = money(o.extra_cost).toFixed(2);
  const total = sum([freight, extra]);
  const ap = await t.one<any>(
    `select p.*, si.id as item_id from payables p left join settlement_items si on si.payable_id = p.id where p.order_id = $1`,
    [orderId],
  );
  if (!ap) {
    const row = await t.one<{ id: string }>(
      `insert into payables (order_id, supplier_id, currency, exchange_rate, freight_amount, extra_amount, amount)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [orderId, o.supplier_id, o.cost_currency, o.cost_rate, freight, extra, total],
    );
    await audit(t, user, { action: 'create', entity: 'payable', id: row!.id, summary: `出貨後建立應付：${o.cost_currency} ${total}（待結帳）` });
    created = true;
  } else if (!ap.item_id && (D(ap.amount).cmp(total) !== 0 || ap.currency !== o.cost_currency || D(ap.exchange_rate).cmp(o.cost_rate) !== 0)) {
    await t.q(
      `update payables set currency = $2, exchange_rate = $3, freight_amount = $4, extra_amount = $5, amount = $6, updated_at = now() where id = $1`,
      [ap.id, o.cost_currency, o.cost_rate, freight, extra, total],
    );
    await audit(t, user, { action: 'update', entity: 'payable', id: ap.id, summary: '依出貨實際費用更新應付', before: { amount: ap.amount, currency: ap.currency }, after: { amount: total, currency: o.cost_currency } });
  }
  return { created };
}

// ───────────── 結帳單 ─────────────
export async function supplierSettlementConfig(t: Db, supplierId: string) {
  const s = await getSettings(t);
  const sup = await t.one<any>('select * from suppliers where id = $1', [supplierId]);
  if (!sup) throw new UserError('找不到廠商');
  return {
    supplier: sup,
    cutoffDay: sup.settlement_cutoff_day ?? s.settlement.cutoff_day,
    basis: (sup.settlement_basis ?? s.settlement.basis) as string,
    includePrior: s.settlement.include_prior_unsettled,
    reminderDay: s.settlement.reminder_day,
    termsDays: Number(sup.payment_terms_days || 0),
  };
}

/** 某廠商在某期間（含前期未結）尚未進入任何結帳單的應付 */
export async function eligiblePayables(t: Db, supplierId: string, start: string, end: string, basis: string, includePrior: boolean, currency?: string) {
  const col = basisColumn(basis);
  const params: unknown[] = [supplierId, end];
  let where = `p.supplier_id = $1 and p.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled'
    and ${col} is not null and ${col} <= $2
    and not exists (select 1 from settlement_items si where si.payable_id = p.id)`;
  if (!includePrior) { params.push(start); where += ` and ${col} >= $${params.length}`; }
  if (currency) { params.push(currency); where += ` and p.currency = $${params.length}`; }
  return t.q<any>(
    `select p.*, ${col} as basis_date, o.order_no, o.confirmed_date, c.name as customer_name, i.product_name, i.direction, i.transport_mode,
            sh.actual_ship_date, sh.actual_arrival_date, sh.id as shipment_id,
            sq.unit_price, sq.pricing_method, sq.charge_qty
       from payables p
       join orders o on o.id = p.order_id
       join inquiries i on i.id = o.inquiry_id
       join customers c on c.id = o.customer_id
       join shipments sh on sh.order_id = o.id
       left join supplier_quotes sq on sq.id = o.supplier_quote_id
      where ${where}
      order by ${col}, o.order_no`,
    params,
  );
}

async function itemSnapshot(t: Db, p: any) {
  const items = await t.q<any>(
    `select name, length_cm, width_cm, height_cm, unit_weight_kg, quantity, total_cbm, total_weight_kg
       from shipment_items where shipment_id = $1 order by line_no`,
    [p.shipment_id],
  );
  let src = items;
  if (!items.length) {
    src = await t.q<any>(
      `select name, length_cm, width_cm, height_cm, unit_weight_kg, quantity, total_cbm, total_weight_kg
         from cargo_items where inquiry_id = (select inquiry_id from orders where id = $1) order by line_no`,
      [p.order_id],
    );
  }
  // 快速報價表的貨沒有逐件明細：用表上填的件數、貨重、材積、長寬高（不然對帳單會顯示 0 公斤，廠商無法核對）
  let bulk: any = null;
  if (!items.length && !src.length) {
    bulk = await t.one<any>(
      'select bulk_pieces, bulk_weight_kg, bulk_cbm, bulk_dims from inquiries where id = (select inquiry_id from orders where id = $1)',
      [p.order_id],
    );
  }
  if (bulk && (bulk.bulk_pieces || bulk.bulk_weight_kg || bulk.bulk_cbm || (Array.isArray(bulk.bulk_dims) && bulk.bulk_dims.length))) {
    const bd: any[] = Array.isArray(bulk.bulk_dims) ? bulk.bulk_dims : [];
    const dimPieces = bd.reduce((n: number, x: any) => n + (Number(x?.qty) || 0), 0);
    return {
      order_no: p.order_no, customer_name: p.customer_name, product_name: p.product_name, direction: p.direction, transport_mode: p.transport_mode,
      ship_date: p.actual_ship_date, arrival_date: p.actual_arrival_date, basis_date: p.basis_date,
      dims: bd.map((x: any) => `${D(x?.l || 0)}×${D(x?.w || 0)}×${D(x?.h || 0)}${x?.qty ? ` ×${x.qty}` : ''}`).join('、'),
      pieces: bulk.bulk_pieces ?? (dimPieces || null),
      weight_kg: bulk.bulk_weight_kg ?? '0',
      cbm: bulk.bulk_cbm ?? '0',
      pricing_method: p.pricing_method,
      unit_price: p.unit_price,
      actual_source: 'sheet',
    };
  }
  return {
    order_no: p.order_no,
    customer_name: p.customer_name,
    product_name: p.product_name,
    direction: p.direction,
    transport_mode: p.transport_mode,
    ship_date: p.actual_ship_date,
    arrival_date: p.actual_arrival_date,
    basis_date: p.basis_date,
    dims: src.map((x: any) => `${D(x.length_cm)}×${D(x.width_cm)}×${D(x.height_cm)}`).join('、'),
    pieces: src.reduce((s: number, x: any) => s + Number(x.quantity), 0),
    weight_kg: sum(src.map((x: any) => x.total_weight_kg), 3),
    cbm: sum(src.map((x: any) => x.total_cbm), 6),
    pricing_method: p.pricing_method,
    unit_price: p.unit_price,
    actual_source: items.length ? 'actual' : 'estimated',
  };
}

export async function recalcSettlement(t: Db, settlementId: string) {
  await t.q(
    `update settlements s set
        items_total = coalesce((select sum(amount) from settlement_items where settlement_id = s.id), 0),
        adjustment_total = coalesce((select sum(amount) from settlement_adjustments where settlement_id = s.id), 0),
        updated_at = now()
      where s.id = $1`,
    [settlementId],
  );
  await t.q('update settlements set total_amount = items_total + adjustment_total where id = $1', [settlementId]);
  const s = await t.one<any>('select total_amount, supplier_stated_amount from settlements where id = $1', [settlementId]);
  if (s?.supplier_stated_amount !== null && s?.supplier_stated_amount !== undefined) {
    await t.q('update settlements set reconcile_status = $2 where id = $1',
      [settlementId, D(s.supplier_stated_amount).cmp(s.total_amount) === 0 ? 'matched' : 'difference']);
  }
}

/** 產生（或更新草稿）某廠商某月份的結帳單；每個幣別一張。已鎖定的不會被改動。 */
export async function generateSettlements(t: Db, user: SessionUser, supplierId: string, month: string) {
  const cfg = await supplierSettlementConfig(t, supplierId);
  const { start, end } = settlementPeriod(month, cfg.cutoffDay);
  const payables = await eligiblePayables(t, supplierId, start, end, cfg.basis, cfg.includePrior);
  const byCurrency = new Map<string, any[]>();
  for (const p of payables) byCurrency.set(p.currency, [...(byCurrency.get(p.currency) ?? []), p]);
  // 已存在的草稿也要能更新（例如只是想重新整理）
  const existing = await t.q<any>(
    'select * from settlements where supplier_id = $1 and period = $2 and deleted_at is null', [supplierId, month],
  );
  for (const e of existing) if (!byCurrency.has(e.currency)) byCurrency.set(e.currency, []);
  const results: { id: string; currency: string; added: number; locked: boolean }[] = [];
  for (const [currency, list] of byCurrency) {
    let st = existing.find((e) => e.currency === currency);
    if (st?.status === 'locked') {
      results.push({ id: st.id, currency, added: 0, locked: true });
      continue;
    }
    const reminder = dayInMonth(month, cfg.reminderDay);
    const due = addDays(end > reminder ? end : reminder, cfg.termsDays);
    if (!st) {
      const no = await nextNo(t, 'settlement', `${month}-01`);
      st = await t.one<any>(
        `insert into settlements (settlement_no, supplier_id, period, period_start, period_end, basis, currency, due_date, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) returning *`,
        [no, supplierId, month, start, end, cfg.basis, currency, due, user.id],
      );
      await audit(t, user, { action: 'generate', entity: 'settlement', id: st.id, summary: `產生 ${cfg.supplier.name} ${month} 結帳單 ${no}（${currency}）` });
    } else {
      // 草稿：更新既有明細的金額與快照
      const items = await t.q<any>(
        `select si.id, p.amount, p.freight_amount, p.extra_amount from settlement_items si join payables p on p.id = si.payable_id where si.settlement_id = $1`,
        [st.id],
      );
      for (const it of items) {
        await t.q('update settlement_items set amount = $2, freight_amount = $3, extra_amount = $4 where id = $1',
          [it.id, it.amount, it.freight_amount, it.extra_amount]);
      }
    }
    for (const p of list) {
      const snap = await itemSnapshot(t, p);
      await t.q(
        `insert into settlement_items (settlement_id, payable_id, snapshot, freight_amount, extra_amount, amount, currency)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [st.id, p.id, JSON.stringify(snap), p.freight_amount, p.extra_amount, p.amount, p.currency],
      );
    }
    await recalcSettlement(t, st.id);
    results.push({ id: st.id, currency, added: list.length, locked: false });
  }
  return { start, end, basis: cfg.basis, results };
}

export const SETTLEMENT_PAID_JOIN = `left join (
  select settlement_id, sum(amount) as paid, max(paid_date) as last_paid_date
    from payments where direction = 'out' and voided_at is null group by settlement_id
) sp on sp.settlement_id = s.id`;

export const settlementPayStatusSql = `(case
  when s.total_amount > 0 and coalesce(sp.paid, 0) >= s.total_amount then 'paid'
  when coalesce(sp.paid, 0) > 0 then 'partial'
  else 'unpaid' end)`;

/** 依付款總額，從最早的明細開始分配，算出每一筆的已付／未付（顯示用） */
export function allocatePaid(items: { id: string; amount: string }[], paid: string) {
  let left = D(paid);
  const out = new Map<string, { paid: string; unpaid: string }>();
  for (const it of items) {
    const a = D(it.amount);
    const p = left.gte(a) ? a : left.gt(0) ? left : D(0);
    left = left.sub(p);
    out.set(it.id, { paid: p.toFixed(2), unpaid: a.sub(p).toFixed(2) });
  }
  return out;
}

export function todayStr() {
  return todayFn();
}
