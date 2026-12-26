/* 動畫範本（Manim）：資料從引擎來、對帳通過、範本裡沒有店家文字、沒核准或核准後被改過就不能產生正式影片 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { spawnSync } from 'child_process';

const ROOT = process.cwd();
const ANIM = path.join(ROOT, 'restaurant-os', 'anim');
const req = createRequire(path.join(ANIM, 'x.js'));
const X = req('./export.cjs');
const { sheet } = req('./approve.cjs');
const OS = X.loadEngine();
const L = OS.live;

function build(date, min) {
  const ts = L.demo.at(date, min);
  const st = L.demo.seed(ts);
  const D = L.derive(st, 'u1', ts);
  const data = { money: { prefix: 'NT$', group: ',' }, scenes: [X.waterfall(OS, st, D), X.complaints(OS, st, D), X.whyScene(OS, st, D, 'prime'), X.whyScene(OS, st, D, 'plProj')] };
  data.checks = X.checks(OS, data);
  return { st, D, data };
}

describe('匯出：文字和數字都從系統引擎來，對帳全部通過', () => {
  [['2026-12-05', 12 * 60 + 15], ['2026-12-05', 22 * 60], ['2026-11-30', 18 * 60 + 30]].forEach(([date, min]) => {
    test(`${date} ${OS.hm(min)}`, () => {
      const { D, data } = build(date, min);
      expect(data.checks.length).toBeGreaterThanOrEqual(8);
      data.checks.forEach((c) => expect([c.name, c.ok]).toEqual([c.name, true]));
      const wf = data.scenes[0];
      // 瀑布：整數、加減剛好、淨利跟財務頁一樣
      wf.rows.forEach((r) => { expect(Number.isInteger(r.value)).toBe(true); expect(r.text).toBe(OS.money(r.value)); });
      expect(wf.rows.map((r) => r.label)).toEqual(['營收', '食材', '人力', '外送抽成', '其他支出', '扣掉變動成本後', '固定成本', '淨利']);
      expect(wf.rows[0].value).toBe(Math.round(D.month.rev));
      expect(wf.rows[7].text).toBe(OS.money(D.fin.net));
      // 流程：件數加得起來
      const fl = data.scenes[1];
      expect(fl.steps).toHaveLength(6);
      expect(fl._sum.open + fl._sum.done).toBe(fl._sum.total);
      expect(fl.steps[0].value).toBe(`${fl._sum.total} 件`);
      // 知識：直接用系統「怎麼算」的說明
      const w = data.scenes[2];
      const why = L.why(L.demo.seed(L.demo.at(date, min)), D, 'prime', '');
      expect(w.value).toBe(why.value);
      expect(w.calc).toEqual(why.calc.slice(0, 4));
    });
  });

  test('算式太長、放不下的說明：不做（不偷偷刪掉結果那一行）', () => {
    const { st, D } = build('2026-12-05', 22 * 60);
    expect(() => X.whyScene(OS, st, D, 'pl')).toThrow(/算式太長.*瀑布圖/);
    expect(() => X.whyScene(OS, st, D, 'nope')).toThrow(/沒有/);
  });

  test('核准單列出每一段文字和每一個數字', () => {
    const { data } = build('2026-12-05', 22 * 60);
    const s = sheet({ ...data, source: { store: '店', from: '範例', date: '2026-12-05', time: '22:00', as: '老闆', engine: 'test' } });
    data.scenes.forEach((x) => {
      expect(s).toContain(x.title);
      (x.rows || []).forEach((r) => { expect(s).toContain(r.label); expect(s).toContain(r.text); });
      (x.steps || []).forEach((r) => { expect(s).toContain(r.value); expect(s).toContain(r.note); });
      (x.calc || []).forEach((r) => expect(s).toContain(r));
    });
  });
});

describe('範本：固定版面，不寫店家的文字和數字', () => {
  test('templates.py 去掉註解和說明文字後，沒有任何中文', () => {
    const src = fs.readFileSync(path.join(ANIM, 'templates.py'), 'utf8')
      .replace(/"""[\s\S]*?"""/g, '')
      .replace(/#[^\n]*/g, '');
    expect(src).not.toMatch(/[㐀-鿿＀-￯]/);
  });
});

const py = spawnSync('python3', ['--version']).status === 0;
(py ? describe : describe.skip)('產生影片的關卡（不用裝 Manim：關卡在載入 Manim 之前）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'anim-'));
  const file = path.join(tmp, '2026-12-05.json');
  const run = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8' });
  const render = () => run('python3', [path.join(ANIM, 'render.py'), file]);

  test('匯出到指定檔案', () => {
    const r = run('node', [path.join(ANIM, 'export.cjs'), '--date', '2026-12-05', '--time', '22:00', '--out', file]);
    expect(r.status).toBe(0);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).format).toBe('restaurant-os/anim@1');
  });

  test('還沒核准：拒絕產生正式影片', () => {
    const r = render();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('還沒核准');
  });

  test('核准之後改了一個字：核准不算數，拒絕', () => {
    expect(run('node', [path.join(ANIM, 'approve.cjs'), file, '--by', '測試']).status).toBe(0);
    const ap = JSON.parse(fs.readFileSync(file.replace(/\.json$/, '.approval.json'), 'utf8'));
    expect(ap).toMatchObject({ by: '測試', file: '2026-12-05.json' });
    expect(ap.sha256).toMatch(/^[0-9a-f]{64}$/);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('每一塊錢去了哪裡', '每一塊錢去哪裡'));
    const r = render();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('核准之後被改過');
  });

  test('數字被改到加不起來：草稿也不產生', () => {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    d.scenes[0].rows[1].value += 1000;
    fs.writeFileSync(file, JSON.stringify(d));
    const r = run('python3', [path.join(ANIM, 'render.py'), file, '--draft']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('數字對不上');
  });

  test('核准單：對帳沒過不能核准', () => {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    d.checks[0].ok = false;
    fs.writeFileSync(file, JSON.stringify(d));
    const r = run('node', [path.join(ANIM, 'approve.cjs'), file, '--by', '測試']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('不能核准');
  });
});
