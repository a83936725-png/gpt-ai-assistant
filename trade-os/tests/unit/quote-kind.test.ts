import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KIND_TEMPLATES, cbmReminder, fclFreight, normalizeFreightDetail, normalizeKindTemplates, normalizeRateLines, rateLine, rateText, sameLines,
} from '@/lib/quote-kind';

describe('費率表（LOCAL CHARGE）', () => {
  it('一行的金額文字：單位、第二個價格、At cost、說明', () => {
    expect(rateText(rateLine('併櫃費', '480', 'CBM'))).toBe('NTD 480/CBM');
    expect(rateText(rateLine('吊櫃費', '6300', "20'", { price2: '8800', unit2: 'HQ' }))).toBe("NTD 6,300/20'  NTD 8,800/HQ");
    expect(rateText(rateLine('其他費用', '300', '票', { at_cost: true }))).toBe('At cost');
    expect(rateText(rateLine('保險費', '', '', { note: '基本費 NTD 400' }))).toBe('基本費 NTD 400');
    expect(rateText(rateLine('文件費', '12.5', 'BL', { currency: 'USD' }))).toBe('USD 12.5/BL');
    expect(rateText(rateLine('換單費', '29a', 'BL'))).toBe('NTD 29a/BL');
  });
  it('整理存進來的資料：沒名稱的丟掉、亂填的數字清掉、不認得的幣別當台幣', () => {
    const l = normalizeRateLines([{ name: ' LSS ', price: '1,200', unit: "20'", currency: 'JPY', at_cost: 'yes' }, { name: '', price: '1' }, null, { name: 'X', price: '-5' }]);
    expect(l).toEqual([
      { name: 'LSS', currency: 'TWD', price: '1200', unit: "20'", price2: '', unit2: '', note: '', at_cost: false },
      { name: 'X', currency: 'TWD', price: '', unit: '', price2: '', unit2: '', note: '', at_cost: false },
    ]);
    expect(normalizeRateLines('nope')).toEqual([]);
  });
  it('看範本有沒有改過', () => {
    const t = DEFAULT_KIND_TEMPLATES.lcl.lines;
    expect(sameLines(t.map((x) => ({ ...x })), t)).toBe(true);
    expect(sameLines(t.map((x, i) => (i === 0 ? { ...x, price: '500' } : x)), t)).toBe(false);
  });
});

describe('整櫃海運費', () => {
  it('各櫃型 單價 × 櫃數；沒填櫃數的不算', () => {
    const c = normalizeFreightDetail({ containers: [{ type: "20'", price: '650', qty: '1' }, { type: "40'", price: '1300', qty: '' }, { type: "40'HQ", price: '1300', qty: 2 }] }).containers;
    expect(fclFreight(c)).toBe('3250.00');
    expect(fclFreight(c.map((x) => ({ ...x, qty: '' })))).toBe('0.00');
  });
  it('整理船公司等欄位與櫃型', () => {
    const fd = normalizeFreightDetail({ carrier: ' 長榮 ', cutoff: '週五', containers: [{ type: '', price: '1' }, { type: "20'", price: 'abc', qty: '1000' }] });
    expect(fd).toMatchObject({ carrier: '長榮', cutoff: '週五', transit: '', remark: '', charge_title: '' });
    expect(fd.containers).toEqual([{ type: "20'", price: '', qty: '' }]);
  });
});

describe('散貨／整櫃範本', () => {
  it('預設範本：散貨 6 項、整櫃 5 項', () => {
    expect(DEFAULT_KIND_TEMPLATES.lcl.lines.map((l) => `${l.name} ${rateText(l)}`)).toEqual([
      '併櫃費 NTD 480/CBM', '換單費 NTD 2,950/BL', 'LSS NTD 100/CBM', '報關費 NTD 2,200/BL', '卡車費 NTD 4,500/五板', '其他費用 At cost',
    ]);
    expect(DEFAULT_KIND_TEMPLATES.fcl.title).toBe('LOCAL CHARGE IN KAO');
    expect(DEFAULT_KIND_TEMPLATES.fcl.lines.map((l) => l.name)).toEqual(['吊櫃費', '換單費', 'LSS', '報關費', '拖櫃費']);
  });
  it('系統設定存的範本：只存了一種就另一種用預設', () => {
    const t = normalizeKindTemplates({ fcl: { title: 'LOCAL CHARGE', lines: [{ name: '文件費', price: '1500', unit: 'BL' }] } });
    expect(t.lcl).toEqual(DEFAULT_KIND_TEMPLATES.lcl);
    expect(t.fcl.lines.map(rateText)).toEqual(['NTD 1,500/BL']);
  });
});

describe('散貨／整櫃缺材積提醒', () => {
  it('散貨：計費數量是 0（沒有材積）→ 警告海運費會算成 0', () => {
    const r = cbmReminder('lcl', 'per_cbm', '0.0000', '0');
    expect(r?.level).toBe('warn');
    expect(r?.text).toContain('海運費會算成 0');
    expect(r?.text).toContain('還沒有材積');
  });
  it('散貨：貨有材積但計費數量被清空 → 警告並說出材積', () => {
    expect(cbmReminder('lcl', 'per_cbm', '', '1.500000')?.text).toContain('這筆貨的材積是 1.5 CBM');
  });
  it('散貨：自己填了計費數量，但詢價沒有材積 → 只是小提示', () => {
    expect(cbmReminder('lcl', 'per_cbm', '1.2', null)?.level).toBe('info');
  });
  it('散貨：有材積、有計費數量 → 不提醒', () => {
    expect(cbmReminder('lcl', 'per_cbm', '1.5', '1.5')).toBeNull();
  });
  it('整櫃：沒有材積 → 警告；有材積 → 櫃型容量參考，貨少建議散貨', () => {
    expect(cbmReminder('fcl', 'fixed', '1', '0')?.level).toBe('warn');
    const small = cbmReminder('fcl', 'fixed', '1', '6.25');
    expect(small).toMatchObject({ level: 'info' });
    expect(small?.text).toContain('貨量 6.25 CBM');
    expect(small?.text).toContain('散貨（併櫃）可能比較划算');
    expect(cbmReminder('fcl', 'fixed', '1', '50')?.text).not.toContain('散貨');
  });
  it('小三通：不提醒', () => {
    expect(cbmReminder('mini', 'per_kg', '0', '0')).toBeNull();
  });
});
