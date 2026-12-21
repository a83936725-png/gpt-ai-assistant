import { describe, expect, it } from 'vitest';
import { billingText, billingTotals, cargoBrief, type BillingLine } from '@/lib/billing-text';

const line = (p: Partial<BillingLine>): BillingLine => ({
  id: 'x', receivable_no: 'AR-202612-0001', order_no: 'ORD-202612-0001', product_name: '五金零件', direction: 'import', transport_mode: '海運',
  origin: null, destination: null, ship_date: '2026-12-21', pieces: '12', weight_kg: '350.000', cbm: '0.432000', detail: [],
  amount: '24500.00', currency: 'TWD', received: '0.00', outstanding: '24500.00', billed_date: null, due_date: null, status: 'to_bill', ...p,
});

describe('客戶請款單', () => {
  it('每個幣別分開加總，不會把台幣和美金加在一起', () => {
    const t = billingTotals([
      line({ amount: '24500.00', received: '4500.00', outstanding: '20000.00' }),
      line({ amount: '100.50', currency: 'USD', outstanding: '100.50' }),
      line({ amount: '0.10', outstanding: '0.10' }),
    ]);
    expect(t).toEqual([
      { currency: 'TWD', amount: '24500.10', received: '4500.00', outstanding: '20000.10', n: 2 },
      { currency: 'USD', amount: '100.50', received: '0.00', outstanding: '100.50', n: 1 },
    ]);
  });

  it('貨物寫件數、重量、材積（沒填的不寫）', () => {
    expect(cargoBrief(line({}))).toBe('12 件・350 kg・0.432 CBM');
    expect(cargoBrief(line({ pieces: null, cbm: '0' }))).toBe('350 kg');
  });

  it('LINE 文字：明細、計費說明、已收、付款期限、匯款資訊', () => {
    const txt = billingText({
      customer: '大成五金',
      lines: [
        line({ detail: ['計費 350 KG × 70'] }),
        line({ product_name: '布料', ship_date: '2026-12-22', direction: 'export', transport_mode: '海快', pieces: null, weight_kg: '520', cbm: null, amount: '33800.00', received: '3800.00', outstanding: '30000.00' }),
      ],
      due: '2027-01-20',
      bank: '銀行：示範銀行\n帳號：000-000',
      from: '示範公司 王小明',
    });
    expect(txt).toContain('大成五金 您好：');
    expect(txt).toContain('共 2 筆');
    expect(txt).toContain('1. 12/21 出貨｜五金零件｜進口・海運｜12 件・350 kg・0.432 CBM');
    expect(txt).toContain('計費 350 KG × 70 = TWD 24,500');
    expect(txt).toContain('2. 12/22 出貨｜布料｜出口・海快｜520 kg');
    expect(txt).toContain('TWD 33,800（已收 TWD 3,800）');
    expect(txt).toContain('合計 TWD 58,300，已收 TWD 3,800');
    expect(txt).toContain('本次請款 TWD 54,500');
    expect(txt).toContain('付款期限：2027/1/20');
    expect(txt).toContain('匯款資訊：\n銀行：示範銀行\n帳號：000-000');
    expect(txt.trim().endsWith('示範公司 王小明')).toBe(true);
    expect(txt).not.toMatch(/成本|毛利|范范|小小/);
  });

  it('兩種幣別：各寫各的', () => {
    const txt = billingText({ customer: 'A', lines: [line({}), line({ currency: 'USD', amount: '120.00', outstanding: '120.00' })], due: null });
    expect(txt).toContain('請款金額 TWD 24,500');
    expect(txt).toContain('請款金額 USD 120.00');
    expect(txt).toContain('不同幣別分開計算');
    expect(txt).not.toContain('付款期限');
  });
});
