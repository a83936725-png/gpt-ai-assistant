import { describe, expect, it } from 'vitest';
import {
  cargoLine, cargoTotals, computeChargeable, convert, profit, quoteTotal, roundStep, suggestChargeQty, sum, supplierCost, toTwd,
} from '@/lib/calc';

describe('材積與重量', () => {
  it('CBM = 長×寬×高 ÷ 1,000,000', () => {
    const l = cargoLine({ length_cm: 60, width_cm: 40, height_cm: 50, unit_weight_kg: 12.5, quantity: 3 });
    expect(l.unit_cbm).toBe('0.120000');
    expect(l.total_cbm).toBe('0.360000');
    expect(l.total_weight_kg).toBe('37.500');
  });

  it('多筆貨物加總不會有浮點誤差', () => {
    const t = cargoTotals([
      { length_cm: 10.1, width_cm: 20.2, height_cm: 30.3, unit_weight_kg: 0.1, quantity: 3 },
      { length_cm: 0.1, width_cm: 0.2, height_cm: 0.3, unit_weight_kg: 0.2, quantity: 1 },
    ]);
    expect(t.pieces).toBe(4);
    expect(t.total_weight_kg).toBe('0.500');
    // 10.1*20.2*30.3 = 6181.806 → ×3 = 18545.418 cm³；0.1*0.2*0.3 = 0.006
    expect(t.volume_cm3).toBe('18545.42');
    expect(t.total_cbm).toBe('0.018545');
  });
});

describe('計費規則（不寫死，依規則計算）', () => {
  const totals = cargoTotals([{ length_cm: 60, width_cm: 40, height_cm: 50, unit_weight_kg: 5, quantity: 2 }]);

  it('除數 6000、實重與材積重取大、0.5 公斤無條件進位', () => {
    const c = computeChargeable(totals, { volumetric_method: 'divisor', volumetric_divisor: 6000, chargeable_basis: 'max', weight_round_step: 0.5, weight_round_mode: 'up', cbm_round_mode: 'none' });
    // 240000 cm³ ÷ 6000 = 40 kg（實重 10 kg）
    expect(c.volumetric_weight_kg).toBe('40.000');
    expect(c.chargeable_weight_kg).toBe('40.000');
  });

  it('除數 5000 與最低計費重量', () => {
    const small = cargoTotals([{ length_cm: 10, width_cm: 10, height_cm: 10, unit_weight_kg: 0.3, quantity: 1 }]);
    const c = computeChargeable(small, { volumetric_method: 'divisor', volumetric_divisor: 5000, chargeable_basis: 'max', weight_round_step: 0.5, weight_round_mode: 'up', min_chargeable_weight: 1, cbm_round_mode: 'none' });
    expect(c.chargeable_weight_kg).toBe('1.000');
  });

  it('CBM 係數換算與材積進位', () => {
    const c = computeChargeable(totals, { volumetric_method: 'cbm_factor', cbm_factor: 167, chargeable_basis: 'max', weight_round_step: 1, weight_round_mode: 'up', cbm_round_step: 0.1, cbm_round_mode: 'up', min_chargeable_cbm: 1 });
    expect(c.volumetric_weight_kg).toBe('40.080');
    expect(c.chargeable_weight_kg).toBe('41.000');
    expect(c.chargeable_cbm).toBe('1.000000'); // 0.24 → 0.3 → 最低 1
  });

  it('沒有規則時用實際重量', () => {
    expect(computeChargeable(totals, null).chargeable_weight_kg).toBe('10.000');
  });

  it('roundStep 各種進位方式', () => {
    expect(roundStep('12.1', '0.5', 'up').toString()).toBe('12.5');
    expect(roundStep('12.1', '0.5', 'down').toString()).toBe('12');
    expect(roundStep('12.25', '0.5', 'nearest').toString()).toBe('12.5');
    expect(roundStep('12.1', '0.5', 'none').toString()).toBe('12.1');
  });

  it('依計價方式建議計費數量', () => {
    const ch = computeChargeable(totals, null);
    expect(suggestChargeQty('per_piece', totals, ch)).toBe('2');
    expect(suggestChargeQty('fixed', totals, ch)).toBe('1');
    expect(suggestChargeQty('per_cbm', totals, ch)).toBe('0.2400');
  });
});

describe('成本、報價與毛利', () => {
  it('廠商成本含最低計費金額', () => {
    expect(supplierCost({ pricing_method: 'per_kg', unit_price: '12.5', charge_qty: '3', base_fee: 0, extra_fees: 0, min_charge_amount: 100 })).toEqual({ freight: '100.00', total: '100.00', minApplied: true });
    expect(supplierCost({ pricing_method: 'per_kg', unit_price: '12.5', charge_qty: '40', base_fee: '50', extra_fees: '30.5' }).total).toBe('580.50');
  });

  it('報價總額 = 運費 + 額外收費 − 折扣', () => {
    const q = quoteTotal({ pricing_method: 'per_kg', unit_price: '0.1', charge_qty: '3', extra_charges: [{ amount: '0.2' }, { amount: '100' }], discount: '0.3' });
    expect(q).toEqual({ freight: '0.30', extra_total: '100.20', discount: '0.30', total: '100.20' });
  });

  it('不同幣別先依匯率換算再算毛利', () => {
    // 成本 CNY 500（1 CNY = 4.5 TWD）= TWD 2250；報價 TWD 3000
    const p = profit('3000', '1', '500', '4.5');
    expect(p.cost_in_sales).toBe('2250.00');
    expect(p.profit).toBe('750.00');
    expect(p.margin).toBe('25.0000');
    expect(toTwd('100', '32.5')).toBe('3250.00');
    expect(convert('3250', '1', '32.5')).toBe('100.00');
  });

  it('金額加總使用精確小數', () => {
    expect(sum(['0.1', '0.2', null, '0.3'])).toBe('0.60');
  });
});
