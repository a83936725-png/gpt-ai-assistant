/* 一鍵排班的過程紀錄（給「看排班過程」動畫和數字說明）：記錄不改變排班結果、照紀錄重演會得到一模一樣的數字、
   只有店長以上看得到、每週自動發布時系統排的也有紀錄、數字說明和紀錄同一份。全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const Sch = OS.sched;
const plain = (o) => JSON.parse(JSON.stringify(o));

// 試用資料（週一 12:15）：8 週的歷史班表，時段分析才有東西
const TS = L.demo.at('2026-12-07', 12 * 60 + 15);
const NOW = L.clock(TS);
const seed = () => L.demo.seed(TS);
const MGR = 'u2';
const sig = (list) => list.map((x) => `${x.sid}|${x.date}|${x.s}|${x.e}`).sort().join(',');

// 照紀錄重演：已經過的日子留下的班＋這次排的班，算時段足夠、工時、成本
function replay(R) {
  const all = R.kept.map(([sid, d, s, e]) => ({ sid, d, s, e })).concat(R.steps.map((x) => ({ sid: x[1], d: x[2], s: x[3], e: x[4] })));
  let ok = 0;
  R.need.forEach((row, d) => row.forEach((n, i) => { if (all.filter((x) => x.d === d && Sch.covers(x, OS.HOURS[i])).length >= n) ok += 1; }));
  const cost = R.crew.reduce((a, [sid, ft, wage]) => a + Sch.payOf({ wage, ft: !!ft }, all.filter((x) => x.sid === sid)).pay, 0);
  return { all, ok, cost, hours: all.reduce((a, x) => a + OS.workH(x), 0) };
}

describe('排班紀錄不改變結果', () => {
  test.each([[1], [0]])('w=%i：傳 trace 和不傳，排出來的班一模一樣', (w) => {
    const a = seed();
    const b = plain(a);
    const prev = a.autoRun ? a.autoRun.id : 0; // 試用資料週日已經自動排過一次
    L.act(a, 'autoSchedule', { w }, MGR, TS);
    const v = L.view(b, NOW, MGR);
    v.pref = L.prefMap(b, NOW);
    Sch.auto(v, w, w ? 0 : NOW.dow + 1);
    L.writeBack(b, v, NOW);
    expect(sig(a.shifts)).toBe(sig(b.shifts));
    expect(a.autoRun.id).toBe(prev + 1);
  });
  test('Sch.payOf 和勞基法檢查算的薪資一樣', () => {
    const st = seed();
    L.act(st, 'autoSchedule', { w: 1 }, MGR, TS);
    const v = L.view(st, NOW, MGR);
    const per = Sch.law(v, 1).per;
    L.crew(st).forEach((s) => {
      const p = Sch.payOf(s, Sch.shifts(v, 1).filter((x) => x.sid === s.id));
      expect(p.pay).toBeCloseTo(per[s.id].pay, 6);
      expect(p.hours).toBe(per[s.id].hours);
      expect(p.ot).toBe(per[s.id].ot);
    });
  });
});

describe('照紀錄重演', () => {
  const st = seed();
  const msg = L.act(st, 'autoSchedule', { w: 1 }, MGR, TS);
  const R = st.autoRun;
  const v = L.view(st, NOW, MGR);
  const X = Sch.stats(v, 1);
  test('紀錄的結果＝排班頁的數字（班數、工時、成本、時段足夠、勞基法）', () => {
    expect(R.res).toEqual({
      shifts: X.shifts, hours: X.hours, cost: X.cost, ok: X.okSlots, slots: X.slots, short: X.short.length, shortH: X.short.reduce((a, c) => a + c.short, 0), bad: X.bad, warn: X.warn,
    });
    expect(JSON.stringify(msg)).toContain(`${X.shifts} 個班`);
  });
  test('一個班一個班重演，最後的時段足夠、工時、成本和紀錄完全一樣', () => {
    const r = replay(R);
    expect(r.all.length).toBe(R.res.shifts);
    expect(r.ok).toBe(R.res.ok);
    expect(r.hours).toBe(R.res.hours);
    expect(r.cost).toBe(R.res.cost);
  });
  test('每個班對得到真的班（代號、員工、時間），順序是店長收店 → 廚房備料 → 補缺口', () => {
    R.steps.forEach((x) => {
      const sh = st.shifts.find((y) => y.id === x[10]);
      expect(sh).toBeTruthy();
      expect([sh.sid, sh.date, sh.s, sh.e]).toEqual([x[1], L.addDays(R.mon, x[2]), x[3], x[4]]);
    });
    const ph = R.steps.map((x) => x[0]);
    expect(ph).toEqual(ph.slice().sort());
    expect(new Set(ph)).toEqual(new Set([1, 2, 3]));
    expect(R.steps.filter((x) => x[0] === 1).every((x) => L.staffOf(st, x[1]).role === 'manager')).toBe(true);
    expect(R.steps.filter((x) => x[0] === 2).every((x) => L.staffOf(st, x[1]).area === 'kitchen' && x[3] === 9 * 60 + 30)).toBe(true);
  });
  test('店長從預估最多的一天排起；補缺口的班一定補到缺人的小時', () => {
    const day = R.fc.map((f) => f.reduce((a, b) => a + b, 0));
    const first = R.steps.find((x) => x[0] === 1);
    expect(day[first[2]]).toBe(Math.max(...day));
    R.steps.filter((x) => x[0] === 3).forEach((x) => expect(x[5]).toBeGreaterThan(0));
  });
  test('存的是當下的預估、需要人數和時薪，不會因為之後改時薪而變', () => {
    expect(R.need).toEqual(R.fc.map((row) => row.map((f) => OS.need(f))));
    expect(R.mon).toBe(L.addDays(L.monday(NOW.date), 7));
    expect(R.cap).toBe(OS.SEED.capacity);
    const before = plain(R);
    const u = L.staffOf(st, 'u5');
    L.act(st, 'staffSave', {
      id: 'u5', name: u.name, role: u.role, area: u.area, wage: 300, ft: u.ft, cap: u.cap,
    }, 'u1', TS);
    expect(L.staffOf(st, 'u5').wage).toBe(300);
    expect(st.autoRun).toEqual(before);
  });
  test('再按一次：編號加 1，紀錄只留最近一次', () => {
    const t = seed();
    L.act(t, 'autoSchedule', { w: 1 }, MGR, TS);
    const id = t.autoRun.id;
    L.act(t, 'autoSchedule', { w: 0 }, MGR, TS);
    expect(t.autoRun.id).toBe(id + 1);
    expect(t.autoRun.mon).toBe(L.monday(NOW.date));
  });
});

describe('本週：已經過的日子不動', () => {
  test('週一中午排本週：週一的班留著（kept），從週二開始排', () => {
    const st = seed();
    L.act(st, 'autoSchedule', { w: 0 }, MGR, TS);
    const R = st.autoRun;
    expect(R.from).toBe(1);
    expect(R.kept.length).toBeGreaterThan(0);
    expect(R.kept.every(([, d]) => d < 1)).toBe(true);
    expect(R.steps.every((x) => x[2] >= 1)).toBe(true);
    const r = replay(R);
    expect(r.ok).toBe(R.res.ok);
    expect(r.cost).toBe(R.res.cost);
  });
});

describe('權限', () => {
  const st = seed();
  L.act(st, 'autoSchedule', { w: 1 }, MGR, TS);
  test('員工看不到排班紀錄（有時薪和全部人的班）；店長、老闆看得到', () => {
    expect(L.visible(st, 'u4').autoRun).toBeUndefined();
    expect(L.visible(st, 'u3').autoRun).toBeUndefined();
    expect(L.visible(st, MGR).autoRun).toEqual(st.autoRun);
    expect(L.visible(st, 'u1').autoRun).toEqual(st.autoRun);
  });
  test('員工不能一鍵排班', () => {
    expect(() => L.act(st, 'autoSchedule', { w: 1 }, 'u4', TS)).toThrow();
  });
});

describe('每週自動發布：系統排的也有紀錄', () => {
  test('下週還沒排、設定自動排：系統排完留紀錄，標成系統排的', () => {
    const st = L.create({
      store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'x',
    }, Date.parse('2026-12-03T08:00:00+08:00'));
    const at = (h, m = 0) => Date.parse('2026-12-03T00:00:00+08:00') + (h * 60 + m) * 60000;
    L.act(st, 'schedCfg', {
      on: true, dow: 3, t: 11 * 60, make: true,
    }, 'u2', at(8, 5));
    expect(st.autoRun).toBeUndefined();
    expect(L.schedTick(st, at(11, 0))).toBe('下週班表已自動發布');
    const R = st.autoRun;
    expect(R.sys).toBe(1);
    expect(R.by).toBe('系統');
    expect(L.autoBy(R)).toMatch(/系統自動排班$/);
    expect(R.steps.length).toBe(R.res.shifts);
    expect(R.steps.every((x) => st.shifts.some((y) => y.id === x[10] && !y.draft))).toBe(true);
    expect(replay(R).ok).toBe(R.res.ok);
  });
});

describe('數字說明（和紀錄同一份）', () => {
  const st = seed();
  L.act(st, 'autoSchedule', { w: 1 }, MGR, TS);
  const R = st.autoRun;
  const D = L.derive(st, MGR, TS);
  const why = (a) => L.why(st, D, 'autoRun', a);
  test('整次：班數、工時、成本、時段足夠、勞基法都是紀錄的數字；連到現在的排班數字', () => {
    const n = why('');
    expect(n.value).toBe(`${R.res.shifts} 個班`);
    const txt = n.calc.join('\n');
    expect(txt).toContain(`${R.res.shifts} 個班、${R.res.hours} 小時、人力成本約 ${OS.money(R.res.cost)}`);
    expect(txt).toContain(`${R.res.ok}/${R.res.slots} 個時段人力足夠`);
    [1, 2, 3].forEach((p) => expect(txt).toContain(`${L.AUTO_PH[p]} ${R.steps.filter((x) => x[0] === p).length} 個班`));
    expect(n.to.map((r) => r.k)).toEqual(['wkSlots', 'wkCost', 'wkLaw']);
    expect(n.to.map((r) => r.a)).toEqual(['1', '1', '1']);
  });
  test('一天：每小時預估 → 需要人數，合計和動畫的柱子一樣', () => {
    const d = 5;
    const n = why(`d${d}`);
    const fc = R.fc[d].reduce((a, b) => a + b, 0);
    const nd = R.need[d].reduce((a, b) => a + b, 0);
    expect(n.value).toBe(`${fc} 單・${nd} 人時`);
    expect(n.calc.filter((c) => /預估 \d+ 單 → 需要 \d+ 人/.test(c)).length).toBe(OS.HOURS.length);
  });
  test('一個補缺口的班：分數照排班規則拆開，合計＝各項加起來', () => {
    const i = R.steps.findIndex((x) => x[0] === 3);
    const x = R.steps[i];
    const sc = L.autoScore(R, x);
    const wh = OS.workH({ s: x[3], e: x[4] });
    const wage = R.crew.find((c) => c[0] === x[1])[2];
    expect(sc.total).toBeCloseTo(x[5] * 10 + x[7] * 8 - x[6] * 4 - (wh * wage) / 200 + (x[8] >= 0 ? x[8] * Sch.PREF_PTS : 0) + (x[9] ? wh * 1.5 : 0), 6);
    const n = why(`s${i}`);
    expect(n.value).toBe(`第 ${i + 1} 個班・補缺口`);
    expect(n.calc.join('\n')).toContain(`補到 ${x[5]} 個缺人的小時 × 10`);
    expect(n.from.some((r) => r.k === 'shift' && r.a === x[10])).toBe(true);
  });
  test('勞基法：七條規則都有結果；人力：每個人排了幾個班加起來＝總班數', () => {
    const law = why('law');
    expect(law.calc.length).toBe(L.AUTO_RULES.length);
    expect(law.calc.every((c) => /：(符合|\d+ 項(違規|提醒))$/.test(c))).toBe(true);
    const crew = why('crew');
    const n = crew.calc.reduce((a, c) => a + Number((c.match(/排了 (\d+) 個班/) || [0, 0])[1]), 0);
    expect(n).toBe(R.res.shifts);
  });
  test('之後手動改了班：說明會提醒「現在的數字看排班頁」', () => {
    expect(why('').why.join('')).not.toMatch(/手動調整/);
    const t = plain(st);
    const sh = t.shifts.find((y) => y.id === R.steps[0][10]);
    L.act(t, 'editShift', { id: sh.id, remove: true }, MGR, TS);
    const n = L.why(t, L.derive(t, MGR, TS), 'autoRun', '');
    expect(n.why.join('')).toMatch(/手動調整/);
  });
  test('員工點不開；不存在的班、沒有紀錄時回傳空', () => {
    expect(L.why(st, L.derive(st, 'u4', TS), 'autoRun', '')).toBeNull();
    expect(why('s9999')).toBeNull();
    const t = plain(st);
    delete t.autoRun;
    expect(L.why(t, L.derive(t, MGR, TS), 'autoRun', '')).toBeNull();
  });
});
