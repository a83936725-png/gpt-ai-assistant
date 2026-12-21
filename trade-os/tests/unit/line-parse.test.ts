import { describe, expect, it } from 'vitest';
import { parseLineMessage } from '@/lib/line-parse';

const opts = {
  today: '2026-12-19', // 週六
  customers: ['新光貿易（示範）', '（示範）大成五金', '金門好物', '王老闆'],
  products: ['五金零件', '布料', '茶葉禮盒'],
  transportModes: ['海運', '海快', '快遞'],
};

describe('從 LINE 貼上', () => {
  it('認出客戶、品名、進出口、運輸、尺寸×件數、重量、日期', () => {
    const r = parseLineMessage('新光貿易 布料 出口 海快\n60*40*50cm ×12箱 共350公斤\n明天提貨 12/25到', opts);
    expect(r.customer_name).toBe('新光貿易（示範）');
    expect(r.product_name).toBe('布料');
    expect(r.direction).toBe('export');
    expect(r.transport_mode).toBe('海快');
    expect(r.dims).toEqual([{ l: '60', w: '40', h: '50', qty: '12' }]);
    expect(r.bulk_weight_kg).toBe('350');
    expect(r.bulk_cbm).toBeUndefined();
    expect(r.pickup_date).toBe('2026-12-20');
    expect(r.eta_date).toBe('2026-12-25');
  });

  it('沒有尺寸時用材積、件數；噸換成公斤；件數寫在別處', () => {
    const r = parseLineMessage('金門好物 進口 海運 2.5方 1.2噸 30件 下週三提貨', opts);
    expect(r.customer_name).toBe('金門好物');
    expect(r.direction).toBe('import');
    expect(r.transport_mode).toBe('海運');
    expect(r.bulk_cbm).toBe('2.5');
    expect(r.bulk_weight_kg).toBe('1200');
    expect(r.bulk_pieces).toBe('30');
    expect(r.pickup_date).toBe('2026-12-23');
  });

  it('一種尺寸、件數另外寫；公尺換成公分；多種尺寸', () => {
    const a = parseLineMessage('尺寸 60x40x50 共 8 箱', opts);
    expect(a.dims).toEqual([{ l: '60', w: '40', h: '50', qty: '8' }]);
    const b = parseLineMessage('1.2×0.8×1m', opts);
    expect(b.dims).toEqual([{ l: '120', w: '80', h: '100', qty: '1' }]);
    const c = parseLineMessage('60*40*50*10 80*60*40*2 品名：螺絲', opts);
    expect(c.dims).toEqual([{ l: '60', w: '40', h: '50', qty: '10' }, { l: '80', w: '60', h: '40', qty: '2' }]);
    expect(c.product_name).toBe('螺絲');
  });

  it('全形數字、跨年日期、ETA 關鍵字', () => {
    const r = parseLineMessage('３００ｋｇ 1/5 ETA', { ...opts });
    expect(r.eta_date ?? r.pickup_date).toBe('2027-01-05');
    expect(r.bulk_weight_kg).toBe('300');
    const e = parseLineMessage('ETA 12/28，後天提', opts);
    expect(e.eta_date).toBe('2026-12-28');
    expect(e.pickup_date).toBe('2026-12-21');
  });

  it('認不出來就不填', () => {
    const r = parseLineMessage('你好，請問一下', opts);
    expect(r.found).toEqual([]);
    expect(parseLineMessage('大成五金 五金零件', opts).customer_name).toBe('（示範）大成五金');
    expect(r.customer_name).toBeUndefined();
  });

  it('每箱重量乘上件數；總重不乘', () => {
    const a = parseLineMessage('金門好物 布料 3箱 每箱15kg 海運', opts);
    expect(a.bulk_weight_kg).toBe('45');
    expect(a.bulk_pieces).toBe('3');
    expect(a.found).toContain('貨重 45 kg（每件 15 kg × 3）');
    expect(parseLineMessage('布料 15kg/箱 共4箱', opts).bulk_weight_kg).toBe('60');
    expect(parseLineMessage('60*40*50*2箱 單件重 12.5公斤', opts).bulk_weight_kg).toBe('25');
    expect(parseLineMessage('布料 3箱 總重45kg', opts).bulk_weight_kg).toBe('45');
    expect(parseLineMessage('布料 3箱 45kg', opts).bulk_weight_kg).toBe('45');
    const b = parseLineMessage('布料 每箱 20kg', opts);
    expect(b.bulk_weight_kg).toBe('20');
    expect(b.found.join()).toContain('沒寫件數');
  });
});
