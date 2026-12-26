/* 加盟連鎖（試用）：總部＋3 家範例店。總部的數字都要對得上各店自己的數字；分享設定真的把數字拿掉；
   總部標準、總部公告、開加盟店都照規則改到各店。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js', 'live-chain.js', 'live-chain-ops.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const L = ctx.OS.live;
const C = L.chain;
const OS = ctx.OS;
const DAY = '2026-12-05';
const TS = L.demo.at(DAY, 12 * 60 + 15);
const copy = (x) => JSON.parse(JSON.stringify(x));
const fresh = () => copy(C.seed(TS));
const ownerD = (st) => L.derive(st, st.staff.find((s) => s.role === 'owner').id, TS);
const bad = /NaN|undefined|null|Infinity/;

describe('加盟連鎖：範例資料', () => {
  const base = C.seed(TS);
  const { meta, states } = base;

  test('總部＋3 家：信義店直營、板橋店和台中公益店加盟；每家都是完整的 4 週營運紀錄', () => {
    expect(meta.stores.map((s) => [s.short, s.type])).toEqual([['信義店', 'direct'], ['板橋店', 'fr'], ['台中公益店', 'fr']]);
    meta.stores.forEach((s) => {
      const st = states[s.id];
      expect(L.validate(st)).toBe(true);
      expect(Object.keys(st.sales).length).toBeGreaterThanOrEqual(28);
      expect(st.store.name).toBe(`日日麵飯館 ${s.short}`);
    });
    expect(states.s1.fin.roy).toBeUndefined();
    expect(states.s2.fin.roy).toEqual({ pct: 0.05, mkt: 0.02 });
    expect(states.s3.staff.find((x) => x.role === 'owner')).toMatchObject({ name: '張美玲', title: '加盟主' });
    expect(new Set(meta.stores.map((s) => states[s.id].staff.find((x) => x.id === 'u2').name)).size).toBe(3); // 各店店長不同人
  });

  test('直營的信義店就是原本的單店範例：營運資料一模一樣，只多了總部的紀錄（巡店、SOP 更新、中央廚房出貨）；同一個時間產生兩次也一樣', () => {
    const one = L.demo.seed(TS);
    const same = ['store', 'staff', 'shifts', 'att', 'sales', 'tasks', 'done', 'ing', 'counts', 'notes', 'cmp', 'fin', 'leaves', 'swaps'];
    same.forEach((k) => expect([k, JSON.stringify(states.s1[k])]).toEqual([k, JSON.stringify(one[k])]));
    const diff = Object.keys({ ...one, ...states.s1 }).filter((k) => JSON.stringify(one[k]) !== JSON.stringify(states.s1[k]));
    // 菜單照總部的 8 道菜，所以每道菜的銷售（items）和匯入的那份報表也只有這 8 道
    expect(diff.sort()).toEqual(['docs', 'hq', 'imports', 'items', 'log', 'menu', 'msgs', 'pos', 'rev', 'seq']);
    // 叫貨單一樣，只是中央廚房的多了「出貨」紀錄
    expect(states.s1.pos.map(({ ship, ...p }) => p)).toEqual(one.pos);
    expect(JSON.stringify(C.seed(TS))).toBe(JSON.stringify(base));
  });

  test('3 家各有自己的狀況：板橋店食材成本高、還虧損；台中公益店生意最好但客訴多又逾期', () => {
    const raw = meta.stores.map((s) => C.kpi(meta, s, states[s.id], TS));
    const [xy, bq, tc] = raw;
    expect(bq.food).toBeGreaterThan(0.35);
    expect(bq.net).toBeLessThan(0);
    expect(tc.rev).toBeGreaterThan(xy.rev);
    expect(tc.cmpN).toBeGreaterThan(xy.cmpN);
    expect(tc.cmpOver).toBeGreaterThanOrEqual(2);
    expect(xy.net).toBeGreaterThan(0);
  });

  test.each(['2026-12-14', '2027-01-20', '2027-03-28'])('換一天（%s）故事還是一樣', (day) => {
    const ts = L.demo.at(day, 18 * 60 + 30);
    const x = C.seed(ts);
    const d = C.dashboard(x.meta, x.states, ts);
    const t = d.flags.map((f) => f.title).join('\n');
    expect(t).toMatch(/板橋店 食材成本率/);
    expect(t).toMatch(/台中公益店 \d+ 件客訴超過期限/);
  });
});

describe('加盟連鎖：總部總覽的數字', () => {
  const { meta, states } = fresh();
  const dash = C.dashboard(meta, states, TS);

  test('品牌營收＝各店營收加總；權利金＝各加盟店財務頁的「抽成＋權利金」裡那一筆', () => {
    const revs = meta.stores.map((s) => ownerD(states[s.id]).month.rev);
    expect(dash.tot.rev).toBe(revs.reduce((a, b) => a + b, 0));
    dash.rows.forEach((k) => {
      const F = ownerD(states[k.id]).fin;
      if (k.type === 'direct') { expect(k.royAll).toBe(0); expect(F.royalty).toBe(0); return; }
      expect(k.royAll).toBe(F.royalty);
      expect(k.royAll).toBe(Math.round(k.rev * 0.07));
      expect(k.roy + k.mktFund).toBe(k.royAll);
      expect(F.fee).toBe(F.delivFee + F.royalty);
    });
    expect(dash.tot.royAll).toBe(dash.rows.reduce((n, k) => n + k.royAll, 0));
  });

  test('分享設定：加盟店預設不給淨利（資料裡就沒有）；直營店全部看得到', () => {
    const [xy, bq, tc] = dash.rows;
    expect(xy.net).not.toBeNull();
    expect(xy.hid).toEqual([]);
    [bq, tc].forEach((k) => { expect(k.net).toBeNull(); expect(k.netR).toBeNull(); expect(k.hid).toEqual(['net']); expect(k.food).not.toBeNull(); });
    expect(dash.flags.some((f) => f.k === 'net')).toBe(false);
  });

  test('平均食材成本率用金額加總再除（不是比率平均）', () => {
    const rows = dash.rows.filter((k) => k.food != null);
    const want = rows.reduce((n, k) => n + k.foodAmt, 0) / rows.reduce((n, k) => n + k.rev, 0);
    expect(dash.tot.food).toBeCloseTo(want, 10);
  });

  test('每一格的說明都算得出來（沒有 NaN／undefined）；沒分享的說明講清楚', () => {
    const keys = ['rev', 'food', 'labor', 'prime', 'cmp', 'net', 'roy'];
    dash.rows.forEach((k) => keys.forEach((key) => {
      const n = C.why(meta, dash, key, k.id);
      expect(n).toBeTruthy();
      expect(n.calc.length).toBeGreaterThan(0);
      expect(`${n.title}${n.value}${n.calc.join('')}${n.why.join('')}`).not.toMatch(bad);
    }));
    ['totRev', 'totRoy', 'totFood', 'totCmp'].forEach((key) => {
      const n = C.why(meta, dash, key);
      expect(`${n.title}${n.value}${n.calc.join('')}`).not.toMatch(bad);
    });
    expect(C.why(meta, dash, 'net', 's2').value).toBe('未分享');
    expect(C.why(meta, dash, 'net', 's2').calc[0]).toMatch(/黃志明（加盟主）沒有分享/);
  });

  test('本月日結少於 3 天：成本率先不提醒（客訴照常）', () => {
    const k = { ...dash.rows[1], days: 2 };
    expect(C.over(meta, k, 'food')).toBe(false);
    expect(C.over(meta, { ...dash.rows[1] }, 'food')).toBe(true);
    expect(C.over(meta, { ...dash.rows[2], days: 1, cmpRate: 9 }, 'cmp')).toBe(true);
  });
});

describe('加盟連鎖：總部的動作', () => {
  test('總部標準：打開「淨利」分享，總部才發現板橋店虧損；權利金改了只影響加盟店', () => {
    const { meta, states } = fresh();
    const p = { ...copy(meta.policy), roy: 6, share: { cost: true, cmp: true, net: true } };
    const r = C.act(meta, states, 'hqPolicy', p, TS);
    expect(r.changed).toEqual(['s2', 's3']);
    expect(states.s2.fin.roy.pct).toBeCloseTo(0.06, 10);
    expect(states.s1.fin.roy).toBeUndefined();
    const dash = C.dashboard(meta, states, TS);
    expect(dash.rows[1].net).toBeLessThan(0);
    expect(dash.flags.map((f) => f.title).join('\n')).toMatch(/板橋店 淨利率 -/);
    expect(dash.rows[1].royAll).toBe(Math.round(dash.rows[1].rev * 0.08));
    expect(meta.log[0].text).toBe('修改總部標準');
  });

  test('總部標準超出範圍會擋下來，資料不變', () => {
    const { meta, states } = fresh();
    const before = JSON.stringify(meta);
    expect(() => C.act(meta, states, 'hqPolicy', { ...copy(meta.policy), roy: 99 }, TS)).toThrow(/權利金/);
    expect(() => C.act(meta, states, 'hqPolicy', { ...copy(meta.policy), th: { ...meta.policy.th, food: '' } }, TS)).toThrow(/食材成本率/);
    expect(JSON.stringify(meta)).toBe(before);
  });

  test('總部公告：每家店的公告欄和全員通知都有，發布者是總部', () => {
    const { meta, states } = fresh();
    const r = C.act(meta, states, 'hqNote', { title: '冬季新品 12/15 上市', body: '請各店 12/14 前完成試做' }, TS);
    expect(r.msg).toMatch(/3 家門市/);
    meta.stores.forEach((s) => {
      const st = states[s.id];
      expect(st.notes[0]).toMatchObject({ title: '冬季新品 12/15 上市', by: 'hq' });
      expect(L.msgFor(st, 'u4')[0].text).toBe('【總部公告】冬季新品 12/15 上市');
    });
    expect(() => C.act(meta, states, 'hqNote', { title: '  ' }, TS)).toThrow(/標題/);
  });

  test('開加盟店：新店套用總部標準（任務、SOP、食材、權利金），總部提醒先做開店 3 步', () => {
    const { meta, states } = fresh();
    const r = C.act(meta, states, 'hqOpenStore', { short: '新竹店', owner: '陳先生', type: 'fr' }, TS);
    expect(r.id).toBe('s4');
    const st = states.s4;
    expect(L.validate(st)).toBe(true);
    expect(st.store.name).toBe('日日麵飯館 新竹店');
    expect(st.staff).toHaveLength(1);
    expect(st.staff[0]).toMatchObject({ name: '陳先生', title: '加盟主', role: 'owner' });
    expect(st.tasks).toHaveLength(OS.SEED.tasks.length);
    expect(st.docs).toHaveLength(OS.SEED.docs.length);
    expect(st.ing.map((i) => i.id)).toEqual(OS.SEED.ing.map((i) => i.id));
    expect(st.ing.every((i) => i.stock === i.par)).toBe(true);
    expect(st.fin.roy).toEqual({ pct: 0.05, mkt: 0.02 });
    expect(st.notes[0]).toMatchObject({ by: 'hq', title: '歡迎加入日日麵飯館' });
    const dash = C.dashboard(meta, states, TS);
    const k = dash.rows.find((x) => x.id === 's4');
    expect(k).toMatchObject({ rev: 0, days: 0, royAll: 0, crew: 0 });
    expect(dash.flags.find((f) => f.id === 's4')).toMatchObject({ k: 'new', lvl: 'info' });
    expect(JSON.stringify(dash)).not.toMatch(/NaN|Infinity/);
    ['rev', 'food', 'cmp', 'net', 'roy'].forEach((key) => expect(JSON.stringify(C.why(meta, dash, key, 's4'))).not.toMatch(/NaN|undefined/));
    // 新店本身也能正常運作
    const D = ownerD(st);
    expect(D.fin.royalty).toBe(0);
    L.act(st, 'dayClose', { date: DAY, rev: 30000, orders: 150 }, 'u1', TS);
    expect(ownerD(st).fin.royalty).toBe(2100);
  });

  test('加盟資訊揭露：簽約要在書面揭露 10 天以後；記在門市資料和紀錄（公平會規範說明第 3、4 點）', () => {
    const { meta, states } = fresh();
    expect(() => C.act(meta, states, 'hqOpenStore', { short: '新竹店', owner: '陳先生', type: 'fr', disc: '2026-11-25', sign: '2026-12-01' }, TS)).toThrow(/10 天以後/);
    C.act(meta, states, 'hqOpenStore', { short: '新竹店', owner: '陳先生', type: 'fr', disc: '2026-11-10', sign: '2026-11-25', rev5: true }, TS);
    expect(meta.stores.find((x) => x.short === '新竹店')).toMatchObject({ disc: '2026-11-10', sign: '2026-11-25', rev5: 1 });
    C.act(meta, states, 'hqOpenStore', { short: '竹北店', owner: '林小姐', type: 'fr' }, TS);
    expect(JSON.stringify(meta.log.slice(0, 2))).toMatch('締約 10 天前要書面提供');
  });

  test('開店的檢查：名稱必填、不能重複、直營店不收權利金、最多 12 家', () => {
    const { meta, states } = fresh();
    expect(() => C.act(meta, states, 'hqOpenStore', { short: '', owner: 'A' }, TS)).toThrow(/門市名稱/);
    expect(() => C.act(meta, states, 'hqOpenStore', { short: '板橋店', owner: 'A' }, TS)).toThrow(/已經有/);
    expect(() => C.act(meta, states, 'hqOpenStore', { short: '新竹店', owner: '' }, TS)).toThrow(/加盟主/);
    C.act(meta, states, 'hqOpenStore', { short: '<b>桃園店</b>', owner: '王經理', type: 'direct' }, TS);
    const s = meta.stores[3];
    expect(s.short).toBe('b桃園店/b');
    expect(states[s.id].fin.roy).toBeUndefined();
    for (let i = 0; i < 8; i += 1) C.act(meta, states, 'hqOpenStore', { short: `分店${i}`, owner: 'X' }, TS);
    expect(meta.stores).toHaveLength(12);
    expect(() => C.act(meta, states, 'hqOpenStore', { short: '第13家', owner: 'X' }, TS)).toThrow(/12 家/);
    expect(() => C.act(meta, states, 'nope', {}, TS)).toThrow(/沒有這個動作/);
  });
});

describe('加盟連鎖：經營方式的因素和準備度', () => {
  test('因素彙整：每一項都有單店和加盟連鎖兩邊', () => {
    expect(C.FACTORS.length).toBeGreaterThanOrEqual(10);
    C.FACTORS.forEach((f) => { expect(f.k).toBeTruthy(); expect(f.single.length).toBeGreaterThan(4); expect(f.chain.length).toBeGreaterThan(4); });
  });

  test('開放加盟前的準備度：用單店自己的數字；店長看不到淨利那一項', () => {
    const st = L.demo.seed(TS);
    const items = C.ready(st, ownerD(st));
    expect(items).toHaveLength(7);
    expect(items.find((r) => r.k === 'days').ok).toBe(true);
    expect(items.find((r) => r.k === 'sop').ok).toBe(true);
    expect(items.map((r) => r.value).join('')).not.toMatch(bad);
    const vis = L.visible(st, 'u2');
    const mgr = C.ready(vis, L.derive(vis, 'u2', TS));
    expect(mgr.find((r) => r.k === 'net')).toMatchObject({ ok: null, value: '只有老闆看得到' });
  });

  test('加盟店財務頁的說明拆出權利金和行銷基金', () => {
    const { states } = fresh();
    const st = states.s2;
    const D = ownerD(st);
    const n = L.why(st, D, 'fee');
    expect(n.title).toMatch(/權利金/);
    expect(n.calc.join('\n')).toMatch(/權利金 5\.0% ＋ 行銷基金 2\.0%/);
    expect(L.feeName(D.fin)).toBe('抽成＋權利金');
    expect(L.feeName(ownerD(states.s1).fin)).toBe('外送抽成');
  });
});
