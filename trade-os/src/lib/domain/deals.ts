import 'server-only';
/**
 * 報價單、成交案件的寫入：報價單畫面、轉成交，和快速報價表的「客戶答應了」共用同一套。
 */
import type { Db } from '../db';
import type { SessionUser } from '../auth';
import { audit } from '../audit';
import { inquiryCargoTotals, computeChargeable, profit, quoteTotal, toTwd, D } from '../calc';
import { UserError } from '../errors';
import { nextNo } from '../numbering';
import { normalizeStyle } from '../quote-style';
import type { FreightDetail, QuoteKind, RateLine } from '../quote-kind';
import { getSettings } from '../settings';
import { resolveRule } from './rules';

export interface QuoteData {
  quote_date: string;
  valid_until: string | null;
  customer_contact: string | null;
  pricing_method: 'per_kg' | 'per_cbm' | 'per_piece' | 'fixed';
  charge_qty: string;
  unit_price: string;
  extra_charges: { name: string; amount: string }[];
  discount: string | null;
  currency: 'TWD' | 'CNY' | 'USD';
  exchange_rate: string;
  terms: string | null;
  customer_notes: string | null;
  internal_notes: string | null;
  selected_supplier_quote_id: string | null;
  change_note: string | null;
  style?: unknown;
  /** 起運地、目的地（報價單畫面可以改；沒給就用詢價上的） */
  origin?: string | null;
  destination?: string | null;
  /** 報價類型（沒給＝小三通）、船公司等與整櫃櫃型、費率表 */
  quote_kind?: QuoteKind;
  freight_detail?: FreightDetail;
  rate_lines?: RateLine[];
}

export interface OrderData {
  version_no: number | null;
  supplier_id: string;
  supplier_quote_id: string | null;
  confirmed_date: string;
  notes: string | null;
}

/** 建立報價單（v1）或另存新版本（vN）。舊版本永遠保留、不能修改。cost＝建立的人能不能看成本 */
export async function writeQuotation(t: Db, user: SessionUser, quotationId: string | null, inquiryId: string, d: QuoteData, cost: boolean) {
  const inq = await t.one<any>(
    'select i.*, c.name as customer_name from inquiries i join customers c on c.id = i.customer_id where i.id = $1 and i.deleted_at is null for update of i',
    [inquiryId],
  );
  if (!inq) throw new UserError('找不到詢價');
  if (await t.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [inquiryId])) throw new UserError('此詢價已成交，不能再修改報價');
  if (['cancelled'].includes(inq.status)) throw new UserError('此詢價已取消');
  const items = await t.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [inquiryId]);
  const totals = inquiryCargoTotals(items, inq);
  const rule = await resolveRule(t, null, inq.transport_mode);
  const ch = computeChargeable(totals, rule);
  const priced = quoteTotal(d);
  if (D(priced.total).lt(0)) throw new UserError('折扣不可大於報價金額');
  const origin = d.origin === undefined ? inq.origin : d.origin;
  const destination = d.destination === undefined ? inq.destination : d.destination;
  if ((origin ?? null) !== (inq.origin ?? null) || (destination ?? null) !== (inq.destination ?? null)) {
    // 報價單上改了起運地、目的地：詢價也一起更新（之後出貨、報表都對得上）
    await t.q('update inquiries set origin = $2, destination = $3, updated_by = $4, updated_at = now() where id = $1', [inquiryId, origin, destination, user.id]);
  }

  // 內部成本快照（無成本權限的人建立報價時不帶成本）
  const supplierQuotes = await t.q<any>(
    `select q.id, q.supplier_id, s.name as supplier_name, q.currency, q.exchange_rate, q.estimated_total, q.pricing_method, q.unit_price, q.charge_qty, q.revision
       from supplier_quotes q join suppliers s on s.id = q.supplier_id
      where q.inquiry_id = $1 and q.deleted_at is null and q.superseded_at is null order by s.sort_order, s.name`,
    [inquiryId],
  );
  let selected = null as any;
  let keepSelection = d.selected_supplier_quote_id;
  let internalNotes = d.internal_notes;
  if (!cost && quotationId) {
    // 沒有成本權限：看不到「內部」區塊，沿用上一版選擇的廠商與內部備註（不會被清掉）
    const prev = await t.one<any>('select v.selected_supplier_quote_id, v.internal_notes from quotation_versions v join quotations q on q.id = v.quotation_id and v.version_no = q.current_version where q.id = $1', [quotationId]);
    keepSelection = prev?.selected_supplier_quote_id ?? null;
    internalNotes = prev?.internal_notes ?? null;
  } else if (!cost) internalNotes = null;
  if (keepSelection) {
    selected = await t.one<any>('select * from supplier_quotes where id = $1 and inquiry_id = $2 and deleted_at is null', [keepSelection, inquiryId]);
    if (!selected) throw new UserError('採用的廠商成本不存在');
  }
  const est = selected ? profit(priced.total, d.exchange_rate, selected.estimated_total, selected.exchange_rate) : null;

  let quotation: any;
  let versionNo = 1;
  if (!quotationId) {
    const no = await nextNo(t, 'quotation', d.quote_date);
    quotation = await t.one<any>(
      `insert into quotations (quotation_no, inquiry_id, customer_id, current_version, created_by, updated_by)
       values ($1, $2, $3, 1, $4, $4) returning *`,
      [no, inquiryId, inq.customer_id, user.id],
    );
  } else {
    quotation = await t.one<any>('select * from quotations where id = $1 and inquiry_id = $2 and deleted_at is null for update', [quotationId, inquiryId]);
    if (!quotation) throw new UserError('找不到報價單');
    if (quotation.status === 'accepted') throw new UserError('已成交的報價不能修改');
    versionNo = quotation.current_version + 1;
    await t.q("update quotations set current_version = $2, status = case when status in ('rejected','expired','cancelled') then 'draft' else status end, updated_by = $3, updated_at = now() where id = $1",
      [quotation.id, versionNo, user.id]);
  }
  const v = await t.one<any>(
    `insert into quotation_versions (quotation_id, version_no, quote_date, valid_until, customer_name, customer_contact, product_name, direction,
        transport_mode, origin, destination, cargo_snapshot, pieces, total_weight_kg, total_cbm, volumetric_weight_kg, chargeable_weight_kg,
        pricing_method, charge_qty, unit_price, extra_charges, extra_total, discount, currency, exchange_rate, total_amount, terms,
        customer_notes, internal_notes, selected_supplier_quote_id, selected_supplier_id, est_cost, est_cost_twd, est_profit, est_margin,
        cost_snapshot, change_note, created_by, quote_kind, freight_detail, rate_lines)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41)
     returning id`,
    [quotation.id, versionNo, d.quote_date, d.valid_until, inq.customer_name, d.customer_contact ?? inq.customer_contact, inq.product_name, inq.direction,
      inq.transport_mode, origin, destination,
      JSON.stringify(items.map((it) => ({
        name: it.name, packaging: it.packaging, length_cm: it.length_cm, width_cm: it.width_cm, height_cm: it.height_cm,
        unit_weight_kg: it.unit_weight_kg, quantity: it.quantity, unit_cbm: it.unit_cbm, total_cbm: it.total_cbm, total_weight_kg: it.total_weight_kg,
      }))),
      totals.pieces, totals.total_weight_kg, totals.total_cbm, ch.volumetric_weight_kg, ch.chargeable_weight_kg,
      d.pricing_method, d.charge_qty, d.unit_price, JSON.stringify(d.extra_charges), priced.extra_total, priced.discount, d.currency, d.exchange_rate,
      priced.total, d.terms, d.customer_notes, internalNotes, selected?.id ?? null, selected?.supplier_id ?? null,
      est?.cost_in_sales ?? null, selected ? toTwd(selected.estimated_total, selected.exchange_rate) : null, est?.profit ?? null, est?.margin ?? null,
      JSON.stringify(supplierQuotes), d.change_note, user.id, d.quote_kind ?? 'mini', JSON.stringify(d.freight_detail ?? {}), JSON.stringify(d.rate_lines ?? [])],
  );
  const style = normalizeStyle(d.style, (await getSettings(t)).quotation.style);
  await t.q('insert into quotation_version_styles (version_id, style, updated_by) values ($1, $2, $3)', [v!.id, JSON.stringify(style), user.id]);
  if (['pending_cost', 'costed'].includes(inq.status)) {
    await t.q("update inquiries set status = 'quoted', status_changed_at = now(), updated_at = now() where id = $1", [inquiryId]);
  }
  await audit(t, user, {
    action: versionNo === 1 ? 'create' : 'revise', entity: 'quotation', id: quotation.id,
    summary: `${versionNo === 1 ? '建立報價' : `報價另存 v${versionNo}`} ${quotation.quotation_no}：${d.currency} ${priced.total}${d.change_note ? `（${d.change_note}）` : ''}`,
    after: { version_id: v!.id, total_amount: priced.total, currency: d.currency, unit_price: d.unit_price, charge_qty: d.charge_qty },
  });
  return { id: quotation.id as string, version: versionNo };
}

/** 轉為成交案件：鎖定採用的報價版本與合作廠商，建立訂單與出貨紀錄 */
export async function writeOrder(t: Db, user: SessionUser, quotationId: string, d: OrderData) {
  const q = await t.one<any>('select * from quotations where id = $1 and deleted_at is null for update', [quotationId]);
  if (!q) throw new UserError('找不到報價單');
  const inq = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [q.inquiry_id]);
  if (!inq) throw new UserError('找不到詢價');
  if (inq.status === 'cancelled') throw new UserError('此詢價已取消，不能成交');
  if (await t.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [q.inquiry_id])) throw new UserError('此詢價已經成交過了');
  const v = await t.one<any>('select * from quotation_versions where quotation_id = $1 and version_no = $2', [quotationId, d.version_no]);
  if (!v) throw new UserError('找不到報價版本');
  if (v.quote_kind === 'fcl' && !D(v.total_amount).gt(0)) throw new UserError('這版整櫃報價只報每櫃價格、沒有總金額：請先「另存新版本」填上櫃數，再轉成交');
  const sup = await t.one<any>('select * from suppliers where id = $1 and deleted_at is null', [d.supplier_id]);
  if (!sup) throw new UserError('找不到合作廠商');
  let sq: any = null;
  if (d.supplier_quote_id) {
    sq = await t.one<any>('select * from supplier_quotes where id = $1 and inquiry_id = $2 and supplier_id = $3 and deleted_at is null', [d.supplier_quote_id, q.inquiry_id, d.supplier_id]);
    if (!sq) throw new UserError('選擇的成本不屬於這家廠商');
  } else {
    sq = await t.one<any>('select * from supplier_quotes where inquiry_id = $1 and supplier_id = $2 and deleted_at is null and superseded_at is null order by created_at desc limit 1', [q.inquiry_id, d.supplier_id]);
  }
  const no = await nextNo(t, 'order', d.confirmed_date);
  const order = await t.one<any>(
    `insert into orders (order_no, inquiry_id, quotation_id, quotation_version_id, customer_id, supplier_id, supplier_quote_id, confirmed_date,
        sales_currency, sales_rate, sales_amount, est_cost_currency, est_cost_rate, est_cost, notes, created_by, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16) returning *`,
    [no, q.inquiry_id, quotationId, v.id, q.customer_id, d.supplier_id, sq?.id ?? null, d.confirmed_date, v.currency, v.exchange_rate, v.total_amount,
      sq?.currency ?? sup.default_currency, sq?.exchange_rate ?? 1, sq?.estimated_total ?? null, d.notes, user.id],
  );
  await t.q(
    `insert into shipments (order_id, cost_currency, cost_rate, sales_currency, sales_rate, updated_by) values ($1, $2, $3, $4, $5, $6)`,
    [order.id, sq?.currency ?? sup.default_currency, sq?.exchange_rate ?? 1, v.currency, v.exchange_rate, user.id],
  );
  await t.q("update quotations set status = 'accepted', updated_by = $2, updated_at = now() where id = $1", [quotationId, user.id]);
  await t.q("update quotations set status = 'rejected', updated_at = now() where inquiry_id = $1 and id <> $2 and status in ('draft','sent')", [q.inquiry_id, quotationId]);
  await t.q("update inquiries set status = 'won', status_changed_at = now(), updated_by = $2, updated_at = now() where id = $1", [q.inquiry_id, user.id]);
  await audit(t, user, {
    action: 'convert', entity: 'order', id: order.id,
    summary: `${q.quotation_no} v${d.version_no} 轉為成交案件 ${no}（合作廠商 ${sup.name}，${v.currency} ${v.total_amount}）`,
    after: { order_no: no, quotation_version: d.version_no, supplier: sup.name, sales_amount: v.total_amount, est_cost: sq?.estimated_total ?? null },
  });
  await audit(t, user, { action: 'status', entity: 'inquiry', id: inq.id, summary: `${inq.inquiry_no} 已成交（${no}）`, before: { status: inq.status }, after: { status: 'won' } });
  return { id: order.id as string };
}
