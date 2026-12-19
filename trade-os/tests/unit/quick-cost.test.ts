import { describe, expect, it } from 'vitest';
import { cheapestOf, lowGap, priceGap, toTwdAmount, missingPrice, missingSell, quickCounts } from '@/lib/quick-cost';
import { normalizeFeatures } from '@/lib/features';

describe('范范、小小價格比較', () => {
  const fan = 'fan';
  const xiao = 'xiao';
  it('換算台幣後標出比較便宜的那家', () => {
    expect(cheapestOf({ [fan]: { total: '1300', currency: 'TWD', rate: '1' }, [xiao]: { total: '300', currency: 'CNY', rate: '4.5' } }, [fan, xiao])).toBe(fan);
    expect(cheapestOf({ [fan]: { total: '1400', currency: 'TWD', rate: '1' }, [xiao]: { total: '280', currency: 'CNY', rate: '4.5' } }, [fan, xiao])).toBe(xiao);
  });
  it('只有一家報價、或一樣便宜時不標示', () => {
    expect(cheapestOf({ [fan]: { total: '1400', currency: 'TWD', rate: '1' } }, [fan, xiao])).toBeNull();
    expect(cheapestOf({ [fan]: { total: '1350', currency: 'TWD', rate: '1' }, [xiao]: { total: '300', currency: 'CNY', rate: '4.5' } }, [fan, xiao])).toBeNull();
  });
  it('沒有匯率的外幣不比較', () => {
    expect(toTwdAmount({ total: '300', currency: 'CNY', rate: '' })).toBeNull();
    expect(toTwdAmount({ total: '300', currency: 'CNY', rate: '4.45' })).toBe('1335.00');
  });
});

describe('功能開關', () => {
  it('預設：詢價管理、報價單先藏起來', () => {
    expect(normalizeFeatures(null)).toEqual({ inquiries: false, quotations: false });
    expect(normalizeFeatures({ quotations: true, inquiries: 'yes' })).toEqual({ inquiries: false, quotations: true });
  });
});

describe('quickCounts（快速報價表的篩選筆數）', () => {
  const twd = (total: string) => ({ total, currency: 'TWD', rate: '1' });
  const row = (costs: Record<string, ReturnType<typeof twd>> | null, extra: Partial<{ quoted: string[]; sell_price: string | null; quote_total: string | null }> = {}) => ({
    costs, quoted: extra.quoted ?? Object.keys(costs ?? {}), sell_price: extra.sell_price === undefined ? '100' : extra.sell_price, quote_total: extra.quote_total ?? null,
  });
  const rows = [
    row({ fan: twd('1400'), xiao: twd('1450') }),
    row({ fan: twd('900'), xiao: twd('800') }),
    row({ xiao: twd('800') }, { sell_price: null }),
    row({}),
  ];
  it('算出還缺價格、各家比較便宜、還沒填賣價', () => {
    const c = quickCounts(rows, ['fan', 'xiao'], true);
    expect(c).toEqual({ total: 4, missing: 2, noSell: 1, cheaper: { fan: 1, xiao: 1 } });
  });
  it('沒有成本權限：只看有沒有報價，不算便宜', () => {
    const blind = rows.map((r) => ({ ...r, costs: null }));
    const c = quickCounts(blind, ['fan', 'xiao'], false);
    expect(c.missing).toBe(2);
    expect(c.cheaper).toEqual({ fan: 0, xiao: 0 });
    expect(missingPrice(blind[0], ['fan', 'xiao'], false)).toBe(false);
  });
  it('有正式報價單金額就不算還沒填賣價', () => {
    expect(missingSell(row({}, { sell_price: null, quote_total: '500' }))).toBe(false);
  });
});

describe('價差太低的提醒（只提醒，不擋）', () => {
  const alert = { enabled: true, min_per_kg: '10', min_percent: '15' };
  const sell = (unit: string, kg: string) => ({ method: 'per_kg' as const, unit, total: (Number(unit) * Number(kg)).toFixed(2), currency: 'TWD', rate: '1' });
  const cost = (unit: string, kg: string) => ({ method: 'per_kg' as const, unit, total: (Number(unit) * Number(kg)).toFixed(2), currency: 'TWD', rate: '1' });
  it('每公斤多不到設定就提醒', () => {
    expect(lowGap(priceGap(sell('10', '300'), cost('6', '300')), alert)).toBe('每公斤只多 NT$4/kg（設定至少多 NT$10/kg）');
  });
  it('毛利率太低也提醒（兩個原因都列出來）', () => {
    expect(lowGap(priceGap(sell('55', '100'), cost('50', '100')), alert)).toBe('每公斤只多 NT$5/kg（設定至少多 NT$10/kg）、毛利率 9.1%（設定至少 15%）');
  });
  it('賠錢的寫「賠」', () => {
    expect(lowGap(priceGap(sell('45', '100'), cost('50', '100')), alert)).toContain('每公斤賠 NT$5/kg');
  });
  it('價差夠、關掉提醒、或沒填的條件就不提醒', () => {
    expect(lowGap(priceGap(sell('68', '400'), cost('50', '400')), alert)).toBeNull();
    expect(lowGap(priceGap(sell('10', '300'), cost('6', '300')), { ...alert, enabled: false })).toBeNull();
    expect(lowGap(priceGap(sell('10', '300'), cost('6', '300')), { enabled: true, min_per_kg: null, min_percent: '15' })).toBeNull();
    expect(lowGap(null, alert)).toBeNull();
  });
  it('人民幣成本換算台幣再比', () => {
    // 賣 NT$50/kg，成本 RMB 10/kg × 4.5 = NT$45/kg → 只多 NT$5
    const rmb = { method: 'per_kg' as const, unit: '10', total: '1000.00', currency: 'CNY', rate: '4.5' };
    expect(lowGap(priceGap(sell('50', '100'), rmb), alert)).toContain('每公斤只多 NT$5/kg');
  });
});
