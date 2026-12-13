/* 換班：申請和核准都檢查代班同事接不接得了（時間重疊、當天請假、勞基法：單日工時、每週工時上限、七休一、兩班間隔 11 小時）；
   可上班時段只提醒（代班同事自己答應了）。申請之後班表可能又變了，核准時再查一次；核准不了的只能退回，資料不動。全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const plain = (o) => JSON.parse(JSON.stringify(o));

// 試用資料（週一 12:15）
const TS = L.demo.at('2026-12-07', 12 * 60 + 15);
const NOW = L.clock(TS);
const MGR = 'u2';
const seed = () => L.demo.seed(TS);
const DEMO = seed();
const act = (st, type, arg, me, ts) => L.act(st, type, arg, me, ts || TS);
const oops = (fn) => { try { fn(); } catch (e) { if (e instanceof L.Oops) return e.message; throw e; } return ''; };

// 下週（12/14–12/20）清空，只放測試要的班：吳俊傑（u7）週三 11:30–14:30 想找人代
const WED = '2026-12-16';
const base = () => {
  const st = seed();
  st.shifts = st.shifts.filter((x) => x.date < '2026-12-14');
  st.leaves = st.leaves.filter((x) => x.date < '2026-12-14');
  st.swaps = [];
  st.shifts.push({ id: 't1', sid: 'u7', date: WED, s: 11 * 60 + 30, e: 14 * 60 + 30 });
  st.rev += 1;
  return st;
};
const put = (st, sid, date, s, e, id) => { st.shifts.push({ id: id || `x${st.shifts.length}`, sid, date, s, e }); st.rev += 1; };
const ask = (st, to, shift) => act(st, 'swapReq', { shift: shift || 't1', to, why: '測試' }, 'u7');
const askOops = (st, to, shift) => oops(() => ask(st, to, shift));

describe('試用資料', () => {
  test('沒有人同一天的班時間重疊（換班不會讓人一次上兩個班）', () => {
    const bad = [];
    DEMO.shifts.forEach((a, i) => DEMO.shifts.forEach((b, j) => {
      if (j > i && a.sid === b.sid && a.date === b.date && a.s < b.e && a.e > b.s) bad.push(`${a.sid} ${a.date} ${OS.hm(a.s)}–${OS.hm(a.e)} × ${OS.hm(b.s)}–${OS.hm(b.e)}`);
    }));
    expect(bad).toEqual([]);
  });
  test('上週有一筆已核准的換班，今天有一筆待核准的，而且現在核准得了', () => {
    const ok = DEMO.swaps.filter((w) => w.st === 'ok');
    const pend = DEMO.swaps.filter((w) => w.st === 'pending');
    expect(ok.length).toBe(1);
    expect(pend.length).toBe(1);
    ok.forEach((w) => expect(DEMO.shifts.find((x) => x.id === w.shift).sid).toBe(w.to));
    pend.forEach((w) => expect(L.swapBlock(DEMO, NOW, MGR, w)).toBe(''));
    const st = seed();
    expect(act(st, 'swapDecide', { id: pend[0].id, ok: true }, MGR)).toBe('已核准，班表更新');
  });
});

describe('申請換班：代班同事接不接得了', () => {
  test('都沒問題就送出', () => {
    const st = base();
    expect(ask(st, 'u6')).toBe('已送出換班申請');
    expect(st.swaps.map((w) => [w.from, w.to, w.st])).toEqual([['u7', 'u6', 'pending']]);
  });
  test('可上班時段不包含這個班：只提醒，照樣送出（代班同事自己答應了）', () => {
    const st = base();
    st.avail.u6 = st.avail.u6.map((x, d) => (d === 2 ? 'off' : x));
    expect(OS.availOk(st.avail, 'u6', 2, 11 * 60 + 30, 14 * 60 + 30)).toBe(false);
    expect(ask(st, 'u6')).toBe('已送出換班申請');
  });
  test('時間重疊', () => {
    const st = base();
    put(st, 'u6', WED, 13 * 60, 17 * 60);
    expect(askOops(st, 'u6')).toBe('李佳穎不能接：時間重疊');
    expect(st.swaps).toEqual([]);
  });
  test('當天已有兩個班', () => {
    const st = base();
    put(st, 'u6', WED, 7 * 60, 10 * 60);
    put(st, 'u6', WED, 17 * 60, 21 * 60);
    expect(askOops(st, 'u6')).toBe('李佳穎不能接：當天已有兩個班');
  });
  test('當天請假', () => {
    const st = base();
    st.leaves.push({ id: 'lx', sid: 'u6', date: WED, st: 'ok', why: '', at: NOW.date });
    st.rev += 1;
    expect(askOops(st, 'u6')).toBe('李佳穎不能接：當天請假');
  });
  test('每週工時上限（兼職 24 小時）', () => {
    const st = base();
    ['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18'].forEach((d) => put(st, 'u8', d, 10 * 60, 16 * 60));
    const has = st.shifts.filter((x) => x.sid === 'u8' && x.date >= '2026-12-14').reduce((n, x) => n + OS.workH(x), 0);
    expect(has + OS.workH({ s: 11 * 60 + 30, e: 14 * 60 + 30 })).toBeGreaterThan(OS.staffOf(st, 'u8').cap);
    expect(askOops(st, 'u8')).toBe('黃雅婷不能接：本週工時已滿');
  });
  test('七休一', () => {
    const st = base();
    ['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'].forEach((d) => put(st, 'u6', d, 17 * 60, 21 * 60));
    expect(askOops(st, 'u6')).toBe('李佳穎不能接：本週要休 1 天');
  });
  test('兩班間隔不到 11 小時', () => {
    const st = base();
    put(st, 'u7', '2026-12-18', 17 * 60, 23 * 60 + 30, 't2');
    put(st, 'u6', '2026-12-19', 9 * 60, 13 * 60);
    expect(askOops(st, 'u6', 't2')).toBe('李佳穎不能接：和隔天間隔不到 11 小時');
  });
  test('單日超過 12 小時', () => {
    const st = base();
    put(st, 'u6', WED, 0, 11 * 60 + 30); // 大夜接早班：接下 11:30 的班就一天 13.5 小時
    expect(OS.workH({ s: 0, e: 11 * 60 + 30 }) + OS.workH({ s: 11 * 60 + 30, e: 14 * 60 + 30 })).toBeGreaterThan(12);
    expect(askOops(st, 'u6')).toBe('李佳穎不能接：單日超過工時上限');
  });
});

describe('核准換班：核准時再查一次', () => {
  const asked = (to) => { const st = base(); ask(st, to); return { st, sw: st.swaps[0] }; };
  test('沒問題：班表換人，兩個人都收到通知', () => {
    const { st, sw } = asked('u6');
    expect(L.swapBlock(st, NOW, MGR, sw)).toBe('');
    expect(act(st, 'swapDecide', { id: sw.id, ok: true }, MGR)).toBe('已核准，班表更新');
    expect(st.shifts.find((x) => x.id === 't1').sid).toBe('u6');
    expect(sw.st).toBe('ok');
  });
  test('申請後代班同事被排了重疊的班：核准不了，資料不動，只能退回', () => {
    const { st, sw } = asked('u6');
    put(st, 'u6', WED, 12 * 60, 16 * 60);
    const before = plain(st);
    expect(oops(() => act(st, 'swapDecide', { id: sw.id, ok: true }, MGR))).toBe('李佳穎不能接：時間重疊，這筆不能核准，請退回');
    expect(plain(st)).toEqual(before);
    expect(st.shifts.find((x) => x.id === 't1').sid).toBe('u7');
    expect(act(st, 'swapDecide', { id: sw.id, ok: false }, MGR)).toBe('已退回');
    expect(sw.st).toBe('no');
  });
  test('申請後代班同事請假了', () => {
    const { st, sw } = asked('u6');
    act(st, 'leaveReq', { date: WED, why: '看醫生' }, 'u6');
    expect(L.swapBlock(st, NOW, MGR, sw)).toBe('李佳穎不能接：當天請假');
  });
  test('班已經改給別人（店長改給備選人力）', () => {
    const { st, sw } = asked('u6');
    const sh = st.shifts.find((x) => x.id === 't1');
    const to = L.crew(st).find((x) => !['u7', 'u6'].includes(x.id) && x.area !== 'manager' && !L.canTake(st, NOW, MGR, sh, x.id)).id;
    act(st, 'editShift', { id: 't1', to }, MGR);
    expect(oops(() => act(st, 'swapDecide', { id: sw.id, ok: true }, MGR))).toBe('這個班已經改給別人，這筆不能核准，請退回');
    expect(sh.sid).toBe(to);
  });
  test('班已經開始了', () => {
    const { st, sw } = asked('u6');
    const late = L.demo.at(WED, 12 * 60);
    expect(oops(() => act(st, 'swapDecide', { id: sw.id, ok: true }, MGR, late))).toBe('這個班已經開始了，這筆不能核准，請退回');
  });
  test('代班同事已經不在職', () => {
    const { st, sw } = asked('u6');
    OS.staffOf(st, 'u6').active = false;
    expect(L.swapBlock(st, NOW, MGR, sw)).toBe('代班同事已經不在職');
  });
  test('數字說明寫出核准前檢查；需要處理那一項寫原因、改成請退回', () => {
    const { st, sw } = asked('u6');
    let D = L.derive(st, MGR, TS);
    expect(L.why(st, D, 'swap', sw.id).calc.join('\n')).toMatch(/核准前檢查：李佳穎時間不重疊、當天沒請假/);
    expect(D.alerts.find((x) => x.why && x.why[0] === 'swap').sub).toBe('等待核准');
    put(st, 'u6', WED, 12 * 60, 16 * 60);
    D = L.derive(st, MGR, TS);
    const W = L.why(st, D, 'swap', sw.id);
    expect(W.calc.join('\n')).toMatch(/核准前檢查：李佳穎不能接：時間重疊，核准不了/);
    expect(W.todo[0].text).toBe('去退回');
    const A = D.alerts.find((x) => x.why && x.why[0] === 'swap');
    expect(A.sub).toBe('李佳穎不能接：時間重疊，請退回');
    expect(A.lvl).toBe('mid');
  });
  test('員工看自己的申請也看得到原因，看不到別人的', () => {
    const { st, sw } = asked('u6');
    put(st, 'u6', WED, 12 * 60, 16 * 60);
    const D7 = L.derive(st, 'u7', TS);
    expect(L.why(st, D7, 'swap', sw.id).calc.join('\n')).toMatch(/李佳穎不能接：時間重疊/);
    expect(L.why(st, L.derive(st, 'u8', TS), 'swap', sw.id)).toBeNull();
  });
});
