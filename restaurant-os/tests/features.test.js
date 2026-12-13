/* 全部功能總表（js/features.js 的 OS.FEAT）跟程式一致：每一項「去操作」要去的頁面那個角色真的有、那一段和那個按鈕真的在畫面上；
   總部的頁面那個總部角色真的看得到；教學頁和操作手冊都列出全部。改了畫面而總表沒跟著改，這裡就會失敗。全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const root = path.join(process.cwd(), 'restaurant-os');
const dir = path.join(root, 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
ctx.location = { href: 'https://example.com/restaurant-os/index.html', origin: 'https://example.com', pathname: '/restaurant-os/index.html', search: '', hash: '' };
['data.js', 'features.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js', 'live-chain.js', 'live-chain-ops.js', 'live-views.js', 'live-views-sched.js', 'live-views-biz.js', 'live-plus-views.js', 'live-cal-views.js', 'live-law-views.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const V = OS.lv;
const F = OS.FEAT;
const TS = L.demo.at('2026-12-08', 12 * 60 + 15);
const st = L.demo.seed(TS);
const STORE = ['o', 'm', 'f', 'k'];
const HQ = { h: 'admin', s: 'sup', c: 'ck' };
const all = F.flat();
const D = {};
const page = {};
STORE.forEach((c) => {
  D[c] = L.derive(st, F.DEMO[c], TS);
  page[c] = {};
});
const html = (c, v) => { if (!(v in page[c])) page[c][v] = V[v](st, D[c]); return page[c][v]; };

describe('全部功能總表', () => {
  test('由大到小：每個大功能都有頁面裡的功能，標題不重複，角色都是認得的', () => {
    expect(F.MODS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(F.MODS.map((M) => M.k)).size).toBe(F.MODS.length);
    F.MODS.forEach((M) => {
      expect(M.t).toBeTruthy();
      expect(M.d.length).toBeGreaterThan(10);
      expect(M.items.length).toBeGreaterThan(0);
      expect(new Set(M.items.map((x) => x[0])).size).toBe(M.items.length);
    });
    all.forEach((x) => {
      expect(x.r).toMatch(/^[omfkhsc]+$/);
      if (x.lvl === 2) { expect(x.d.length).toBeGreaterThan(5); expect(x.go).toBeTruthy(); }
      if (x.go) expect(F.parse(x.go)).not.toBeNull();
      [x.t, x.d].forEach((t) => expect(t).not.toMatch(/[他她]/)); // 中性代名詞
    });
    expect(all.filter((x) => x.lvl === 3).length).toBeGreaterThan(40);
  });

  test('每一個「去操作」：那個角色的選單有這一頁、那一段和那個按鈕真的在畫面上', () => {
    const miss = [];
    all.filter((x) => x.go).forEach((x) => {
      const p = F.parse(x.go);
      [...x.r].forEach((c) => {
        if (HQ[c]) {
          if (!OS.live.chain.HPAGES[HQ[c]].includes(p.v)) miss.push(`${x.t}：總部 ${c} 沒有 ${p.v}`);
          return;
        }
        if (!V.navFor(st, D[c]).includes(p.v)) { miss.push(`${x.t}：${c} 的選單沒有 ${p.v}`); return; }
        const h = html(c, p.v);
        let from = 0;
        if (p.id) {
          from = h.indexOf(`id="${p.id}"`);
          if (from < 0) { miss.push(`${x.t}：${c} 的 ${p.v} 沒有 #${p.id}`); return; }
        }
        if (p.a && h.indexOf(`data-act="${p.a}"`, from) < 0 && !(p.a === 'manualLink' && h.includes('id="manualLink"'))) miss.push(`${x.t}：${c} 的 ${p.v}${p.id ? `#${p.id}` : ''} 沒有 ${p.a} 按鈕`);
      });
    });
    expect(miss).toEqual([]);
  });

  test('只給能用的角色看：員工看不到老闆、店長才有的功能', () => {
    const f = F.forRole('staff', 'floor');
    f.forEach((M) => M.items.forEach((x) => expect(x[2]).toMatch(/f/)));
    expect(f.some((M) => M.k === 'money')).toBe(false);
    expect(F.forRole('owner').find((M) => M.k === 'money').items.some((x) => x[0] === '固定成本')).toBe(true);
    expect(F.forRole('manager').find((M) => M.k === 'money').items.some((x) => x[0] === '固定成本')).toBe(false);
    expect(F.forRole('manager').some((M) => M.k === 'hq')).toBe(false);
  });

  test('操作手冊的連結：用試用模式、選對角色、#頁面/那一段/按鈕', () => {
    expect(F.link('team#ins', 'om')).toBe('index.html?demo=1&as=u1#team/ins');
    expect(F.link('stock@countOpen', 'm')).toBe('index.html?demo=1&as=u2#stock//countOpen');
    expect(F.link('schedule#survey@svFillOpen', 'fk')).toBe('index.html?demo=1&as=u4#schedule/survey/svFillOpen');
    expect(F.link('hqBills', 'h')).toBe('index.html?demo=1&chain=1#hqBills');
    expect(F.link('guide', 'k')).toBe('index.html?demo=1&as=u3#guide');
  });

  test('教學頁：每個角色看到自己的總表，每一項都有「去操作」', () => {
    STORE.forEach((c) => {
      const h = html(c, 'guide');
      expect(h).toContain('id="feat"');
      const mine = F.forRole(D[c].me.role, D[c].me.area);
      const n = mine.reduce((k, M) => k + M.items.length + M.items.reduce((j, x) => j + x[4].filter((s) => s[2]).length, 0), 0);
      expect((h.match(/data-act="goTo"[^>]*data-feat/g) || []).length).toBe(n);
      mine.forEach((M) => expect(h).toContain(M.t));
    });
  });
});

describe('操作手冊的全部功能總表', () => {
  const man = fs.readFileSync(path.join(root, 'manual.html'), 'utf8');
  const script = man.match(/<script>([\s\S]*?)<\/script>/)[1];
  const out = {};
  const mctx = vm.createContext({
    document: { getElementById: (id) => { out[id] = out[id] || { innerHTML: '', addEventListener() {} }; return out[id]; }, querySelectorAll: () => [], querySelector: () => ({ addEventListener() {} }) },
    localStorage: { getItem: () => null, setItem() {} },
  });
  mctx.window = mctx;
  vm.runInContext(fs.readFileSync(path.join(dir, 'features.js'), 'utf8'), mctx);
  vm.runInContext(script, mctx);
  test('手冊載入同一份總表，每個大功能、每一項、每個連結都在', () => {
    expect(man).toContain('<script src="js/features.js"></script>');
    const h = out['feat-list'].innerHTML;
    F.MODS.forEach((M) => { expect(h).toContain(M.t); M.items.forEach((x) => expect(h).toContain(x[0])); });
    all.filter((x) => x.go).forEach((x) => expect(h).toContain(`href="${F.link(x.go, x.r).replace(/&/g, '&amp;')}"`));
  });
});
