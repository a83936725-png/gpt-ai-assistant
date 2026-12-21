import 'server-only';
import { db } from '../db';
import { D } from '../calc';
import { addDays, today as todayFn } from '../dates';
import { fmtNum } from '../format';
import { PRICING_UNITS } from '../constants';
import { AR_RECEIVED_JOIN, arStatusSql } from '../domain/accounting';
import { isUuid } from '../validate';
import type { BillingLine } from '../billing-text';

/**
 * 客戶請款單的資料：一筆或多筆應收（同一位客戶）。
 * 只查客戶看得到的欄位：沒有廠商、成本、毛利。
 * - ids：指定哪幾筆
 * - customer：這位客戶所有還沒收清的
 */
export async function billingDoc(opts: { ids?: string[]; customer?: string; onlyUnbilled?: boolean }) {
  const t = todayFn();
  const ids = (opts.ids ?? []).filter(isUuid).slice(0, 100);
  const customer = opts.customer && isUuid(opts.customer) ? opts.customer : null;
  if (!ids.length && !customer) return null;
  const rows = await db.q<any>(
    `select r.id, r.receivable_no, r.amount, r.currency, r.billed_date, r.due_date, r.customer_id,
            o.order_no, i.product_name, i.direction, i.transport_mode, i.origin, i.destination,
            i.bulk_pieces, i.bulk_weight_kg, i.bulk_cbm, i.bulk_dims, sh.actual_ship_date,
            coalesce(rp.received, 0) as received, (r.amount - coalesce(rp.received, 0)) as outstanding, ${arStatusSql('$3')} as status,
            si.n as si_n, si.pcs as si_pcs, si.kg as si_kg, si.cbm as si_cbm,
            ci.n as ci_n, ci.pcs as ci_pcs, ci.kg as ci_kg, ci.cbm as ci_cbm,
            v.quote_kind, v.pricing_method, v.charge_qty, v.unit_price, v.extra_charges, v.discount, v.total_amount as quote_total, v.currency as quote_currency
       from receivables r
       join orders o on o.id = r.order_id and o.deleted_at is null
       join inquiries i on i.id = o.inquiry_id
       join quotation_versions v on v.id = o.quotation_version_id
       left join shipments sh on sh.order_id = o.id
       left join lateral (select count(*) as n, sum(quantity) as pcs, sum(total_weight_kg) as kg, sum(total_cbm) as cbm from shipment_items x where x.shipment_id = sh.id) si on true
       left join lateral (select count(*) as n, sum(quantity) as pcs, sum(total_weight_kg) as kg, sum(total_cbm) as cbm from cargo_items x where x.inquiry_id = i.id) ci on true
       ${AR_RECEIVED_JOIN}
      where r.deleted_at is null
        and (r.id = any($1::uuid[]) or (r.customer_id = $2 and r.amount - coalesce(rp.received, 0) > 0))
      order by sh.actual_ship_date nulls last, r.receivable_no`,
    [ids, customer, t],
  );
  const picked = opts.onlyUnbilled ? rows.filter((r) => !r.billed_date) : rows;
  const customerIds = [...new Set(rows.map((r) => r.customer_id as string))];
  if (customerIds.length > 1) return { error: '一張請款單只能放同一位客戶的帳款' as const };
  const cid = customerIds[0] ?? customer;
  if (!cid) return { error: '找不到這幾筆帳款（可能已經刪除）' as const };
  const cust = await db.one<any>(
    'select id, name, contact_name, phone, email, address, tax_id, billing_cycle, billing_day, payment_terms_days from customers where id = $1',
    [cid],
  );
  if (!cust) return { error: '找不到這位客戶' as const };
  // 這位客戶還有幾筆沒收清（給「合併請款」用）
  const open = await db.one<{ n: string; unbilled: string }>(
    `select count(*) as n, count(*) filter (where r.billed_date is null) as unbilled from receivables r ${AR_RECEIVED_JOIN}
      where r.customer_id = $1 and r.deleted_at is null and r.amount - coalesce(rp.received, 0) > 0`,
    [cid],
  );
  const lines: BillingLine[] = picked.map((r) => toLine(r));
  const terms = Number(cust.payment_terms_days || 0);
  // 付款期限：已請款的用當時定的期限，還沒請款的＝今天 + 客戶付款天數；整張取最早的
  const dues = lines.map((l) => l.due_date ?? addDays(t, terms)).sort();
  return {
    customer: cust,
    lines,
    due: dues[0] ?? null,
    today: t,
    terms,
    openCount: Number(open?.n ?? 0),
    openUnbilled: Number(open?.unbilled ?? 0),
  };
}

function cargo(r: any): { pieces: string | null; weight_kg: string | null; cbm: string | null } {
  if (Number(r.si_n) > 0) return { pieces: r.si_pcs, weight_kg: r.si_kg, cbm: r.si_cbm };
  if (Number(r.ci_n) > 0) return { pieces: r.ci_pcs, weight_kg: r.ci_kg, cbm: r.ci_cbm };
  // 快速報價表的貨：件數、貨重、材積寫在同一列；有長寬高時件數、材積從尺寸算
  const dims: any[] = Array.isArray(r.bulk_dims) ? r.bulk_dims : [];
  const dimPcs = dims.reduce((n, x) => n + (Number(x?.qty) || 0), 0);
  const dimCbm = dims.reduce((s, x) => s.add(D(x?.l || 0).mul(D(x?.w || 0)).mul(D(x?.h || 0)).mul(D(x?.qty || 1)).div(1_000_000)), D(0));
  return {
    pieces: r.bulk_pieces ?? (dimPcs ? String(dimPcs) : null),
    weight_kg: r.bulk_weight_kg ?? null,
    cbm: r.bulk_cbm ?? (dimCbm.gt(0) ? dimCbm.toDecimalPlaces(4).toString() : null),
  };
}

/** 計費說明（計費重量 × 單價＋加收費用）：金額跟報價一樣（沒有因為實際出貨改過）才寫；只寫小三通報價的單價 × 數量與加收費用 */
function detail(r: any): string[] {
  if ((r.quote_kind ?? 'mini') !== 'mini' || r.quote_currency !== r.currency || !D(r.quote_total).eq(D(r.amount))) return [];
  const extras: any[] = Array.isArray(r.extra_charges) ? r.extra_charges.filter((x: any) => Number(x?.amount)) : [];
  const out: string[] = [];
  if (r.pricing_method !== 'fixed') {
    out.push(`計費 ${fmtNum(r.charge_qty, 4, true)} ${PRICING_UNITS[r.pricing_method] ?? ''} × ${fmtNum(r.unit_price, 4, true)}`);
  } else if (extras.length || D(r.discount).gt(0)) {
    out.push(`運費 ${fmtNum(r.unit_price, 2, true)}`);
  }
  for (const x of extras) out.push(`${String(x.name || '其他費用')} ${fmtNum(x.amount, 2, true)}`);
  if (D(r.discount).gt(0)) out.push(`折讓 −${fmtNum(r.discount, 2, true)}`);
  return out;
}

function toLine(r: any): BillingLine {
  return {
    id: r.id, receivable_no: r.receivable_no, order_no: r.order_no, product_name: r.product_name,
    direction: r.direction, transport_mode: r.transport_mode, origin: r.origin, destination: r.destination,
    ship_date: r.actual_ship_date, ...cargo(r), detail: detail(r),
    amount: D(r.amount).toFixed(2), currency: r.currency, received: D(r.received).toFixed(2), outstanding: D(r.outstanding).toFixed(2),
    billed_date: r.billed_date, due_date: r.due_date, status: r.status,
  };
}
