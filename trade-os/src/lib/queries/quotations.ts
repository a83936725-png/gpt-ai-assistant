import 'server-only';
import { normalizeRateLines, type RateLine } from '../quote-kind';
import { db } from '../db';
import { D, inquiryCargoTotals, computeChargeable, suggestChargeQty } from '../calc';
import { resolveRule } from '../domain/rules';
import { appName, getSettings, quoteBrand } from '../settings';
import { canViewCost, type SessionUser } from '../auth';
import { fmtMoney } from '../format';
import { addDays, today } from '../dates';
import { customerSafeVersion, normalizeStyle } from '../quote-style';
import { supplierQuotesFor } from './costs';

/**
 * 報價單上的聯絡資訊（運費報價單版型用）：客戶電話、報價人（建立這個版本的人）的姓名、分機／電話、手機。
 * 用在 quotation_versions v、users u（建立的人）上。
 */
export const QUOTE_CONTACT_COLS = `u.display_name as from_name, u.quote_phone as from_phone, u.quote_mobile as from_mobile,
  (select c.phone from quotations qq join customers c on c.id = qq.customer_id where qq.id = v.quotation_id) as customer_phone`;

/** 還沒存檔的報價（填寫畫面、草稿預覽）：報價人＝現在登入的人 */
export async function quoteFrom(userId: string) {
  const u = await db.one<{ display_name: string; quote_phone: string | null; quote_mobile: string | null }>(
    'select display_name, quote_phone, quote_mobile from users where id = $1', [userId],
  );
  return { from_name: u?.display_name ?? null, from_phone: u?.quote_phone ?? null, from_mobile: u?.quote_mobile ?? null };
}

export async function quotationFormData(inquiryId: string, withCost: boolean, excludeQuotationId?: string) {
  const inq = await db.one<any>(
    `select i.*, c.name as customer_name from inquiries i join customers c on c.id = i.customer_id where i.id = $1 and i.deleted_at is null`,
    [inquiryId],
  );
  if (!inq) return null;
  const items = await db.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [inquiryId]);
  const totals = inquiryCargoTotals(items, inq);
  const rule = await resolveRule(db, null, inq.transport_mode);
  const ch = computeChargeable(totals, rule);
  const suggest = {
    per_kg: suggestChargeQty('per_kg', totals, ch),
    per_cbm: suggestChargeQty('per_cbm', totals, ch),
    per_piece: suggestChargeQty('per_piece', totals, ch),
    fixed: '1',
  };
  const settings = await getSettings();
  const costs = withCost
    ? (await supplierQuotesFor(inquiryId)).filter((q) => !q.superseded_at).map((q) => ({
      id: q.id, supplier_name: q.supplier_name, currency: q.currency, exchange_rate: String(q.exchange_rate),
      estimated_total: String(q.estimated_total), total_twd: q.total_twd,
      pricing_method: q.pricing_method as string, unit_price: String(q.unit_price), charge_qty: String(q.charge_qty),
    }))
    : [];
  const customer = await db.one<{ billing_cycle: string; payment_terms_days: number; phone: string | null; contact_name: string | null }>(
    'select billing_cycle, payment_terms_days, phone, contact_name from customers where id = $1', [inq.customer_id],
  );
  // 起運地、目的地：最近用過的（報價單上點一下就填）
  const places = await db.q<{ v: string }>(
    `select v from (select x as v, max(d) as d from (
        select origin as x, created_at as d from inquiries where deleted_at is null and coalesce(origin, '') <> ''
        union all select destination, created_at from inquiries where deleted_at is null and coalesce(destination, '') <> '') y
      group by x) z order by d desc limit 8`,
  );
  // 這位客戶最近的報價（給「沿用上次報價」用；只取客戶看得到的欄位）
  const lastQuotes = await db.q<any>(
    `select q.id, q.quotation_no, v.version_no, v.quote_date::text as quote_date, v.valid_until::text as valid_until, v.product_name,
            v.pricing_method, v.unit_price::text as unit_price, v.currency, v.exchange_rate::text as exchange_rate,
            v.extra_charges, v.terms, v.customer_notes, v.total_amount::text as total_amount, v.quote_kind, v.freight_detail, v.rate_lines,
            v.origin, v.destination, v.customer_contact
       from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
      where q.customer_id = $1 and q.deleted_at is null and q.status <> 'cancelled' and q.id is distinct from $2::uuid
      order by v.quote_date desc, q.created_at desc limit 3`,
    [inq.customer_id, excludeQuotationId ?? null],
  );
  // 費率表：記住每個名稱最近一次的價格與單位（點名稱按鈕時帶入）
  const rateRows = await db.q<{ line: unknown }>(
    `select x as line from quotation_versions v cross join lateral jsonb_array_elements(v.rate_lines) x
      where v.created_at > now() - interval '365 days' order by v.created_at desc limit 300`,
  );
  const rateLast: Record<string, RateLine> = {};
  for (const l of normalizeRateLines(rateRows.map((r) => r.line))) if (!rateLast[l.name]) rateLast[l.name] = l;
  // 額外收費：記住每個名稱最近一次的金額，常用的排前面
  const feeRows = await db.q<{ name: string; amount: string; currency: string }>(
    `select x->>'name' as name, x->>'amount' as amount, v.currency
       from quotation_versions v cross join lateral jsonb_array_elements(v.extra_charges) x
      where v.created_at > now() - interval '365 days'
      order by v.created_at desc limit 500`,
  );
  const feeCount = new Map<string, number>();
  const feeLast: Record<string, { amount: string; currency: string }> = {};
  for (const r of feeRows) {
    const name = (r.name ?? '').trim();
    if (!name) continue;
    feeCount.set(name, (feeCount.get(name) ?? 0) + 1);
    if (!feeLast[name]) feeLast[name] = { amount: r.amount, currency: r.currency };
  }
  const feeNames = [...feeCount.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 12);
  const presets = await db.q<{ id: string; name: string; data: any }>('select id, name, data from quote_presets order by name');
  // 預覽用：跟存檔時寫進報價版本的快照一樣
  const previewBase = {
    customer_name: inq.customer_name, customer_phone: customer?.phone ?? null, product_name: inq.product_name, direction: inq.direction, transport_mode: inq.transport_mode,
    origin: inq.origin, destination: inq.destination,
    cargo_snapshot: items.map((it) => ({
      name: it.name, packaging: it.packaging, length_cm: it.length_cm, width_cm: it.width_cm, height_cm: it.height_cm,
      unit_weight_kg: it.unit_weight_kg, quantity: it.quantity, unit_cbm: it.unit_cbm, total_cbm: it.total_cbm, total_weight_kg: it.total_weight_kg,
    })),
    pieces: totals.pieces, total_weight_kg: totals.total_weight_kg, total_cbm: totals.total_cbm, chargeable_weight_kg: ch.chargeable_weight_kg,
  };
  return {
    inq, items, totals, ch, suggest, costs, settings, customer, lastQuotes, feeNames, feeLast, presets, previewBase, places: withCommonPlaces(places.map((r) => r.v)), rateLast,
    rates: { TWD: '1', CNY: settings.default_rates.CNY, USD: settings.default_rates.USD } as Record<string, string | null>,
  };
}

/** 小三通常用的港口：最近用過的排前面，不夠 8 個再補常用的（只是快捷按鈕，不會自動填） */
const COMMON_PLACES = ['台中港', '基隆港', '高雄港', '金門', '廈門', '泉州'];
function withCommonPlaces(recent: string[]) {
  const out = [...recent];
  for (const p of COMMON_PLACES) if (out.length < 8 && !out.includes(p)) out.push(p);
  return out;
}

/**
 * 一張報價單的預覽資料（明細頁、報價清單右側預覽、快速報價表預覽共用）。
 * 沒有成本權限的人：版本資料先拿掉成本、毛利、採用廠商再傳到瀏覽器。
 */
export async function quotationView(id: string, versionNo: number | null, user: SessionUser) {
  const q = await db.one<any>(
    `select q.*, i.inquiry_no, i.status as inquiry_status from quotations q join inquiries i on i.id = q.inquiry_id where q.id = $1`, [id],
  );
  if (!q) return null;
  const cost = canViewCost(user);
  const versions = await db.q<any>(
    `select v.*, st.style, u.display_name as created_by_name, s.name as supplier_name, ${QUOTE_CONTACT_COLS} from quotation_versions v
       left join quotation_version_styles st on st.version_id = v.id
       left join users u on u.id = v.created_by left join suppliers s on s.id = v.selected_supplier_id
      where v.quotation_id = $1 order by v.version_no desc`, [id],
  );
  const v = versions.find((x) => x.version_no === versionNo) ?? versions.find((x) => x.version_no === q.current_version) ?? versions[0];
  if (!v) return null;
  const settings = await getSettings();
  const order = await db.one<any>('select id, order_no, quotation_version_id from orders where inquiry_id = $1 and deleted_at is null', [q.inquiry_id]);
  const editable = q.status !== 'accepted' && !order && !q.deleted_at && !['cancelled'].includes(q.inquiry_status);
  const supplierRows = await db.q<any>(
    `select s.id, s.name, coalesce(json_agg(json_build_object('id', sq.id, 'currency', sq.currency, 'total', sq.estimated_total, 'rev', sq.revision, 'date', sq.quote_date)
              order by sq.created_at desc) filter (where sq.id is not null), '[]') as quotes
       from suppliers s left join supplier_quotes sq on sq.supplier_id = s.id and sq.inquiry_id = $1 and sq.deleted_at is null
      where s.deleted_at is null group by s.id order by s.is_core desc, s.sort_order, s.name`, [q.inquiry_id],
  );
  const convertSuppliers = supplierRows.map((s) => ({
    id: s.id as string,
    name: s.name as string,
    // 沒有成本權限：不送廠商成本紀錄（只選廠商，系統用那家最新的成本）
    quotes: cost ? (s.quotes as any[]).map((x) => ({ id: x.id as string, label: `${x.date} v${x.rev}：${fmtMoney(x.total, x.currency, 2)}` })) : [],
  }));
  // 帶入的是業務自己在報價單「內部」選的廠商（系統不會自己選）；沒有成本權限的人看不到這個選擇
  const defSupplier: string = cost ? v.selected_supplier_id ?? '' : '';
  const defQuote = convertSuppliers.find((s) => s.id === defSupplier)?.quotes[0]?.id ?? '';
  return {
    q, versions, v, cost, settings, order, editable, convertSuppliers, defSupplier, defQuote,
    company: appName(settings),
    brand: quoteBrand(settings),
    style: normalizeStyle(v.style, settings.quotation.style),
    /** 可以安全傳到瀏覽器的版本資料 */
    clientV: cost ? v : customerSafeVersion(v),
  };
}

/** 還沒做報價單的詢價（快速報價表）：用表上的賣價先排一張草稿預覽，不存檔 */
export async function inquiryDraftPreview(inquiryId: string, userId?: string) {
  const data = await quotationFormData(inquiryId, false);
  if (!data) return null;
  const { inq, settings } = data;
  const perKg = inq.sell_pricing === 'per_kg' && inq.sell_unit_price != null;
  const price = inq.sell_price !== null && inq.sell_price !== undefined ? String(inq.sell_price) : '0';
  const currency: string = inq.sell_currency || 'TWD';
  const date = today();
  // 表上是「一公斤多少錢」：草稿也用每公斤單價 × 計費重量
  const qty = perKg ? data.suggest.per_kg : '1';
  const unit = perKg ? String(inq.sell_unit_price) : price;
  const total = perKg ? D(inq.sell_unit_price).mul(D(qty)).toFixed(2) : price;
  return {
    inq,
    company: appName(settings),
    brand: quoteBrand(settings),
    style: settings.quotation.style,
    q: { quotation_no: '（草稿，尚未建立報價單）' },
    v: {
      ...data.previewBase,
      ...(userId ? await quoteFrom(userId) : {}),
      version_no: 1, quote_date: date, valid_until: addDays(date, settings.quotation.validity_days || 7),
      customer_contact: inq.customer_contact ?? null, pricing_method: perKg ? 'per_kg' : 'fixed', charge_qty: qty, unit_price: unit,
      extra_charges: [], discount: '0', currency, total_amount: total,
      terms: settings.quotation.default_terms, customer_notes: '', cost_snapshot: [],
    },
  };
}
