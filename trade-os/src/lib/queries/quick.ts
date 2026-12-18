import 'server-only';
import { db } from '../db';
import { currentMonth, isMonth, monthEnd, monthStart } from '../dates';

/** 一家廠商在這一列的最新報價（只有可看成本的人拿得到金額） */
export interface QuickCost { id: string; total: string; currency: string; rate: string }

/** 貨物照片（只有「貨物照片」類別，不含廠商回覆截圖） */
export interface QuickPhoto { id: string; file_name: string }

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
  item_count: number;
  pieces: number | null;
  weight_kg: string | null;
  cbm: string | null;
  bulk_pieces: number | null;
  bulk_weight_kg: string | null;
  bulk_cbm: string | null;
  /** 廠商 id → 最新報價；沒有成本權限時是 null */
  costs: Record<string, QuickCost> | null;
  /** 有報價的廠商 id（沒有成本權限也看得到「有沒有報價」） */
  quoted: string[];
  photos: QuickPhoto[];
  sell_price: string | null;
  sell_currency: string;
  quotation_id: string | null;
  quotation_no: string | null;
  quote_total: string | null;
  quote_currency: string | null;
  order_id: string | null;
}

/**
 * 快速報價表：一列＝一筆貨，同一列並排范范、小小（核心廠商）的價格。
 */
export async function quickSheet(opts: { month?: string; q?: string; showCost: boolean; limit?: number }) {
  const month = isMonth(opts.month) ? opts.month! : opts.month === 'all' ? null : currentMonth();
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where = ['i.deleted_at is null'];
  if (month) where.push(`i.inquiry_date between ${p(monthStart(month))} and ${p(monthEnd(month))}`);
  if (opts.q?.trim()) {
    const k = p(`%${opts.q.trim()}%`);
    where.push(`(c.name ilike ${k} or i.product_name ilike ${k} or i.inquiry_no ilike ${k})`);
  }
  // 沒有成本權限時，金額一律不查（只回傳哪幾家有報價）
  const costCol = opts.showCost
    ? `(select coalesce(json_object_agg(x.supplier_id, json_build_object('id', x.id, 'total', coalesce(x.actual_total, x.estimated_total)::text,
          'currency', x.currency, 'rate', x.exchange_rate::text)), '{}'::json)
        from (select distinct on (supplier_id) * from supplier_quotes
               where inquiry_id = i.id and deleted_at is null and superseded_at is null order by supplier_id, created_at desc) x) as costs,`
    : 'null::json as costs,';
  const rows = await db.q<QuickRow>(
    `select i.id, i.inquiry_no, i.inquiry_date::text, i.pickup_date::text, i.eta_date::text, i.customer_id, c.name as customer_name, i.product_name,
        i.direction, i.transport_mode, i.source, i.status, i.notes,
        ci.n as item_count, coalesce(ci.q, i.bulk_pieces) as pieces, coalesce(ci.w, i.bulk_weight_kg) as weight_kg, coalesce(ci.c, i.bulk_cbm) as cbm,
        i.bulk_pieces, i.bulk_weight_kg, i.bulk_cbm,
        ${costCol}
        array(select distinct x.supplier_id::text from supplier_quotes x where x.inquiry_id = i.id and x.deleted_at is null and x.superseded_at is null) as quoted,
        (select coalesce(json_agg(json_build_object('id', a.id, 'file_name', a.file_name) order by a.created_at), '[]'::json)
           from cargo_attachments a where a.inquiry_id = i.id and a.deleted_at is null and a.category = 'photo' and a.mime_type like 'image/%') as photos,
        i.sell_price, i.sell_currency,
        qv.quotation_id, qv.quotation_no, qv.total_amount as quote_total, qv.currency as quote_currency,
        (select o.id from orders o where o.inquiry_id = i.id and o.deleted_at is null limit 1) as order_id
       from inquiries i
       join customers c on c.id = i.customer_id
       left join lateral (
         select count(*)::int as n, sum(quantity)::int as q, sum(total_weight_kg) as w, sum(total_cbm) as c
           from cargo_items where inquiry_id = i.id
       ) ci on true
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
