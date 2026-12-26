/* 外場服務流程（SOP-06）：知識中心問得到、新店一開始就有、客訴和建議連得到。全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
['data.js', 'engine.js', 'schedule.js', 'live.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx));
const { OS } = ctx;
const ask = (q) => OS.answer(q, OS.SEED.docs);

describe('SOP-06 外場服務流程', () => {
  const d = OS.SEED.docs.find((x) => x.id === 'SOP-06');

  test('內用從迎賓到送客，再加外帶自取和外送，共 10 步', () => {
    expect(d).toBeTruthy();
    expect(d.title).toBe('外場服務流程');
    expect(d.steps).toHaveLength(10);
    expect(d.steps.map((s) => s.split('：')[0])).toEqual(['迎賓', '帶位', '點餐', '下單', '上菜', '巡桌', '結帳', '送客', '外帶、自取', '外送']);
    expect(new Set(OS.SEED.docs.map((x) => x.id)).size).toBe(OS.SEED.docs.length);
  });

  test('時間標準和其他 SOP 一致：上菜 3 分鐘內（SOP-05）、反映問題照 SOP-04', () => {
    expect(OS.SEED.docs.find((x) => x.id === 'SOP-05').steps.join('')).toMatch(/3 分鐘內送到桌/);
    expect(d.steps[4]).toMatch(/3 分鐘內送到桌/);
    expect(d.steps[5]).toMatch(/SOP-04/);
  });

  test('知識中心：服務的問題找得到這份，而且挑出相關的那一步', () => {
    const a = ask('帶位要注意什麼？');
    expect(a.doc.id).toBe('SOP-06');
    expect(a.steps.map((x) => x.i)).toEqual([0, 1]);
    expect(ask('客人進門要怎麼招呼').doc.id).toBe('SOP-06');
    const b = ask('結帳要問載具嗎');
    expect(b.doc.id).toBe('SOP-06');
    expect(b.steps.map((x) => x.i)).toEqual([6]);
    expect(ask('外帶要怎麼打包').doc.id).toBe('SOP-06');
  });

  test('原本的問題還是找到原本的 SOP', () => {
    expect(ask('客人說湯太鹹怎麼辦？').doc.id).toBe('SOP-04');
    expect(ask('外送平台備餐時間').doc.id).toBe('SOP-02');
    expect(ask('冷藏溫度要幾度').doc.id).not.toBe('SOP-06');
    expect(ask('停電怎麼辦').doc).toBeNull();
  });

  test('新人第一週照這份學點餐與帶位', () => {
    const hr = OS.SEED.docs.find((x) => x.id === 'HR-02');
    expect(hr.steps.join('')).toMatch(/SOP-06/);
  });

  test('新開的店一開始就有這份 SOP', () => {
    const st = OS.live.create({ store: '測試店', ownerName: '店主', ownerPin: 'x' });
    expect(st.docs.some((x) => x.id === 'SOP-06')).toBe(true);
    // 知識中心用店裡的 SOP 回答
    expect(OS.answer('結帳要問載具嗎', st.docs).doc.id).toBe('SOP-06');
  });
});

test('知識中心的常用問題有一個是服務流程，而且每一個都找得到 SOP', () => {
  expect(OS.SEED.quickAsks).toContain('帶位要注意什麼？');
  expect(OS.answer('帶位要注意什麼？', OS.SEED.docs).doc.id).toBe('SOP-06');
  OS.SEED.quickAsks.forEach((q) => expect(OS.answer(q, OS.SEED.docs).doc).toBeTruthy());
});
