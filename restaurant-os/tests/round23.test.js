/* 第二十三輪：舊版 Excel（.xls）、匯入「食材清單」、報表日期從檔名猜、菜單分析（四象限）、行銷（線上／線下、成本、先做便宜的）、
   教學頁（先填哪裡、再填哪裡：照實際資料打勾）、問卷「想多排／少排」用在排班、總部跨店排名（照分享設定）。
   全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

// jest 用 Babel 轉成 CommonJS：可以直接 require 測試用的 .xls 產生器
const makeXls = require('./xls-make.cjs');
const iconv = require('iconv-lite');

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js', 'live-chain.js', 'live-chain-ops.js', 'xls.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx));
const { OS } = ctx;
const L = OS.live;
const C = L.chain;
const Sch = OS.sched;
const plain = (o) => JSON.parse(JSON.stringify(o));

const TS = L.demo.at('2026-12-07', 12 * 60 + 15);
const NOW = L.clock(TS);
const MON = '2026-12-14';
const DEMO = L.demo.seed(TS);
const seed = () => plain(DEMO);
const act = (st, type, arg, me, ts) => L.act(st, type, arg, me, ts || TS);
const oops = (fn) => { try { fn(); } catch (e) { if (e instanceof L.Oops || e.xls) return e.message; throw e; } return ''; };
const derive = (st, me) => L.derive(st, me, TS);

describe('舊版 Excel（.xls）', () => {
  test('BIFF8：共用字串、整數（RK／MULRK）、小數、日期、時間、公式的值；隱藏的工作表不讀', () => {
    const buf = makeXls({
      sheets: [
        { name: '班表', rows: [['日期', '員工', '上班', '下班'], [{ date: '2026-12-14' }, '王小美', { time: '10:30' }, { time: '14:30' }], [{ ymd: '2026-12-15' }, '林志豪', { f: '16:30' }, { fnum: 21.5 }]] },
        { name: '金額', rows: [['品項', '數量', '單價'], ['紅燒牛肉麵', 35, { yuan: 12.5 }], ['滷肉飯', 1, 2, 3]] },
        { name: '舊的', hidden: true, rows: [['不要讀']] },
      ],
    });
    const book = OS.xls.read(buf);
    expect(book.map((s) => s.name)).toEqual(['班表', '金額']);
    expect(book[0].rows[1]).toEqual(['2026-12-14', '王小美', '10:30', '14:30']);
    expect(book[0].rows[2]).toEqual(['2026-12-15', '林志豪', '16:30', '21.5']);
    expect(book[1].rows[1]).toEqual(['紅燒牛肉麵', '35', '12.5']); // 0.00"元" 不是日期
    expect(book[1].rows[2]).toEqual(['滷肉飯', '1', '2', '3']);
  });
  test('共用字串被 CONTINUE 切成好幾段、活頁簿大於 4096（一般扇區）也讀得對', () => {
    const long = Array.from({ length: 120 }, (_, i) => [`第 ${i + 1} 道菜：紅燒牛肉麵加大`, i + 1]);
    const book = OS.xls.read(makeXls({ split: 60, pad: 6000, sheets: [{ name: '銷售', rows: [['品項', '數量'], ...long] }] }));
    expect(book[0].rows.length).toBe(121);
    expect(book[0].rows[120]).toEqual(['第 120 道菜：紅燒牛肉麵加大', '120']);
  });
  test('Excel 95（BIFF5，Big5 編碼）', () => {
    // Windows 繁中的 Big5 是 cp950（「營」＝C0E7）；iconv-lite 的 big5 會用香港增補字的碼
    const buf = makeXls({ biff5: true, encode: (s) => iconv.encode(s, 'cp950'), sheets: [{ name: 'Sheet1', rows: [['日期', '營業額', '單數'], [{ date: '2026-12-01' }, 48200, 232]] }] });
    expect(OS.xls.read(buf)[0].rows).toEqual([['日期', '營業額', '單數'], ['2026-12-01', '48200', '232']]);
  });
  test('1904 日期系統（Mac 的舊 Excel）', () => {
    const book = OS.xls.read(makeXls({ d1904: true, sheets: [{ name: 'A', rows: [['日期'], [{ date: '2026-12-01' }]] }] }));
    expect(book[0].rows[1][0]).toBe('2026-12-01');
  });
  test('有密碼、不是 Excel：講清楚怎麼辦', () => {
    expect(oops(() => OS.xls.read(makeXls({ password: true, sheets: [{ name: 'A', rows: [['x']] }] })))).toMatch(/密碼保護/);
    expect(oops(() => OS.xls.read(Buffer.from('日期,營業額\n2026-12-01,100')))).toMatch(/不是 Excel 檔/);
  });
  test('數字格式：哪些是日期、時間', () => {
    expect(OS.xls.fmtKind('yyyy/m/d')).toBe('d');
    expect(OS.xls.fmtKind('h:mm')).toBe('t');
    expect(OS.xls.fmtKind('上午/下午 hh"時"mm"分"')).toBe('t');
    expect(OS.xls.fmtKind('0.00E+00')).toBe('');
    expect(OS.xls.fmtKind('0.00"元"')).toBe('');
    expect(OS.xls.fmtKind('#,##0')).toBe('');
  });
});

describe('匯入：報表是哪一天、已經有日結的日子、食材清單', () => {
  test('從檔名或報表標題猜日期：只有一個日期才算', () => {
    expect(L.impGuessDate(['商品銷售報表_20261206.xlsx'], NOW)).toBe('2026-12-06');
    expect(L.impGuessDate(['銷售.xls', '營業日：115/12/05'], NOW)).toBe('2026-12-05');
    expect(L.impGuessDate(['12-01 到 12-05 銷售.xlsx'], NOW)).toBe('');
    expect(L.impGuessDate(['銷售報表.xlsx'], NOW)).toBe('');
  });
  test('日結：已經有日結的日子先略過（預覽就看得到，不會匯入 0 筆）', () => {
    const st = seed();
    const d = L.addDays(NOW.date, -1);
    const P = L.impRows(st, 'days', [{ line: 2, date: d, rev: '50000', orders: '230' }], NOW);
    expect(P.rows.length).toBe(0);
    expect(P.skip[0].why).toBe('這天已經有日結');
  });
  test('食材清單：新增、更新、表上沒填的欄位不動；認得出「叫貨單位」不是「單位」；可以復原', () => {
    const st = seed();
    const tbl = [['食材', '叫貨單位', '單位', '進價', '安全量', '目前庫存', '供應商'], ['牛腱', '1', 'kg', '400', '', '', ''], ['新鮮香菇', '0.5', 'kg', '180', '1', '2', '菜市場'], ['奇怪的東西', '', '', '1', '', '', '']];
    const R = L.impRead(st, tbl);
    expect(R.kind).toBe('ings');
    expect(R.map).toMatchObject({ name: 0, step: 1, unit: 2, cost: 3 });
    const P = L.impRows(st, 'ings', R.raw, NOW);
    expect(P.add).toEqual(['新鮮香菇']);
    expect(P.bad).toEqual([{ line: 4, why: '新的食材要填單位' }]);
    expect(L.impSum(P)).toBe('2 項食材・新增 1 項・更新 1 項');
    const beef0 = plain(st.ing.find((i) => i.id === 'beef'));
    const n0 = st.ing.length;
    expect(act(st, 'importData', { kind: 'ings', rows: R.raw, file: '食材.xlsx' }, 'u2')).toMatch(/新增 1 項食材/);
    const beef = st.ing.find((i) => i.id === 'beef');
    expect(beef.cost).toBe(400);
    expect(beef.safety).toBe(beef0.safety);
    const mush = st.ing.find((i) => i.name === '新鮮香菇');
    expect(mush).toMatchObject({ unit: 'kg', cost: 180, safety: 1, par: 2, stock: 2, sup: '菜市場', step: 0.5 });
    act(st, 'importUndo', { id: st.imports[0].id }, 'u2');
    expect(st.ing.length).toBe(n0);
    expect(st.ing.find((i) => i.id === 'beef')).toEqual(beef0);
  });
  test('「食材、單位、實盤」算盤點，不是食材清單', () => {
    expect(L.impRead(seed(), [['食材', '單位', '實盤'], ['牛腱', 'kg', '6']]).kind).toBe('counts');
  });
});

describe('菜單分析', () => {
  const X = L.menuMix(DEMO, NOW);
  test('每道菜照配方算成本、毛利；同一類（主餐、小菜、飲料）裡分四種', () => {
    expect(X.n).toBe(28);
    expect(X.rate).toBeGreaterThan(0.2);
    expect(X.rate).toBeLessThan(0.35);
    const by = Object.fromEntries(X.has.map((x) => [x.name, x.cls]));
    expect(by['麻醬乾麵']).toBe('plow');
    expect(by['番茄牛肉麵']).toBe('puzzle');
    expect(by['酸辣湯餃']).toBe('dog');
    ['star', 'plow', 'puzzle', 'dog'].forEach((k) => expect(X.has.some((x) => x.cls === k)).toBe(true));
  });
  test('一道菜的成本＝配方每項 × 進價', () => {
    const m = DEMO.menu.find((x) => x.name === '紅燒牛肉麵');
    const c = L.dishCost(DEMO, m);
    expect(c.cost).toBeCloseTo(c.parts.reduce((n, p) => n + p.q * p.price, 0), 6);
    expect(L.dishCost(DEMO, { rec: {} })).toBe(null);
  });
  test('建議：人氣但薄利 → 漲 10 元；好賺但少人點 → 店員推薦；金額照現在的份數算', () => {
    const up = X.ideas.find((x) => x.kind === 'up');
    expect(up.amt).toBe(Math.round((up.x.qty / X.n) * 30 * 10));
    const push = X.ideas.find((x) => x.kind === 'push');
    expect(push.amt).toBe(Math.round(push.x.margin * 3 * 30));
  });
});

describe('行銷：線上／線下、成本、先做便宜的', () => {
  test('策略庫：線上、線下都有；每一個都寫了花的是哪一種成本', () => {
    const on = L.MKT.filter((x) => x.ch === 'online');
    const off = L.MKT.filter((x) => x.ch === 'offline');
    expect(on.length).toBeGreaterThanOrEqual(8);
    expect(off.length).toBeGreaterThanOrEqual(8);
    L.MKT.forEach((x) => { expect(L.MKT_COST[x.costKind]).toBeTruthy(); expect(x.costWhat).toBeTruthy(); });
  });
  test('成本分級：免費、千元內、五千內、要預算；集點卡照單數和那碗的食材算', () => {
    expect(L.mktCost(DEMO, NOW, 'gbp')).toMatchObject({ tier: 0, tierName: '免費' });
    const s = L.mktCost(DEMO, NOW, 'stamp');
    const M = L.month(DEMO, NOW);
    const orders = (M.orders / M.days.length) * 30;
    const bowl = L.stampBowl(DEMO);
    expect(s.lo).toBe(Math.round(((orders * 0.15) / 8) * bowl.cost / 100) * 100);
    expect(s.hi).toBeLessThan(5000);
    expect(L.mktCost(DEMO, NOW, 'ads').tier).toBe(3);
  });
  test('同樣的目的有更便宜、最近沒做過的，提醒先做那個', () => {
    const ch = L.mktCheaper(DEMO, NOW, 'ads');
    expect(ch.length).toBeGreaterThan(0);
    ch.forEach((y) => { expect(y.x.goal).toBe(L.mktOf('ads').goal); expect(y.c.hi).toBeLessThan(L.mktCost(DEMO, NOW, 'ads').lo); });
  });
  test('推薦：分數照需要 × 成本係數排，免費的排前面；每個推薦都有成本', () => {
    const recs = L.mktRecs(DEMO, NOW);
    expect(recs.length).toBeGreaterThan(0);
    recs.forEach((r) => { expect(r.cost).toBeTruthy(); expect(r.score).toBeCloseTo(r.need * L.MKT_K[r.cost.tier], 6); });
    for (let i = 1; i < recs.length; i += 1) expect(recs[i - 1].score).toBeGreaterThanOrEqual(recs[i].score);
  });
  test('活動成效：每花 1 元多賺幾元', () => {
    const cp = DEMO.camps.find((x) => x.cost > 0);
    const e = L.campEffect(DEMO, cp, NOW);
    expect(e.roi).toBeCloseTo(e.gross / cp.cost, 2);
  });
});

describe('教學：先填哪裡、再填哪裡', () => {
  const fresh = () => L.create({ store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: 'x$y$z' }, TS);
  test('空白的店：第一步是門市資料；照資料判斷做好了沒有', () => {
    const st = fresh();
    const D = derive(st, 'u1');
    const g = L.guide(st, D);
    expect(g.filter((x) => x.ph === 'set').map((x) => x.k)).toEqual(['store', 'staff', 'avail', 'ing', 'menu', 'hist', 'fixed', 'tasks', 'notify', 'rev']);
    expect(L.guideLeft(st, D)[0].k).toBe('store');
    expect(g.find((x) => x.k === 'tasks').done).toBe(true); // 先放了範本
    act(st, 'settings', { target: 60000, base: 200, capacity: 10 }, 'u1');
    expect(L.guideLeft(st, derive(st, 'u1'))[0].k).toBe('staff');
  });
  test('店長看不到固定成本那一步；範例店的設定都做好了', () => {
    const D2 = derive(DEMO, 'u2');
    expect(L.guide(DEMO, D2).some((x) => x.k === 'fixed')).toBe(false);
    expect(L.guideLeft(DEMO, D2)).toEqual([]);
    expect(L.guideLeft(DEMO, derive(DEMO, 'u1'))).toEqual([]);
  });
  test('員工版：改 PIN、填信箱或 LINE（選填）、填問卷；請假換班、問 SOP 是「隨時可以」', () => {
    const st = seed();
    st.staff.find((s) => s.id === 'u6').pinTemp = true;
    const g = L.guide(st, derive(st, 'u6'));
    expect(g.map((x) => x.k)).toEqual(['pin', 'notify', 'avail', 'clock', 'swap', 'ask']);
    expect(L.guideLeft(st, derive(st, 'u6')).map((x) => x.k)).toEqual(['pin', 'avail']);
    expect(g.filter((x) => x.info).map((x) => x.k)).toEqual(['swap', 'ask']);
  });
  test('數字說明：開店設定進度', () => {
    const w = L.why(DEMO, derive(DEMO, 'u1'), 'guide', '');
    expect(w.value).toMatch(/^\d+\/\d+ 步$/);
    expect(w.calc.length).toBeGreaterThan(5);
  });
});

describe('問卷：想多排／少排一點', () => {
  const run = (want, ft) => {
    const st = seed();
    st.shifts = st.shifts.filter((x) => x.date < MON);
    delete st.pub[MON];
    const p = L.crew(st).filter((s) => s.area !== 'manager' && !!s.ft === ft)[0];
    act(st, 'surveyFill', { mon: MON, sid: p.id, d: Array(7).fill('all'), max: 0, want }, 'u2');
    act(st, 'surveyRun', { mon: MON }, 'u2');
    return { st, p, h: st.shifts.filter((x) => x.sid === p.id && x.date >= MON).reduce((n, x) => n + OS.workH(x), 0) };
  };
  test('少排一點：工時上限打 7 折；想多排：不會比照平常少', () => {
    [false, true].forEach((ft) => {
      const less = run(-1, ft);
      const same = run(0, ft);
      const more = run(1, ft);
      const cap = ft ? 40 : less.p.cap || 24;
      expect(less.h).toBeLessThanOrEqual(Math.round(cap * Sch.LESS));
      expect(less.h).toBeLessThan(same.h);
      expect(more.h).toBeGreaterThanOrEqual(same.h);
    });
  });
  test('存起來、店長看得到、其他員工看不到；數字說明寫清楚', () => {
    const { st, p } = run(1, false);
    expect(st.survey[MON].ans[p.id].want).toBe(1);
    const other = L.crew(st).find((s) => s.id !== p.id && s.role === 'staff');
    expect(L.visible(st, other.id).survey[MON].ans[p.id].want).toBeUndefined();
    expect(L.why(st, derive(st, 'u2'), 'svAns', `${MON}|${p.id}`).calc.join()).toMatch(/想多排一點/);
  });
});

describe('總部跨店排名', () => {
  const { meta, states } = C.seed(TS);
  test('加盟店也有每道菜的銷售和行銷活動；門市原本的配方加入連鎖後留著', () => {
    meta.stores.forEach((s) => {
      const st = states[s.id];
      expect(Object.keys(st.items || {}).length).toBe(28);
      expect((st.camps || []).length).toBeGreaterThan(0);
      expect(st.menu.every((m) => m.rec && Object.keys(m.rec).length)).toBe(true);
    });
  });
  test('排名：行銷照單數增加的 %、每道菜照每天份數、毛利率照配方', () => {
    const dash = C.dashboard(meta, states, TS);
    const R = dash.rank;
    for (let i = 1; i < R.camps.length; i += 1) expect(R.camps[i - 1].liftPct).toBeGreaterThanOrEqual(R.camps[i].liftPct);
    expect(R.dishes[0].stores.length).toBe(3);
    R.dishes.forEach((d) => { for (let i = 1; i < d.stores.length; i += 1) expect(d.stores[i - 1].perDay).toBeGreaterThanOrEqual(d.stores[i].perDay); });
    expect(R.gp.length).toBe(3);
    R.gp.forEach((g) => expect(g.gp).toBeCloseTo(1 - g.cost / g.rev, 6));
  });
  test('分享設定：加盟店沒分享淨利 → 看不到行銷花費；沒分享成本 → 看不到毛利率', () => {
    const m2 = plain(meta);
    m2.policy.share = { cost: false, cmp: true, net: false };
    const dash = C.dashboard(m2, states, TS);
    const fr = dash.rank.camps.filter((c) => c.sid !== 's1');
    expect(fr.length).toBeGreaterThan(0);
    fr.forEach((c) => { expect(c.cost).toBe(null); expect(c.roi).toBe(null); });
    expect(dash.rank.camps.filter((c) => c.sid === 's1' && c.cost > 0).every((c) => c.roi != null)).toBe(true); // 直營店全部看得到
    expect(dash.rank.gp.filter((g) => g.sid !== 's1').every((g) => g.gp == null)).toBe(true);
    expect(C.why(m2, dash, 'rkGp', 's2').value).toBe('未分享');
    expect(dash.rows.find((k) => k.id === 's2').dishes.every((d) => d.rate == null && d.cost == null)).toBe(true);
  });
  test('數字說明：每一格都講得出怎麼算', () => {
    const dash = C.dashboard(meta, states, TS);
    const c = dash.rank.camps[0];
    expect(C.why(meta, dash, 'rkCamp', `${c.sid}|${c.id}`).calc.join()).toMatch(/開始前 4 週同一個星期幾/);
    expect(C.why(meta, dash, 'rkDish', dash.rank.dishes[0].name).calc.length).toBe(4);
    expect(C.why(meta, dash, 'rkGp', 's1').value).toMatch(/%$/);
  });
});
