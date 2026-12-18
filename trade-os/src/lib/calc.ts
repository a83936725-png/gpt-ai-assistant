/**
 * 計算核心：材積、重量、計費重量、成本、報價、毛利。
 * 全部使用 decimal.js 精確十進位計算，不使用 JavaScript 浮點數。
 * 這個檔案沒有任何伺服器相依，瀏覽器試算與伺服器存檔用的是同一份公式。
 */
import Decimal from 'decimal.js';

const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Num = string | number | Decimal | null | undefined;

export function D(v: Num): Decimal {
  if (v === null || v === undefined || v === '') return new Dec(0);
  if (v instanceof Decimal) return new Dec(v.toString());
  const s = typeof v === 'number' ? String(v) : v.trim().replace(/,/g, '');
  try {
    const d = new Dec(s);
    return d.isFinite() ? d : new Dec(0);
  } catch {
    return new Dec(0);
  }
}

export function isNum(v: unknown): boolean {
  if (v === null || v === undefined || v === '') return false;
  try {
    return new Dec(String(v).replace(/,/g, '')).isFinite();
  } catch {
    return false;
  }
}

export const money = (v: Num) => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const fixed = (v: Num, dp: number) => D(v).toFixed(dp, Decimal.ROUND_HALF_UP);

export type RoundMode = 'none' | 'up' | 'nearest' | 'down';

/** 依「級距」進位：例如 0.5 公斤無條件進位 → 12.1 變 12.5 */
export function roundStep(v: Num, step: Num, mode: RoundMode): Decimal {
  const value = D(v);
  if (!step || mode === 'none') return value;
  const s = D(step);
  if (s.lte(0)) return value;
  const n = value.div(s);
  let r: Decimal;
  if (mode === 'up') r = n.ceil();
  else if (mode === 'down') r = n.floor();
  else r = n.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return r.mul(s);
}

// ───────────── 貨物尺寸 ─────────────
export interface CargoInput {
  name?: string;
  length_cm: Num;
  width_cm: Num;
  height_cm: Num;
  unit_weight_kg: Num;
  quantity: Num;
  packaging?: string | null;
}

export interface CargoLine {
  unit_cbm: string;      // 6 位小數
  total_cbm: string;
  total_weight_kg: string; // 3 位小數
  volume_cm3: string;
}

/** 單件材積 = 長×寬×高 ÷ 1,000,000；總材積 = 單件材積 × 件數；總重量 = 單件重量 × 件數 */
export function cargoLine(item: CargoInput): CargoLine {
  const l = D(item.length_cm);
  const w = D(item.width_cm);
  const h = D(item.height_cm);
  const qty = D(item.quantity);
  const unitVolume = l.mul(w).mul(h);
  const unitCbm = unitVolume.div(1_000_000);
  return {
    unit_cbm: unitCbm.toFixed(6, Decimal.ROUND_HALF_UP),
    total_cbm: unitCbm.mul(qty).toFixed(6, Decimal.ROUND_HALF_UP),
    total_weight_kg: D(item.unit_weight_kg).mul(qty).toFixed(3, Decimal.ROUND_HALF_UP),
    volume_cm3: unitVolume.mul(qty).toFixed(2, Decimal.ROUND_HALF_UP),
  };
}

export interface CargoTotals {
  pieces: number;
  total_weight_kg: string;
  total_cbm: string;
  volume_cm3: string;
}

export function cargoTotals(items: CargoInput[]): CargoTotals {
  let pieces = new Dec(0);
  let weight = new Dec(0);
  let cbm = new Dec(0);
  let volume = new Dec(0);
  for (const it of items) {
    const line = cargoLine(it);
    pieces = pieces.add(D(it.quantity));
    weight = weight.add(line.total_weight_kg);
    cbm = cbm.add(line.total_cbm);
    // 體積用未四捨五入的值加總（材積重量計算才精確）
    volume = volume.add(D(it.length_cm).mul(D(it.width_cm)).mul(D(it.height_cm)).mul(D(it.quantity)));
  }
  return {
    pieces: pieces.toNumber(),
    total_weight_kg: weight.toFixed(3),
    total_cbm: cbm.toFixed(6),
    volume_cm3: volume.toFixed(2),
  };
}

/** 整批數量（快速報價表沒填逐件尺寸時，直接填件數、總重、總材積） */
export interface BulkCargo { bulk_pieces?: Num | null; bulk_weight_kg?: Num | null; bulk_cbm?: Num | null }

/** 詢價的貨物合計：有逐件明細就用明細；沒有明細才用整批數量 */
export function inquiryCargoTotals(items: CargoInput[], bulk?: BulkCargo | null): CargoTotals {
  if (items.length || !bulk) return cargoTotals(items);
  const cbm = isNum(bulk.bulk_cbm) ? D(bulk.bulk_cbm) : new Dec(0);
  return {
    pieces: isNum(bulk.bulk_pieces) ? D(bulk.bulk_pieces).toNumber() : 0,
    total_weight_kg: (isNum(bulk.bulk_weight_kg) ? D(bulk.bulk_weight_kg) : new Dec(0)).toFixed(3),
    total_cbm: cbm.toFixed(6),
    volume_cm3: cbm.mul(1_000_000).toFixed(2),
  };
}

// ───────────── 計費規則 ─────────────
export interface ChargeRule {
  id?: string;
  name?: string;
  volumetric_method: 'divisor' | 'cbm_factor' | 'none';
  volumetric_divisor?: Num;
  cbm_factor?: Num;
  chargeable_basis: 'max' | 'actual' | 'volumetric';
  weight_round_step?: Num;
  weight_round_mode: RoundMode;
  min_chargeable_weight?: Num;
  cbm_round_step?: Num;
  cbm_round_mode: RoundMode;
  min_chargeable_cbm?: Num;
  min_charge_amount?: Num;
  is_confirmed?: boolean;
}

export interface Chargeable {
  volumetric_weight_kg: string;
  chargeable_weight_kg: string;
  chargeable_cbm: string;
  rule_name: string | null;
  rule_confirmed: boolean;
}

export function computeChargeable(totals: CargoTotals, rule: ChargeRule | null | undefined): Chargeable {
  const actual = D(totals.total_weight_kg);
  const cbm = D(totals.total_cbm);
  if (!rule) {
    return {
      volumetric_weight_kg: '0.000',
      chargeable_weight_kg: actual.toFixed(3),
      chargeable_cbm: cbm.toFixed(6),
      rule_name: null,
      rule_confirmed: false,
    };
  }
  let volumetric = new Dec(0);
  if (rule.volumetric_method === 'divisor' && D(rule.volumetric_divisor).gt(0)) {
    volumetric = D(totals.volume_cm3).div(D(rule.volumetric_divisor));
  } else if (rule.volumetric_method === 'cbm_factor' && D(rule.cbm_factor).gt(0)) {
    volumetric = cbm.mul(D(rule.cbm_factor));
  }
  let basis = actual;
  if (rule.chargeable_basis === 'volumetric') basis = volumetric;
  else if (rule.chargeable_basis === 'max') basis = Decimal.max(actual, volumetric) as Decimal;
  let chargeable = roundStep(basis, rule.weight_round_step, rule.weight_round_mode);
  if (rule.min_chargeable_weight && chargeable.lt(D(rule.min_chargeable_weight))) chargeable = D(rule.min_chargeable_weight);
  let chargeableCbm = roundStep(cbm, rule.cbm_round_step, rule.cbm_round_mode);
  if (rule.min_chargeable_cbm && chargeableCbm.lt(D(rule.min_chargeable_cbm))) chargeableCbm = D(rule.min_chargeable_cbm);
  return {
    volumetric_weight_kg: volumetric.toFixed(3, Decimal.ROUND_HALF_UP),
    chargeable_weight_kg: chargeable.toFixed(3, Decimal.ROUND_HALF_UP),
    chargeable_cbm: chargeableCbm.toFixed(6, Decimal.ROUND_HALF_UP),
    rule_name: rule.name ?? null,
    rule_confirmed: !!rule.is_confirmed,
  };
}

export type PricingMethod = 'per_kg' | 'per_cbm' | 'per_piece' | 'fixed';

/** 依計價方式建議計費數量（使用者可以手動改） */
export function suggestChargeQty(method: PricingMethod, totals: CargoTotals, chargeable: Chargeable): string {
  if (method === 'per_kg') return D(chargeable.chargeable_weight_kg).toFixed(3);
  if (method === 'per_cbm') return D(chargeable.chargeable_cbm).toFixed(4, Decimal.ROUND_UP);
  if (method === 'per_piece') return String(totals.pieces);
  return '1';
}

// ───────────── 廠商成本 ─────────────
export interface SupplierCostInput {
  pricing_method: PricingMethod;
  unit_price: Num;
  charge_qty: Num;
  base_fee?: Num;
  extra_fees?: Num;
  min_charge_amount?: Num;
}

/** 預估總成本 = 運費（單價×計費數量，或固定價格；不足最低計費金額時以最低金額計）＋ 基本運費 ＋ 額外費用 */
export function supplierCost(input: SupplierCostInput) {
  let freight = input.pricing_method === 'fixed' ? D(input.unit_price) : D(input.unit_price).mul(D(input.charge_qty));
  freight = money(freight);
  let minApplied = false;
  if (isNum(input.min_charge_amount) && D(input.min_charge_amount).gt(0) && freight.lt(D(input.min_charge_amount))) {
    freight = money(input.min_charge_amount);
    minApplied = true;
  }
  const total = money(freight.add(D(input.base_fee)).add(D(input.extra_fees)));
  return { freight: freight.toFixed(2), total: total.toFixed(2), minApplied };
}

// ───────────── 客戶報價 ─────────────
export interface QuoteInput {
  pricing_method: PricingMethod;
  unit_price: Num;
  charge_qty: Num;
  extra_charges?: { name?: string; amount: Num }[];
  discount?: Num;
}

/** 報價總金額 = 運費（單價×計費數量，或固定價格）＋ 額外收費 − 優惠折扣 */
export function quoteTotal(input: QuoteInput) {
  const freight = money(input.pricing_method === 'fixed' ? D(input.unit_price) : D(input.unit_price).mul(D(input.charge_qty)));
  const extra = money((input.extra_charges ?? []).reduce((s, x) => s.add(D(x.amount)), new Dec(0)));
  const discount = money(input.discount);
  const total = money(freight.add(extra).sub(discount));
  return { freight: freight.toFixed(2), extra_total: extra.toFixed(2), discount: discount.toFixed(2), total: total.toFixed(2) };
}

// ───────────── 幣別與毛利 ─────────────
/** 匯率定義：1 單位該幣別 = rate 台幣（TWD 的 rate 固定為 1） */
export function toTwd(amount: Num, rate: Num): string {
  const r = D(rate);
  return money(D(amount).mul(r.isZero() ? 1 : r)).toFixed(2);
}

/** 把成本（成本幣別、成本匯率）換算成銷售幣別 */
export function convert(amount: Num, fromRate: Num, toRate: Num): string {
  const to = D(toRate);
  if (to.isZero()) return money(amount).toFixed(2);
  return money(D(amount).mul(D(fromRate)).div(to)).toFixed(2);
}

export function profit(sales: Num, salesRate: Num, cost: Num, costRate: Num) {
  const costInSales = D(convert(cost, costRate, salesRate));
  const s = money(sales);
  const p = money(s.sub(costInSales));
  const margin = s.gt(0) ? p.div(s).mul(100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP) : null;
  return {
    cost_in_sales: costInSales.toFixed(2),
    profit: p.toFixed(2),
    margin: margin ? margin.toFixed(4) : null,
  };
}

export function sum(values: Num[], dp = 2): string {
  return values.reduce<Decimal>((s, v) => s.add(D(v)), new Dec(0)).toFixed(dp, Decimal.ROUND_HALF_UP);
}

export function cmp(a: Num, b: Num): number {
  return D(a).cmp(D(b));
}

export function sub(a: Num, b: Num, dp = 2): string {
  return D(a).sub(D(b)).toFixed(dp, Decimal.ROUND_HALF_UP);
}

export function mul(a: Num, b: Num, dp = 2): string {
  return D(a).mul(D(b)).toFixed(dp, Decimal.ROUND_HALF_UP);
}
