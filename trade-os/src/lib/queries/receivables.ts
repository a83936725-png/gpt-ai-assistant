import 'server-only';
import { db } from '../db';
import { isDate } from '../dates';
import { isUuid, likeAny } from '../validate';
import { AR_SELECT, arStatusSql } from '../domain/accounting';

export interface ArFilters { q?: string; status?: string; customer?: string; currency?: string; from?: string; to?: string; due?: string }

/** $1 = 今天 */
export function arWhere(f: ArFilters, today: string) {
  const params: unknown[] = [today];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where: string[] = ["i.status <> 'cancelled'"];
  if (f.q?.trim()) {
    const k = p(likeAny(f.q));
    where.push(`(r.receivable_no ilike ${k} or o.order_no ilike ${k} or c.name ilike ${k} or i.product_name ilike ${k})`);
  }
  const st = arStatusSql('$1');
  if (f.status === 'unpaid') where.push(`${st} <> 'paid'`);
  else if (f.status === 'billed_unpaid') where.push(`${st} in ('billed', 'partial', 'overdue')`);
  else if (f.status && ['to_bill', 'billed', 'partial', 'paid', 'overdue'].includes(f.status)) where.push(`${st} = ${p(f.status)}`);
  if (f.due === 'soon') where.push(`r.due_date between $1 and ($1::date + 7) and ${st} <> 'paid'`);
  if (f.due === 'bill_due') where.push(`r.billed_date is null and r.planned_bill_date <= $1`);
  if (isUuid(f.customer)) where.push(`r.customer_id = ${p(f.customer)}`);
  if (f.currency && ['TWD', 'CNY', 'USD'].includes(f.currency)) where.push(`r.currency = ${p(f.currency)}`);
  if (isDate(f.from)) where.push(`sh.actual_ship_date >= ${p(f.from)}`);
  if (isDate(f.to)) where.push(`sh.actual_ship_date <= ${p(f.to)}`);
  return { where: where.join(' and '), params };
}

export async function listReceivables(f: ArFilters, today: string, limit = 100, offset = 0) {
  const { where, params } = arWhere(f, today);
  const base = `${AR_SELECT('$1')} and ${where}`;
  const [rows, count, totals] = await Promise.all([
    db.q<any>(`${base} order by (case when r.billed_date is null then r.planned_bill_date else r.due_date end) asc nulls last, r.receivable_no limit ${Number(limit)} offset ${Number(offset)}`, params),
    db.one<{ n: number }>(`select count(*)::int as n from (${base}) x`, params),
    db.q<any>(`select currency, sum(amount) as amount, sum(received) as received, sum(outstanding) as outstanding, count(*)::int as n from (${base}) x group by currency order by currency`, params),
  ]);
  return { rows, total: count?.n ?? 0, totals };
}
