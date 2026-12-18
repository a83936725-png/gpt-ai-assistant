import 'server-only';
import { db } from '../db';
import { currentMonth, isMonth, monthEnd, monthStart } from '../dates';
import { isUuid } from '../validate';

/** 快速報價表的分頁：核心廠商（范范、小小…）各一張，另有其他廠商、未指定、全部 */
export type QuickTab = string; // 廠商 id | 'other' | 'none' | 'all'

export interface QuickRow {
  id: string;
  inquiry_no: string;
  inquiry_date: string;
  pickup_date: string | null;
  eta_date: string | null;
  customer_id: string;
  customer_name: string;
  product_name: string;
  direction: 'import' | 'export';
  transport_mode: string;
  source: string;
  status: string;
  notes: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  item_count: number;
  pieces: number | null;
  weight_kg: string | null;
  cbm: string | null;
  bulk_pieces: number | null;
  bulk_weight_kg: string | null;
  bulk_cbm: string | null;
  cost_id: string | null;
  cost_supplier_id: string | null;
  cost_supplier_name: string | null;
  cost_currency: string | null;
  cost_total: string | null;
  cost_pricing: string | null;
  quote_count: number;
  sell_price: string | null;
  sell_currency: string;
  quotation_id: string | null;
  quotation_no: string | null;
  quote_total: string | null;
  quote_currency: string | null;
  order_id: string | null;
}

export async function quickSheet(opts: { tab: QuickTab; month?: string; q?: string; showCost: boolean; limit?: number }) {
  const month = isMonth(opts.month) ? opts.month! : opts.month === 'all' ? null : currentMonth();
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where = ['i.deleted_at is null'];
  const sup = isUuid(opts.tab) ? opts.tab : null;
  const supParam = p(sup);
  if (sup) {
    where.push(`(i.supplier_id = ${supParam} or exists (select 1 from supplier_quotes x where x.inquiry_id = i.id and x.supplier_id = ${supParam} and x.deleted_at is null))`);
  } else if (opts.tab === 'other') {
    where.push(`(exists (select 1 from suppliers s2 where s2.id = i.supplier_id and not s2.is_core)
      or exists (select 1 from supplier_quotes x join suppliers s3 on s3.id = x.supplier_id where x.inquiry_id = i.id and x.deleted_at is null and not s3.is_core))`);
  } else if (opts.tab === 'none') {
    where.push('i.supplier_id is null and not exists (select 1 from supplier_quotes x where x.inquiry_id = i.id and x.deleted_at is null)');
  }
  if (month) where.push(`i.inquiry_date between ${p(monthStart(month))} and ${p(monthEnd(month))}`);
  if (opts.q?.trim()) {
    const k = p(`%${opts.q.trim()}%`);
    where.push(`(c.name ilike ${k} or i.product_name ilike ${k} or i.inquiry_no ilike ${k})`);
  }
  // 沒有成本權限時，成本欄位一律不查（只回傳「有沒有報價」）
  const costCols = opts.showCost
    ? 'sq.id as cost_id, sq.currency as cost_currency, coalesce(sq.actual_total, sq.estimated_total) as cost_total, sq.pricing_method as cost_pricing,'
    : 'null::uuid as cost_id, null::text as cost_currency, null::numeric as cost_total, null::text as cost_pricing,';
  const rows = await db.q<QuickRow>(
    `select i.id, i.inquiry_no, i.inquiry_date::text, i.pickup_date::text, i.eta_date::text, i.customer_id, c.name as customer_name, i.product_name,
        i.direction, i.transport_mode, i.source, i.status, i.notes, i.supplier_id, s.name as supplier_name,
        ci.n as item_count, coalesce(ci.q, i.bulk_pieces) as pieces, coalesce(ci.w, i.bulk_weight_kg) as weight_kg, coalesce(ci.c, i.bulk_cbm) as cbm,
        i.bulk_pieces, i.bulk_weight_kg, i.bulk_cbm,
        ${costCols}
        sq.supplier_id as cost_supplier_id, sq.supplier_name as cost_supplier_name,
        (select count(*)::int from supplier_quotes x where x.inquiry_id = i.id and x.deleted_at is null and x.superseded_at is null) as quote_count,
        i.sell_price, i.sell_currency,
        qv.quotation_id, qv.quotation_no, qv.total_amount as quote_total, qv.currency as quote_currency,
        (select o.id from orders o where o.inquiry_id = i.id and o.deleted_at is null limit 1) as order_id
       from inquiries i
       join customers c on c.id = i.customer_id
       left join suppliers s on s.id = i.supplier_id
       left join lateral (
         select count(*)::int as n, sum(quantity)::int as q, sum(total_weight_kg) as w, sum(total_cbm) as c
           from cargo_items where inquiry_id = i.id
       ) ci on true
       left join lateral (
         select x.*, sp.name as supplier_name from supplier_quotes x join suppliers sp on sp.id = x.supplier_id
          where x.inquiry_id = i.id and x.deleted_at is null and x.superseded_at is null
            and x.supplier_id = coalesce(${supParam}::uuid, i.supplier_id)
          order by x.created_at desc limit 1
       ) sq on true
       left join lateral (
         select q.id as quotation_id, q.quotation_no, v.total_amount, v.currency
           from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
          where q.inquiry_id = i.id and q.deleted_at is null and q.status <> 'cancelled'
          order by q.created_at desc limit 1
       ) qv on true
      where ${where.join(' and ')}
      order by i.inquiry_date desc, i.inquiry_no desc
      limit ${Number(opts.limit ?? 300)}`,
    params,
  );
  return { rows, month };
}

/** 快速新增時的選單：最近往來的客戶、常用品名 */
export async function quickPickLists() {
  const [customers, products] = await Promise.all([
    db.q<{ id: string; name: string }>(
      `select c.id, c.name from customers c
        left join lateral (select max(inquiry_date) as d from inquiries i where i.customer_id = c.id and i.deleted_at is null) l on true
        where c.deleted_at is null
        order by l.d desc nulls last, c.name limit 200`,
    ),
    db.q<{ name: string }>(
      `select product_name as name from inquiries where deleted_at is null
        group by product_name order by max(inquiry_date) desc limit 30`,
    ),
  ]);
  return { customers, products: products.map((r) => r.name) };
}
