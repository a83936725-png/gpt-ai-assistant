import 'server-only';
import type { Db } from '../db';
import type { SessionUser } from '../auth';
import { audit } from '../audit';
import { UserError } from '../errors';
import { computeChargeable, D, inquiryCargoTotals, supplierCost } from '../calc';
import { resolveRule } from './rules';

export interface CostInput {
  supplier_id: string;
  quote_date: string;
  pricing_method: 'per_kg' | 'per_cbm' | 'per_piece' | 'fixed';
  unit_price: string;
  charge_qty: string;
  currency: 'TWD' | 'CNY' | 'USD';
  exchange_rate: string;
  base_fee?: string | null;
  extra_fees?: string | null;
  extra_fee_note?: string | null;
  min_charge_amount?: string | null;
  actual_total?: string | null;
  notes?: string | null;
  /** 每公斤單價時，計費數量自動用計費重量（依計費規則：實重、材積重取大、進位、最低計費重量） */
  auto_qty?: boolean;
}

/**
 * 寫入一筆廠商成本。reviseOf 有值時另存新版本（舊版本保留、標記被取代），不覆蓋。
 * 呼叫端要先確認使用者有成本權限。
 */
export async function writeSupplierQuote(t: Db, user: SessionUser, inquiryId: string, reviseOf: string | null, d: CostInput) {
  if (d.currency === 'TWD' && D(d.exchange_rate).cmp(1) !== 0) throw new UserError('台幣的匯率必須是 1');
  const inq = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [inquiryId]);
  if (!inq) throw new UserError('找不到詢價');
  const sup = await t.one<any>('select * from suppliers where id = $1 and deleted_at is null', [d.supplier_id]);
  if (!sup) throw new UserError('找不到廠商');
  const items = await t.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [inquiryId]);
  const rule = await resolveRule(t, d.supplier_id, inq.transport_mode);
  const totals = inquiryCargoTotals(items, inq);
  const chargeable = computeChargeable(totals, rule);
  const minCharge = d.min_charge_amount ?? rule?.min_charge_amount ?? sup.min_charge_amount ?? null;
  const qty = d.auto_qty && d.pricing_method === 'per_kg' ? chargeable.chargeable_weight_kg : d.charge_qty;
  const cost = supplierCost({ ...d, charge_qty: qty, base_fee: d.base_fee ?? null, extra_fees: d.extra_fees ?? null, min_charge_amount: minCharge });
  let revision = 1;
  let rootId: string | null = null;
  let prev: any = null;
  if (reviseOf) {
    prev = await t.one<any>('select * from supplier_quotes where id = $1 and inquiry_id = $2 and deleted_at is null for update', [reviseOf, inquiryId]);
    if (!prev) throw new UserError('找不到原本的成本紀錄');
    if (prev.superseded_at) throw new UserError('這筆成本已經有更新的版本，請從最新版本修改');
    revision = prev.revision + 1;
    rootId = prev.root_id ?? prev.id;
  }
  const row = await t.one<any>(
    `insert into supplier_quotes (inquiry_id, supplier_id, quote_date, pricing_method, unit_price, charge_qty, currency, exchange_rate,
        base_fee, extra_fees, extra_fee_note, min_charge_amount, estimated_total, actual_total, charge_rule_id, calc_snapshot, notes,
        revision, root_id, supersedes_id, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) returning *`,
    [inquiryId, d.supplier_id, d.quote_date, d.pricing_method, d.unit_price, qty, d.currency, d.exchange_rate,
      d.base_fee ?? 0, d.extra_fees ?? 0, d.extra_fee_note ?? null, minCharge, cost.total, d.actual_total ?? null, rule?.id ?? null,
      JSON.stringify({ ...totals, ...chargeable, freight: cost.freight, min_applied: cost.minApplied }), d.notes ?? null,
      revision, rootId, prev?.id ?? null, user.id],
  );
  if (prev) {
    await t.q('update supplier_quotes set superseded_at = now() where id = $1', [prev.id]);
    await audit(t, user, {
      action: 'revise', entity: 'supplier_quote', id: row.id, summary: `${sup.name} 成本另存 v${revision}（${inq.inquiry_no}）`,
      before: { unit_price: prev.unit_price, charge_qty: prev.charge_qty, estimated_total: prev.estimated_total, currency: prev.currency },
      after: { unit_price: row.unit_price, charge_qty: row.charge_qty, estimated_total: row.estimated_total, currency: row.currency },
    });
  } else {
    await audit(t, user, { action: 'create', entity: 'supplier_quote', id: row.id, summary: `新增 ${sup.name} 成本 ${d.currency} ${cost.total}（${inq.inquiry_no}）`, after: row });
  }
  if (inq.status === 'pending_cost') {
    await t.q("update inquiries set status = 'costed', status_changed_at = now(), updated_at = now() where id = $1", [inquiryId]);
  }
  return { id: row.id as string, total: cost.total };
}

/** 這筆貨的計費重量（依廠商＋運輸方式的計費規則；supplierId 為 null 時用預設規則，給賣價用） */
export async function chargeableFor(t: Db, inquiryId: string, supplierId: string | null) {
  const inq = await t.one<any>('select * from inquiries where id = $1', [inquiryId]);
  if (!inq) throw new UserError('找不到詢價');
  const items = await t.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [inquiryId]);
  const rule = await resolveRule(t, supplierId, inq.transport_mode);
  return computeChargeable(inquiryCargoTotals(items, inq), rule);
}
