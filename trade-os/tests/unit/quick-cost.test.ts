import { describe, expect, it } from 'vitest';
import { cheapestOf, toTwdAmount } from '@/lib/quick-cost';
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
