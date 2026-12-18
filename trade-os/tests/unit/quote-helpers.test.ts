import { describe, expect, it } from 'vitest';
import {
  customerPaymentText, getTermLine, markupUnitPrice, percentDiscount, roundOffDiscount, setTermLine,
} from '@/lib/quote-helpers';

describe('報價條款裡的付款方式、稅別', () => {
  const base = '1. 報價不含關稅\n2. 實際以出貨重量為準';
  it('新增時放在最前面，不動其他條款', () => {
    const t = setTermLine(base, '付款方式', '月結 30 天');
    expect(t).toBe(`付款方式：月結 30 天\n${base}`);
    expect(getTermLine(t, '付款方式')).toBe('月結 30 天');
  });
  it('付款方式維持在稅別前面；再按一次只換掉那一行', () => {
    let t = setTermLine(base, '稅別', '未稅');
    t = setTermLine(t, '付款方式', '貨到付款');
    expect(t.split('\n').slice(0, 2)).toEqual(['付款方式：貨到付款', '稅別：未稅']);
    t = setTermLine(t, '稅別', '含稅');
    expect(t).toBe(`付款方式：貨到付款\n稅別：含稅\n${base}`);
  });
  it('移除那一行；條款原本是空的也可以', () => {
    expect(setTermLine(`付款方式：貨到付款\n${base}`, '付款方式', null)).toBe(base);
    expect(setTermLine('', '稅別', '未稅')).toBe('稅別：未稅');
    expect(getTermLine('付款方式: 月結', '付款方式')).toBe('月結');
    expect(getTermLine(base, '稅別')).toBeNull();
  });
  it('依客戶資料產生付款方式', () => {
    expect(customerPaymentText({ billing_cycle: 'monthly', payment_terms_days: 30 })).toBe('月結 30 天');
    expect(customerPaymentText({ billing_cycle: 'per_shipment', payment_terms_days: 7 })).toBe('收到請款單 7 天內付款');
    expect(customerPaymentText({ billing_cycle: 'per_shipment', payment_terms_days: 0 })).toBeNull();
  });
});

describe('折扣與加成', () => {
  it('打折：台幣到整數、外幣到小數 2 位', () => {
    expect(percentDiscount('6200', 5, 'TWD')).toBe('310');
    expect(percentDiscount('1234', 5, 'TWD')).toBe('62');
    expect(percentDiscount('1234.5', 5, 'USD')).toBe('61.73');
    expect(percentDiscount('0', 5, 'TWD')).toBe('');
  });
  it('抹零到整百', () => {
    expect(roundOffDiscount('6280')).toBe('80');
    expect(roundOffDiscount('6200')).toBeNull();
    expect(roundOffDiscount('6280.5')).toBe('80.50');
    expect(roundOffDiscount('80')).toBeNull();
  });
  it('成本加成算單價（無條件進位）', () => {
    // 成本 1,400，加 20% = 1,680，350 KG → 4.8
    expect(markupUnitPrice('1400', 20, '350', 'per_kg', 'TWD')).toBe('4.8');
    // 2.28 CBM，成本 4,000 加 15% = 4,600 → 2017.54… 進位到 2017.6
    expect(markupUnitPrice('4000', 15, '2.28', 'per_cbm', 'TWD')).toBe('2017.6');
    // 固定價：台幣到整數
    expect(markupUnitPrice('1333', 10, '0', 'fixed', 'TWD')).toBe('1467');
    expect(markupUnitPrice('100', 10, '3', 'per_kg', 'USD')).toBe('36.67');
    expect(markupUnitPrice('0', 10, '3', 'per_kg', 'TWD')).toBeNull();
    expect(markupUnitPrice('100', 10, '0', 'per_kg', 'TWD')).toBeNull();
  });
});
