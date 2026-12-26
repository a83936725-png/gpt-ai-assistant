import 'server-only';
import { likeAny } from '../validate';
import { db, type Db } from '../db';
import { currentMonth, isMonth, monthEnd, monthStart } from '../dates';
import { computeChargeable, D, type ChargeRule } from '../calc';
import type { Dim } from '../quick-cost';
import { resolveRule } from '../domain/rules';

/** 一家廠商在這一列的最新報價（只有可看成本的人拿得到金額） */
export interface QuickCost {
  id: string;
  total: string;
  currency: string;
  rate: string;
  /** per_kg＝一公斤多少錢；fixed＝整筆 */
  method: string;
  unit: string;
  /** 計費重量（每公斤的才有意義） */
  qty: string;
  /** 廠商回覆截圖（這家廠商在這筆貨的所有版本） */
  files: QuickFile[];
}

/** 貨物照片（只有「貨物照片」類別，不含廠商回覆截圖） */
export interface QuickPhoto { id: string; file_name: string }

/** 廠商回覆截圖（圖片或 PDF） */
export interface QuickFile { id: string; file_name: string; mime: string }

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
  /** 長寬高尺寸（公分）× 件數 */
  bulk_dims: Dim[] | null;
  /** 賣價的計費重量（依計費規則：實重、材積重取大…） */
  charge_kg: string;
  /** 材積重比實重大、用材積重計費（只是進位的不算） */
  charge_by_volume: boolean;
  /** 廠商 id → 最新報價；沒有成本權限時是 null */
  costs: Record<string, QuickCost> | null;
  /** 有報價的廠商 id（沒有成本權限也看得到「有沒有報價」） */
  quoted: string[];
  photos: QuickPhoto[];
  /** 貨物明細表、出貨電子檔（PDF／Excel） */
  docs: QuickPhoto[];
  /** 賣價總金額（每公斤的＝單價 × 計費重量） */
  sell_price: string | null;
  sell_currency: string;
  sell_pricing: 'per_kg' | 'fixed';
  sell_unit_price: string | null;
  created_by: string | null;
  created_by_name: string | null;
  updated_by_name: string | null;
  /** 最後修改時間（台北時間，例如 12/19 14:03） */
  updated_at: string;
  quotation_id: string | null;
  quotation_no: string | null;
  quote_total: string | null;
  quote_currency: string | null;
  order_id: string | null;
  order_no: string | null;
  /** 客戶不要了的原因 */
  lost_reason: string | null;
  /** 報給客戶的日期（按了複製給客戶、用 LINE 傳、存成圖片；台北時間 YYYY-MM-DD） */
  sent_date: string | null;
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
    const k = p(likeAny(opts.q));
    where.push(`(c.name ilike ${k} or i.product_name ilike ${k} or i.inquiry_no ilike ${k})`);
  }
  // 沒有成本權限時，金額一律不查（只回傳哪幾家有報價）
  const costCol = opts.showCost
    ? `(select coalesce(json_object_agg(x.supplier_id, json_build_object('id', x.id, 'total', coalesce(x.actual_total, x.estimated_total)::text,
          'currency', x.currency, 'rate', x.exchange_rate::text, 'method', x.pricing_method, 'unit', x.unit_price::text, 'qty', x.charge_qty::text,
          'files', (select coalesce(json_agg(json_build_object('id', a.id, 'file_name', a.file_name, 'mime', a.mime_type) order by a.created_at), '[]'::json)
                      from cargo_attachments a join supplier_quotes sq on sq.id = a.supplier_quote_id
                     where sq.inquiry_id = i.id and sq.supplier_id = x.supplier_id and a.deleted_at is null))), '{}'::json)
        from (select distinct on (supplier_id) * from supplier_quotes
               where inquiry_id = i.id and deleted_at is null and superseded_at is null order by supplier_id, created_at desc) x) as costs,`
    : 'null::json as costs,';
  const rows = await db.q<QuickRow>(
    `select i.id, i.inquiry_no, i.inquiry_date::text, i.pickup_date::text, i.eta_date::text, i.customer_id, c.name as customer_name, i.product_name,
        i.direction, i.transport_mode, i.source, i.status, i.lost_reason, i.notes,
        ci.n as item_count, coalesce(ci.q, i.bulk_pieces) as pieces, coalesce(ci.w, i.bulk_weight_kg) as weight_kg, coalesce(ci.c, i.bulk_cbm) as cbm,
        i.bulk_pieces, i.bulk_weight_kg, i.bulk_cbm, i.bulk_dims, ci.v as volume_cm3,
        ${costCol}
        array(select distinct x.supplier_id::text from supplier_quotes x where x.inquiry_id = i.id and x.deleted_at is null and x.superseded_at is null) as quoted,
        (select coalesce(json_agg(json_build_object('id', a.id, 'file_name', a.file_name) order by a.created_at), '[]'::json)
           from cargo_attachments a where a.inquiry_id = i.id and a.deleted_at is null and a.category = 'photo' and a.mime_type like 'image/%') as photos,
        (select coalesce(json_agg(json_build_object('id', a.id, 'file_name', a.file_name) order by a.created_at), '[]'::json)
           from cargo_attachments a where a.inquiry_id = i.id and a.deleted_at is null and a.category = 'document') as docs,
        i.sell_price, i.sell_currency, i.sell_pricing, i.sell_unit_price,
        i.created_by, cu.display_name as created_by_name, uu.display_name as updated_by_name,
        to_char(i.updated_at at time zone 'Asia/Taipei', 'FMMM/FMDD HH24:MI') as updated_at,
        qv.quotation_id, qv.quotation_no, qv.total_amount as quote_total, qv.currency as quote_currency,
        od.id as order_id, od.order_no,
        to_char(i.customer_sent_at at time zone 'Asia/Taipei', 'YYYY-MM-DD') as sent_date
       from inquiries i
       join customers c on c.id = i.customer_id
       left join users cu on cu.id = i.created_by
       left join users uu on uu.id = i.updated_by
       left join lateral (
         select count(*)::int as n, sum(quantity)::int as q, sum(total_weight_kg) as w, sum(total_cbm) as c,
                sum(length_cm * width_cm * height_cm * quantity) as v
           from cargo_items where inquiry_id = i.id
       ) ci on true
       left join lateral (select o.id, o.order_no from orders o where o.inquiry_id = i.id and o.deleted_at is null limit 1) od on true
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
  // 賣價的計費重量：用「不指定廠商」的計費規則（系統設定 → 計費規則）
  const rules = new Map<string, ChargeRule | null>();
  for (const mode of new Set(rows.map((r) => r.transport_mode))) rules.set(mode, await resolveRule(db, null, mode));
  for (const r of rows as (QuickRow & { volume_cm3?: string | null })[]) {
    const cbm = D(r.cbm);
    const totals = { pieces: r.pieces ?? 0, total_weight_kg: D(r.weight_kg).toFixed(3), total_cbm: cbm.toFixed(6), volume_cm3: r.item_count ? D(r.volume_cm3).toFixed(2) : cbm.mul(1_000_000).toFixed(2) };
    const ch = computeChargeable(totals, rules.get(r.transport_mode));
    r.charge_kg = ch.chargeable_weight_kg;
    // 規則只照實重時，材積重再大也不算「依材積計」
    r.charge_by_volume = D(ch.volumetric_weight_kg).gt(D(r.weight_kg)) && D(ch.chargeable_weight_kg).gt(D(r.weight_kg));
    delete r.volume_cm3;
  }
  return { rows, month };
}

/**
 * 編輯畫面即時試算用的計費規則：key 是「廠商 id（不指定＝-）|運輸方式」。
 * 規則本身不是價格；沒有成本權限的人只拿到賣價用的（不指定廠商）規則。
 */
export async function quickRules(modes: string[], supplierIds: string[]) {
  const out: Record<string, ChargeRule | null> = {};
  for (const mode of modes) {
    for (const sid of [null, ...supplierIds]) {
      const r = await resolveRule(db, sid, mode);
      out[`${sid ?? '-'}|${mode}`] = r ? {
        name: r.name, volumetric_method: r.volumetric_method, volumetric_divisor: r.volumetric_divisor, cbm_factor: r.cbm_factor,
        chargeable_basis: r.chargeable_basis, weight_round_step: r.weight_round_step, weight_round_mode: r.weight_round_mode,
        min_chargeable_weight: r.min_chargeable_weight, cbm_round_step: r.cbm_round_step, cbm_round_mode: r.cbm_round_mode,
        min_chargeable_cbm: r.min_chargeable_cbm, is_confirmed: r.is_confirmed,
      } : null;
    }
  }
  return out;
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

export interface MissingQuote { id: string; inquiry_date: string; customer_name: string; product_name: string; missing: string[]; days: number }

/**
 * 還在等廠商回價的貨：最近 30 天、還沒成交／取消，范范或小小（核心廠商）還沒有價格，而且詢價已經超過 minDays 天。
 * 只回傳「哪家還沒報」，不含任何金額，沒有成本權限的人也可以看。
 */
export async function missingQuotes(today: string, minDays: number, t: Db = db): Promise<MissingQuote[]> {
  return t.q<MissingQuote>(
    `select i.id, i.inquiry_date::text, c.name as customer_name, i.product_name, ($1::date - i.inquiry_date)::int as days,
            array(select s.name from suppliers s
                   where s.is_core and s.deleted_at is null
                     and not exists (select 1 from supplier_quotes q where q.inquiry_id = i.id and q.supplier_id = s.id and q.deleted_at is null and q.superseded_at is null)
                   order by s.sort_order, s.name) as missing
       from inquiries i join customers c on c.id = i.customer_id
      where i.deleted_at is null and i.status in ('pending_cost', 'costed')
        and i.inquiry_date between $1::date - 30 and $1::date - $2::int
        and exists (select 1 from suppliers s where s.is_core and s.deleted_at is null
                     and not exists (select 1 from supplier_quotes q where q.inquiry_id = i.id and q.supplier_id = s.id and q.deleted_at is null and q.superseded_at is null))
      order by i.inquiry_date, i.inquiry_no`,
    [today, Math.max(0, minDays)],
  );
}

/** 提醒設定裡「還缺廠商價格」的天數（最小的那個；沒設定時 1 天） */
export async function missingQuoteDays(t: Db = db): Promise<number | null> {
  const r = await t.one<{ enabled: boolean; lead_days: number[] }>("select enabled, lead_days from reminder_rules where rule_type = 'quote_missing'");
  if (!r) return 1;
  return r.lead_days?.length ? Math.min(...r.lead_days) : 1;
}

export interface AwaitingCustomer { id: string; inquiry_date: string; customer_name: string; product_name: string; sent_date: string; days: number }

/**
 * 等客戶回覆：報給客戶（按了複製給客戶、用 LINE 傳、存成圖片）超過 minDays 天，客戶還沒答應、也沒說不要的貨（最近 60 天）。
 * 不含任何金額。
 */
export async function awaitingCustomers(today: string, minDays: number, t: Db = db): Promise<AwaitingCustomer[]> {
  return t.q<AwaitingCustomer>(
    `select i.id, i.inquiry_date::text, c.name as customer_name, i.product_name,
            (i.customer_sent_at at time zone 'Asia/Taipei')::date::text as sent_date,
            ($1::date - (i.customer_sent_at at time zone 'Asia/Taipei')::date)::int as days
       from inquiries i join customers c on c.id = i.customer_id
      where i.deleted_at is null and i.status = 'awaiting_customer' and i.customer_sent_at is not null
        and (i.customer_sent_at at time zone 'Asia/Taipei')::date between $1::date - 60 and $1::date - $2::int
        and not exists (select 1 from orders o where o.inquiry_id = i.id and o.deleted_at is null)
      order by i.customer_sent_at, i.inquiry_no`,
    [today, Math.max(0, minDays)],
  );
}

/** 提醒設定裡「等客戶回覆」的天數（最小的那個；沒設定時 2 天） */
export async function followupDays(t: Db = db): Promise<number> {
  const r = await t.one<{ lead_days: number[] }>("select lead_days from reminder_rules where rule_type = 'customer_followup'");
  return r?.lead_days?.length ? Math.min(...r.lead_days) : 2;
}
