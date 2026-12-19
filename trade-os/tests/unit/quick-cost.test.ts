import { describe, expect, it } from 'vitest';
import { cheapestOf, toTwdAmount, missingPrice, missingSell, quickCounts } from '@/lib/quick-cost';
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
