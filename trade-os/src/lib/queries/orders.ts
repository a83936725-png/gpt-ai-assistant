import 'server-only';
import { db } from '../db';
import { isDate } from '../dates';
import { isUuid, likeAny } from '../validate';
import { DEAL_STATUSES } from '../constants';
import { AR_RECEIVED_JOIN, arStatusSql } from '../domain/accounting';

export interface OrderFilters {
  q?: string; status?: string; supplier?: string; customer?: string; from?: string; to?: string; stage?: string; transport?: string; ar?: string;
}

/** 成交案件／出貨共用查詢。$1 一律是今天（計算請款狀態用） */
export function orderWhere(f: OrderFilters, today: string) {
  const params: unknown[] = [today];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  // $1 一定要出現在 SQL 中（計數查詢也共用同一組參數）
  const where = ['o.deleted_at is null', '$1::date is not null'];
  if (f.q?.trim()) {
    const k = p(likeAny(f.q));
    where.push(`(o.order_no ilike ${k} or i.inquiry_no ilike ${k} or c.name ilike ${k} or i.product_name ilike ${k} or sh.tracking_no ilike ${k} or i.origin ilike ${k} or i.destination ilike ${k})`);
  }
  if (f.status && [...DEAL_STATUSES, 'cancelled'].includes(f.status)) where.push(`i.status = ${p(f.status)}`);
  else if (f.status === 'open') where.push(`i.status not in ('closed', 'cancelled')`);
  if (isUuid(f.supplier)) where.push(`o.supplier_id = ${p(f.supplier)}`);
  if (isUuid(f.customer)) where.push(`o.customer_id = ${p(f.customer)}`);
  if (f.transport) where.push(`i.transport_mode = ${p(f.transport)}`);
  if (f.stage === 'pending') where.push(`sh.actual_ship_date is null and i.status not in ('cancelled', 'closed')`);
  if (f.stage === 'transit') where.push(`sh.actual_ship_date is not null and sh.actual_arrival_date is null and i.status <> 'cancelled'`);
  if (f.stage === 'arrived') where.push('sh.actual_arrival_date is not null');
  if (f.stage === 'shipped') where.push('sh.actual_ship_date is not null');
  if (f.ar && ['to_bill', 'billed', 'partial', 'paid', 'overdue'].includes(f.ar)) where.push(`r.id is not null and ${arStatusSql('$1')} = ${p(f.ar)}`);
  const dateCol = f.stage ? 'coalesce(sh.actual_ship_date, sh.expected_ship_date)' : 'o.confirmed_date';
  if (isDate(f.from)) where.push(`${dateCol} >= ${p(f.from)}`);
  if (isDate(f.to)) where.push(`${dateCol} <= ${p(f.to)}`);
  return { where: where.join(' and '), params };
}

const FROM = `from orders o
  join inquiries i on i.id = o.inquiry_id
  join customers c on c.id = o.customer_id
  join suppliers s on s.id = o.supplier_id
  left join shipments sh on sh.order_id = o.id
  left join receivables r on r.order_id = o.id and r.deleted_at is null
  ${AR_RECEIVED_JOIN}`;

export async function listOrders(f: OrderFilters, today: string, limit = 50, offset = 0, order = 'o.confirmed_date desc, o.order_no desc') {
  const { where, params } = orderWhere(f, today);
  const [rows, count] = await Promise.all([
    db.q<any>(
      `select o.*, i.inquiry_no, i.status, i.product_name, i.direction, i.transport_mode, i.origin, i.destination,
              c.name as customer_name, s.name as supplier_name, v.version_no, v.est_profit, v.est_margin, q.quotation_no,
              sh.id as shipment_id, sh.expected_ship_date, sh.actual_ship_date, sh.expected_arrival_date, sh.actual_arrival_date,
              sh.tracking_no, sh.customs_status, sh.actual_sales_amount,
              r.id as ar_id, r.receivable_no, case when r.id is null then null else ${arStatusSql('$1')} end as ar_status,
              (select count(*)::int from shipment_items si where si.shipment_id = sh.id) as actual_lines
         ${FROM}
         join quotation_versions v on v.id = o.quotation_version_id
         join quotations q on q.id = o.quotation_id
        where ${where}
        order by ${order}
        limit ${Number(limit)} offset ${Number(offset)}`,
      params,
    ),
    db.one<{ n: number }>(`select count(*)::int as n ${FROM} where ${where}`, params),
  ]);
  return { rows, total: count?.n ?? 0 };
}
