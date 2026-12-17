/* 活動企劃營運系統：圖解（diagrams.js）。流程圖、泳道、架構、資料表關係圖、金流、每張表的上下游，以及截圖有沒有缺。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const root = path.join(process.cwd(), 'event-os');
const ctx = vm.createContext({ console, TextEncoder });
['core.js', 'seed.js', 'tables.js', 'diagrams.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f }));
const { EOS } = ctx;
const D = EOS.D;
const NOW = Date.parse('2026-12-16T10:00:00+08:00');
const db = JSON.parse(JSON.stringify({
  ...EOS.demoData(NOW), supplies: EOS.seedSupplies(), templates: EOS.seedTemplates(), settings: EOS.defaultSettings('測試活動企劃'),
}));

// 標籤要成對（SVG 和 HTML 都檢查），數字不能算壞
function wellFormed(html) {
  const VOID = new Set(['img', 'br', 'input', 'meta', 'link', 'hr']);
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g;
  let m = re.exec(html);
  while (m) {
    const [, close, tag, self] = m;
    if (close) {
      expect(stack.pop()).toBe(tag);
    } else if (!self && !VOID.has(tag)) stack.push(tag);
    m = re.exec(html);
  }
  expect(stack).toEqual([]);
  expect(html).not.toMatch(/NaN|undefined|Infinity|\[object/);
}

describe('營運流程圖', () => {
  const html = D.flow();
  test('有寬版和手機版兩張，8 個階段都在，標籤成對', () => {
    wellFormed(html);
    expect(html.match(/<svg class="dg /g)).toHaveLength(2);
    expect(html).toContain('dg-wide');
    expect(html).toContain('dg-tall');
    EOS.PHASES.forEach((p) => expect(html.split(`>${p.name}<`).length - 1).toBe(2));
    ['客戶確認', '調整提案', '收訂金 30–50%', '收第二期款', '收尾款', '四件事同時進行', '月報：這個月賺多少'].forEach((s) => expect(html).toContain(s));
  });
  test('箭頭不用 marker：藏起來的手機版不會讓寬版的箭頭消失', () => {
    expect(html).not.toContain('<marker');
    expect(html).not.toContain('url(#');
  });
});

describe('每個階段誰做什麼（泳道）', () => {
  test('8 個階段，寫進的表都真的存在', () => {
    expect(D.LANES.map((l) => l.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const keys = new Set(EOS.TABLES.map((t) => t.key));
    D.LANES.forEach((l) => l.tables.forEach((k) => expect(keys.has(k)).toBe(true)));
  });
  test('有截圖和連結時都帶上；表名會跳到那張表', () => {
    const html = D.lanes({ img: 'img/', href: (k) => `#t-${k}` });
    wellFormed(html);
    expect(html.match(/class="dl-r"/g)).toHaveLength(8);
    expect(html).toContain('src="img/s-ev-money.webp"');
    expect(html).toContain('href="#t-event_payments"');
    const blank = D.lanes({ href: (k) => `guide/#t-${k}`, blank: true });
    expect(blank).toContain('href="guide/#t-clients" target="_blank" rel="noopener"');
    expect(blank).not.toContain('<img');
  });
});

describe('系統架構', () => {
  test('資料庫狀態：已接上、尚未接上、不顯示', () => {
    expect(D.arch({ db: 'ok' })).toContain('已接上');
    expect(D.arch({ db: 'none' })).toContain('尚未接上');
    const plain = D.arch({});
    wellFormed(plain);
    expect(plain).not.toMatch(/已接上|尚未接上/);
    ['Upstash Redis', 'Vercel Blob', '單機模式', '資料匯出 ZIP', '權限把關'].forEach((s) => expect(plain).toContain(s));
  });
});

describe('資料表關係圖', () => {
  test('每一條「→ 表.欄位」都畫得出來，兩頭都是真的表', () => {
    const notes = EOS.TABLES.flatMap((t) => t.cols.filter((c) => /^→/.test(c.note || '')));
    const links = D.links();
    expect(links).toHaveLength(notes.length);
    const keys = new Set(EOS.TABLES.map((t) => t.key));
    links.forEach((l) => { expect(keys.has(l.from)).toBe(true); expect(keys.has(l.to)).toBe(true); });
  });
  test('22 張表都在圖上，點了會跳到那張表', () => {
    const html = D.er({ href: (k) => `#t-${k}` });
    wellFormed(html);
    EOS.TABLES.forEach((t) => {
      expect(html).toContain(`href="#t-${t.key}"`);
      expect(html).toContain(`>${t.name}<`);
    });
    expect(html.match(/<a /g)).toHaveLength(EOS.TABLES.length);
  });
});

describe('一場活動的錢怎麼算', () => {
  test('數字跟系統算的一樣：營收－成本＝毛利、已收＋未收＝營收', () => {
    const ev = db.events.find((e) => e.id === 'e15');
    const m = EOS.money(ev, db);
    const mr = EOS.monthReport(db, '2026-12');
    const html = D.money({ m, month: mr, title: ev.title });
    wellFormed(html);
    const n = (v) => Math.round(v).toLocaleString('en-US');
    expect(m.revenue - m.cost).toBe(m.profit);
    expect(m.paid + m.unpaid).toBe(m.revenue);
    [m.gross, m.revenue, m.cost, m.profit, m.paid, m.unpaid, m.supply, mr.profit, mr.fixed].forEach((v) => expect(html).toContain(`<b>${n(v)}</b>`));
    expect(html).toContain(`−${n(Math.abs(mr.net))}`);
  });
  test('沒有金額（看不到金額的人）也畫得出公式', () => {
    const html = D.money({});
    wellFormed(html);
    expect(html).not.toMatch(/<b>\d/);
    expect(html).toContain('營收');
  });
});

describe('每張表：在系統哪裡、哪個階段、上下游', () => {
  test('每張表都有「在系統哪裡」和至少一個階段', () => {
    EOS.TABLES.forEach((t) => {
      expect(D.WHERE[t.key]).toBeTruthy();
      expect(D.phasesOf(t.key).length).toBeGreaterThan(0);
      wellFormed(D.tableLinks(t.key, { href: (k) => `#t-${k}` }));
      wellFormed(D.tablePhases(t.key));
    });
  });
  test('活動：上游是客戶、員工、範本，下游是 10 張明細表', () => {
    const html = D.tableLinks('events', { href: (k) => `#t-${k}` });
    const [up, down] = html.split('class="tl-me"');
    ['clients', 'staff', 'templates'].forEach((k) => expect(up).toContain(`#t-${k}"`));
    expect(down.match(/class="dg-t"/g)).toHaveLength(10);
  });
  test('廠商的備援廠商指向自己，寫在中間', () => {
    expect(D.tableLinks('vendors')).toContain('也記著同一張表的備援廠商');
  });
});

describe('系統畫面截圖', () => {
  const img = path.join(root, 'guide', 'img');
  test('畫面清單的編號不重複，用到的表都存在', () => {
    const ids = D.SCREENS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const keys = new Set(EOS.TABLES.map((t) => t.key));
    D.SCREENS.forEach((s) => (s.tables || []).forEach((k) => expect(keys.has(k)).toBe(true)));
    wellFormed(D.gallery({ img: 'img/' }));
  });
  test('每個畫面、每張表都有截圖檔（WebP）', () => {
    const files = [...D.SCREENS.map((s) => `s-${s.id}.webp`), ...EOS.TABLES.map((t) => `t-${t.key}.webp`)];
    files.forEach((f) => {
      const p = path.join(img, f);
      expect(fs.existsSync(p)).toBe(true);
      const b = fs.readFileSync(p);
      expect(b.toString('ascii', 0, 4)).toBe('RIFF');
      expect(b.toString('ascii', 8, 12)).toBe('WEBP');
    });
    // 沒有用不到的舊截圖
    const extra = fs.readdirSync(img).filter((f) => !files.includes(f));
    expect(extra).toEqual([]);
  });
  test('泳道用到的畫面都在清單裡', () => {
    const ids = new Set(D.SCREENS.map((s) => s.id));
    D.LANES.forEach((l) => expect(ids.has(l.shot)).toBe(true));
  });
});
