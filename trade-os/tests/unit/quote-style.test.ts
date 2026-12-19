import { describe, expect, it } from 'vitest';
import { DEFAULT_QUOTE_STYLE, NEW_QUOTE_STYLE, colorHex, customerSafeVersion, normalizeStyle, starLines, withLayout } from '@/lib/quote-style';
import { quoteText } from '@/lib/quote-text';

describe('報價單樣式', () => {
  it('沒有存樣式的舊報價單用預設值', () => {
    expect(normalizeStyle(null)).toEqual(DEFAULT_QUOTE_STYLE);
    expect(normalizeStyle(undefined, { ...DEFAULT_QUOTE_STYLE, color: 'teal' }).color).toBe('teal');
  });
  it('不認得的標題、顏色、開關會被擋掉', () => {
    const s = normalizeStyle({ title: '<script>', color: 'pink', show_bank: 'yes', show_cargo: false });
    expect(s.title).toBe('報價單');
    expect(s.color).toBe('navy');
    expect(s.show_bank).toBe(false);
    expect(s.show_cargo).toBe(false);
    expect(colorHex(s)).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('可選的標題與顏色', () => {
    const s = normalizeStyle({ title: '估價單', color: 'green', show_signature: false });
    expect(s).toMatchObject({ title: '估價單', color: 'green', show_signature: false, show_terms: true });
  });
});

describe('運費報價單版型', () => {
  it('以前存的樣式沒有版型：維持一般版型；完全沒存才用新的預設（運費報價單）', () => {
    expect(normalizeStyle({ title: '估價單' }, NEW_QUOTE_STYLE).layout).toBe('standard');
    expect(normalizeStyle(null, NEW_QUOTE_STYLE)).toMatchObject({ layout: 'freight', title: '運費報價單' });
    expect(normalizeStyle({ layout: 'freight', title: '估價單' }).layout).toBe('freight');
    expect(normalizeStyle({ layout: 'excel' }).layout).toBe('standard');
  });
  it('換版型：預設標題跟著換，自己選的標題保留', () => {
    expect(withLayout({ ...DEFAULT_QUOTE_STYLE, title: '報價單' }, 'freight').title).toBe('運費報價單');
    expect(withLayout({ ...NEW_QUOTE_STYLE }, 'standard')).toMatchObject({ layout: 'standard', title: '報價單' });
    expect(withLayout({ ...DEFAULT_QUOTE_STYLE, title: '估價單' }, 'freight')).toMatchObject({ layout: 'freight', title: '估價單' });
  });
  it('條款變成 ★ 一行一項：拿掉原本的編號、空行', () => {
    expect(starLines('付款方式：月結 30 天\n1. 以實際尺寸為準。\n\n2、不含關稅\n★ 有效期限如上\n- 其他')).toEqual(['付款方式：月結 30 天', '以實際尺寸為準。', '不含關稅', '有效期限如上', '其他']);
    expect(starLines(null)).toEqual([]);
  });
});

describe('沒有成本權限時送到瀏覽器的資料', () => {
  it('拿掉成本、毛利、採用廠商與內部備註', () => {
    const v = customerSafeVersion({
      customer_name: 'A', total_amount: '100', cost_snapshot: [{ supplier_name: '范范' }], est_cost: '80', est_cost_twd: '80',
      est_profit: '20', est_margin: '0.2', internal_notes: '內部', selected_supplier_quote_id: 'x', selected_supplier_id: 'y',
    });
    expect(v).toEqual({ customer_name: 'A', total_amount: '100', cost_snapshot: [] });
    expect(JSON.stringify(v)).not.toMatch(/范范|內部|est_/);
  });
});

describe('複製文字報價跟著樣式', () => {
  const v = {
    version_no: 1, quote_date: '2026-12-18', valid_until: null, customer_name: '客戶甲', product_name: '五金', direction: 'import', transport_mode: '海運',
    origin: '廈門', destination: '金門', pieces: 1, total_weight_kg: '10', total_cbm: '0.1', pricing_method: 'fixed', charge_qty: '1', unit_price: '1000',
    extra_charges: [], discount: '0', currency: 'TWD', total_amount: '1000', terms: '付款方式：貨到付款', customer_notes: '',
  };
  it('標題、條款、匯款資訊', () => {
    const t = quoteText({ quotation_no: 'QT-1' }, v, '小微', { style: normalizeStyle({ title: '估價單', show_terms: false, show_bank: true }), brand: { company_line: '', bank_info: '帳號 123' } });
    expect(t).toContain('估價單');
    expect(t).not.toContain('貨到付款');
    expect(t).toContain('帳號 123');
    const t2 = quoteText({ quotation_no: 'QT-1' }, v, '小微');
    expect(t2).toContain('貨到付款');
    expect(t2).not.toContain('帳號');
  });
});
