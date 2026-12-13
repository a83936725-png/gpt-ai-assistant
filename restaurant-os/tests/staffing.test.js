/* 排班升級：員工時段分析、備選／備用人力、核准請假並找代班、改給備選、一鍵配對、新增人力試算與套用、
   每週自動發布（含勞基法違規不發布）、寄信佇列、信箱權限。全部只跑規則，不連網路。 */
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
const DAY = '2026-12-03'; // 週四
const at = (h, m = 0, d = DAY) => Date.parse(`${d}T00:00:00+08:00`) + (h * 60 + m) * 60000;
const fresh = () => L.create({
  store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'x',
}, at(8));
const plain = (o) => JSON.parse(JSON.stringify(o));
const NEXT = L.addDays(L.monday(DAY), 7);
const nextWeek = (st) => st.shifts.filter((x) => x.date >= NEXT && x.date < L.addDays(NEXT, 7));

// 試用資料：8 週的歷史班表和打卡，時段分析才有東西看（週日 12:15）
const DTS = L.demo.at('2026-12-06', 12 * 60 + 15);
const demo = () => L.demo.seed(DTS);
const DEMO = demo();
const DNOW = L.clock(DTS);

describe('員工時段分析', () => {
  const P = L.prefs(DEMO, DNOW);
  test('每位會排班的人都有四個時段，比例加起來是 100%，適合度在 0–1', () => {
    expect(Object.keys(P).sort()).toEqual(L.crew(DEMO).map((s) => s.id).sort());
    Object.values(P).forEach((p) => {
      const tot = Sch.BANDS.reduce((a, b) => a + p.band[b.k].share, 0);
      if (p.n) expect(tot).toBeCloseTo(1, 2);
      Sch.BANDS.forEach((b) => {
        const x = p.band[b.k];
        expect(x.fit).toBeGreaterThanOrEqual(0);
        expect(x.fit).toBeLessThanOrEqual(1);
        // 適合度＝次數 60% ＋ 可上班天數 25% ＋ 準時率 15%
        expect(x.fit).toBeCloseTo(L.PREF_W.hist * x.rel + L.PREF_W.avail * (x.avDays / 7) + L.PREF_W.ontime * x.on, 1);
      });
      expect(p.band[p.best].fit).toBe(Math.max(...Sch.BANDS.map((b) => p.band[b.k].fit)));
    });
  });
  test('看得出誰適合哪個時段：只能晚的兼職大部分在晚上，次數照時段長度換算', () => {
    const p = P.u8; // 黃雅婷：外場兼職，平日只能晚
    expect(p.best).toBe('eve');
    expect(p.label).toMatch(/^大部分在晚上（\d+%）$/);
    // 換算：晚上 5 小時算 1 次
    expect(p.band.eve.n).toBeCloseTo(p.band.eve.h / 5, 1);
    // 每個人最適合的時段不會全部一樣（不會被時段長度拉偏）
    expect(new Set(Object.values(P).filter((x) => x.n).map((x) => x.best)).size).toBeGreaterThan(1);
  });
  test('一鍵排班會參考：適合度高的人在同樣條件下多 4 分', () => {
    expect(Sch.PREF_PTS).toBe(4);
    const fit = L.prefMap(DEMO, DNOW).u8;
    expect(Sch.fitOf(fit, { s: 17 * 60 + 30, e: 20 * 60 + 30 })).toBeGreaterThan(Sch.fitOf(fit, { s: 9 * 60 + 30, e: 11 * 60 }));
  });
  test('員工只看得到自己的分析；店長看得到全部和計算規則', () => {
    const me = L.derive(DEMO, 'u5', DTS);
    expect(L.why(DEMO, me, 'pref', 'u8').title).toBe('張家豪的時段分析');
    expect(L.why(DEMO, me, 'prefCell', 'u8|eve').title).toMatch(/^張家豪/);
    expect(L.why(DEMO, me, 'prefRule', '')).toBeNull();
    expect(L.why(DEMO, me, 'hire', 'fpm|1')).toBeNull();
    const mgr = L.derive(DEMO, 'u2', DTS);
    expect(L.why(DEMO, mgr, 'pref', 'u8').title).toBe('黃雅婷的時段分析');
    expect(L.why(DEMO, mgr, 'prefRule', '').calc.join('')).toMatch(/60%.*25%.*15%/);
  });
});

describe('備選／備用人力', () => {
  const lv = DEMO.leaves.find((x) => x.st === 'pending');
  const sh = DEMO.shifts.find((x) => x.sid === lv.sid && x.date === lv.date);
  test('試用資料：黃雅婷的請假有人能代', () => {
    expect(lv.sid).toBe('u8');
    expect(sh).toBeTruthy();
    const b = L.backups(DEMO, DNOW, 'u2', sh);
    expect(b.ok.length).toBeGreaterThan(0);
  });
  test('能接的人都通過勞基法和可上班時段；不能接的有原因；店長、老闆和本人不列；照分數排', () => {
    const b = L.backups(DEMO, DNOW, 'u2', sh);
    const all = [...b.ok, ...b.blocked].map((x) => x.sid);
    expect(all).not.toContain('u8');
    expect(all).not.toContain('u1');
    expect(all).not.toContain('u2');
    b.ok.forEach((x) => {
      expect(L.canTake(DEMO, DNOW, 'u2', sh, x.sid)).toBe('');
      expect(x.score).toBe(x.pts.fit + x.pts.area + x.pts.left);
      expect(x.pts.left).toBeLessThanOrEqual(L.BK_PTS.left);
    });
    b.blocked.forEach((x) => expect(x.why).toBeTruthy());
    for (let i = 1; i < b.ok.length; i += 1) expect(b.ok[i - 1].score).toBeGreaterThanOrEqual(b.ok[i].score);
  });
  test('備用名單：那天沒排班、排進去也合法', () => {
    const list = L.standby(DEMO, DNOW, 'u2', 1);
    expect(list.length).toBe(7);
    let n = 0;
    list.forEach((d) => d.slots.forEach((sl) => sl.c.forEach((c) => {
      n += 1;
      expect(DEMO.shifts.some((x) => x.sid === c.sid && x.date === d.date)).toBe(false);
      expect(L.canTake(DEMO, DNOW, 'u2', { date: d.date, s: sl.s, e: sl.e }, c.sid)).toBe('');
    })));
    expect(n).toBeGreaterThan(0);
  });
  test('核准並找代班：空出來的班交給備選第一位，通知代班的人', () => {
    const st = demo();
    const top = L.backups(st, DNOW, 'u2', sh).ok[0];
    const msg = L.act(st, 'leaveDecide', { id: lv.id, ok: true, cover: true }, 'u2', DTS);
    expect(msg).toBe(`已核准，${L.staffOf(st, top.sid).name} 代班`);
    expect(st.shifts.some((x) => x.sid === 'u8' && x.date === lv.date)).toBe(false);
    const nw = st.shifts.find((x) => x.sid === top.sid && x.date === lv.date && x.s === sh.s && x.e === sh.e);
    expect(nw).toBeTruthy();
    expect(st.msgs.some((m) => m.to === top.sid && /請你代/.test(m.text))).toBe(true);
    expect(st.log[0].chain.join('')).toMatch(/改由備選/);
  });
  test('只核准（不找代班）：班移除，不會自動補人', () => {
    const st = demo();
    const n = st.shifts.length;
    expect(L.act(st, 'leaveDecide', { id: lv.id, ok: true }, 'u2', DTS)).toBe('已核准請假');
    expect(st.shifts.length).toBe(n - 1);
  });
  test('把班改給備選：檢查能不能接，通知兩個人；不能接的會擋', () => {
    const st = demo();
    const b = L.backups(st, DNOW, 'u2', sh);
    expect(L.act(st, 'editShift', { id: sh.id, to: b.ok[0].sid }, 'u2', DTS)).toBe(`已改給 ${L.staffOf(st, b.ok[0].sid).name}`);
    expect(st.shifts.find((x) => x.id === sh.id).sid).toBe(b.ok[0].sid);
    expect(st.msgs.filter((m) => m.date === DNOW.date && m.t === DNOW.min && /排班/.test(m.text)).map((m) => m.to).sort()).toEqual([b.ok[0].sid, 'u8'].sort());
    const st2 = demo();
    const no = b.blocked[0];
    expect(() => L.act(st2, 'editShift', { id: sh.id, to: no.sid }, 'u2', DTS)).toThrow(/不能接/);
    expect(() => L.act(st2, 'editShift', { id: sh.id, to: b.ok[0].sid }, 'u5', DTS)).toThrow('你的角色不能做這件事');
  });
});

describe('一鍵配對', () => {
  const setup = () => {
    const st = fresh();
    L.act(st, 'autoSchedule', { w: 1 }, 'u2', at(8, 10));
    // 拿掉三個班做出缺口
    nextWeek(st).filter((x) => x.sid !== 'u2').slice(0, 3).forEach((x) => L.act(st, 'editShift', { id: x.id, remove: true }, 'u2', at(8, 20)));
    return st;
  };
  test('只補缺口、原本的班不動；預覽和實際一樣；新班是草稿', () => {
    const st = setup();
    const before = plain(nextWeek(st));
    const now = L.clock(at(8, 30));
    const pv = L.fillPreview(st, now, 'u2', 1);
    expect(pv.before).toBeGreaterThan(0);
    expect(pv.list.length).toBeGreaterThan(0);
    const msg = L.act(st, 'fillGaps', { w: 1 }, 'u2', at(8, 30));
    expect(msg).toMatch(new RegExp(`^補了 ${pv.list.length} 個班`));
    const after = nextWeek(st);
    before.forEach((x) => expect(after.find((y) => y.id === x.id)).toEqual(x));
    const added = after.filter((x) => !before.some((y) => y.id === x.id));
    expect(added.length).toBe(pv.list.length);
    expect(added.every((x) => x.draft)).toBe(true);
    const v = L.view(st, now, 'u2');
    expect(Sch.stats(v, 1).bad).toBe(0);
    const short = Sch.coverage(v, 1).flat().reduce((a, c) => a + c.short, 0);
    expect(short).toBe(pv.after);
    expect(pv.after).toBeLessThan(pv.before);
  });
  test('已發布的週：補的班直接生效並通知當事人', () => {
    const st = setup();
    L.act(st, 'publish', { w: 1 }, 'u2', at(8, 25));
    const n = st.msgs.length;
    L.act(st, 'fillGaps', { w: 1 }, 'u2', at(8, 30));
    const added = nextWeek(st).filter((x) => !x.draft);
    expect(added.length).toBe(nextWeek(st).length);
    expect(st.msgs.length).toBeGreaterThan(n);
  });
  test('還沒排的週、員工 → 擋下', () => {
    const st = fresh();
    expect(() => L.act(st, 'fillGaps', { w: 1 }, 'u2', at(8, 30))).toThrow('這週還沒排班：先按「一鍵排班」');
    expect(() => L.act(setup(), 'fillGaps', { w: 1 }, 'u5', at(8, 30))).toThrow('你的角色不能做這件事');
  });
});

describe('新增人力試算與套用', () => {
  test('試算：四種人力，補到的人時＝配對後還缺的 − 多一個人之後還缺的；成本＝時數 × 時薪', () => {
    const H = L.hireSim(DEMO, DNOW, 'u2', 1);
    expect(H.list.map((x) => x.k)).toEqual(L.HIRE.map((x) => x.k));
    H.list.forEach((h) => {
      expect(h.gain).toBe(H.base.after - h.after);
      expect(h.cost).toBeCloseTo(h.hrs * h.wage, 6);
      expect(h.hrs).toBeLessThanOrEqual(h.cap);
    });
    const best = H.list.find((x) => x.k === H.best);
    expect(best.gain).toBe(Math.max(...H.list.map((x) => x.gain)));
    // 試算不會動到正式資料
    expect(DEMO.staff.length).toBe(demo().staff.length);
  });
  test('新增並套用：照試算的可上班時段設定，排進缺人的時段', () => {
    const st = demo();
    const H = L.hireSim(st, DNOW, 'u2', 1);
    const h = H.list.find((x) => x.k === H.best);
    const msg = L.act(st, 'staffSave', {
      name: '測試新人', title: '外場兼職', role: 'staff', area: h.area, wage: h.wage, ft: false, cap: h.cap, pinHash: 'x', email: 'new@example.com', apply: h.k, w: 1,
    }, 'u2', DTS);
    const s = st.staff[st.staff.length - 1];
    expect(s.name).toBe('測試新人');
    expect(s.email).toBe('new@example.com');
    expect(st.avail[s.id]).toEqual(Array(7).fill(h.av));
    const mine = st.shifts.filter((x) => x.sid === s.id);
    expect(msg).toBe(`已新增 測試新人，排進 ${mine.length} 個班`);
    expect(mine.length).toBe(h.n);
  });
});

describe('每週自動發布', () => {
  const cfg = (st) => L.act(st, 'schedCfg', {
    on: true, dow: 3, t: 11 * 60, make: true,
  }, 'u2', at(8, 5));
  test('時間到才做、只做一次；下週還沒排就先 AI 排，再發布、寄信', () => {
    const st = fresh();
    L.act(st, 'setEmail', { email: 'mei@example.com' }, 'u4', at(8));
    cfg(st);
    expect(L.schedNext(st, L.clock(at(9)))).toEqual({ date: DAY, t: 660 });
    expect(L.schedTick(st, at(10, 59))).toBe('');
    expect(L.schedTick(st, at(11, 0))).toBe('下週班表已自動發布');
    expect(st.pub[NEXT]).toBe(true);
    expect(nextWeek(st).length).toBeGreaterThan(0);
    expect(nextWeek(st).every((x) => !x.draft)).toBe(true);
    expect(st.outbox.length).toBe(1);
    expect(st.outbox[0]).toMatchObject({ to: 'u4', st: 'wait' });
    expect(st.outbox[0].text).toMatch(/王小美 你好/);
    expect(L.schedTick(st, at(11, 30))).toBe('');
    expect(L.schedNext(st, L.clock(at(12)))).toEqual({ date: L.addDays(DAY, 7), t: 660 });
  });
  test('設定時這週的時間已經過了：從下週開始，不會一存檔就發布', () => {
    const st = fresh();
    L.act(st, 'schedCfg', {
      on: true, dow: 1, t: 9 * 60, make: true,
    }, 'u2', at(8, 5));
    expect(L.schedDue(st, at(8, 6))).toBe(false);
  });
  test('有勞基法違規就不發布，草稿留著、通知店長', () => {
    const st = fresh();
    cfg(st);
    L.act(st, 'autoSchedule', { w: 1 }, 'u2', at(8, 10));
    L.act(st, 'addShift', {
      sid: 'u5', date: NEXT, s: 6 * 60, e: 23 * 60,
    }, 'u2', at(8, 20));
    expect(L.schedTick(st, at(11, 5))).toBe('有勞基法違規，沒有發布');
    expect(st.pub[NEXT]).toBeFalsy();
    expect(nextWeek(st).every((x) => x.draft)).toBe(true);
    expect(st.msgs[0]).toMatchObject({ to: 'manager' });
    expect(st.msgs[0].text).toMatch(/勞基法違規/);
  });
  test('設定「不自動排」且下週沒排：只通知店長', () => {
    const st = fresh();
    L.act(st, 'schedCfg', {
      on: true, dow: 3, t: 11 * 60, make: false,
    }, 'u2', at(8, 5));
    expect(L.schedTick(st, at(11, 5))).toBe('下週還沒排班');
    expect(nextWeek(st).length).toBe(0);
    expect(st.msgs[0].text).toMatch(/還沒排班/);
  });
  test('只有店長能設定；時間要 30 分鐘一格', () => {
    const st = fresh();
    expect(() => L.act(st, 'schedCfg', { on: true, dow: 3, t: 660 }, 'u5', at(8))).toThrow('你的角色不能做這件事');
    expect(() => L.act(st, 'schedCfg', { on: true, dow: 3, t: 665 }, 'u2', at(8))).toThrow('時間不對');
    expect(() => L.act(st, 'schedCfg', { on: true, dow: 9, t: 660 }, 'u2', at(8))).toThrow('請選星期幾');
  });
});

describe('寄信佇列與信箱', () => {
  test('手動發布：寄給有填信箱的人，每人只有自己的班', () => {
    const st = fresh();
    L.act(st, 'setEmail', { email: 'mei@example.com' }, 'u4', at(8));
    L.act(st, 'staffSave', {
      id: 'u5', name: '張家豪', title: '廚房助手', role: 'staff', area: 'kitchen', wage: 210, ft: true, email: 'kai@example.com',
    }, 'u2', at(8, 1));
    L.act(st, 'autoSchedule', { w: 1 }, 'u2', at(8, 10));
    expect(L.act(st, 'publish', { w: 1 }, 'u2', at(8, 20))).toBe('下週班表已發布，寄信給 2 位');
    const m = st.outbox.find((x) => x.to === 'u5');
    const mine = nextWeek(st).filter((x) => x.sid === 'u5');
    expect(m.subj).toBe(`【日日麵飯館 信義店】${L.md(NEXT)}–${L.md(L.addDays(NEXT, 6))} 班表`);
    expect(m.text).toContain(`你有 ${mine.length} 個班`);
    mine.forEach((x) => expect(m.text).toContain(`${L.dayLabel(x.date)} ${OS.hm(x.s)}–${OS.hm(x.e)}`));
    expect(L.mailBatches(st)[0].n).toEqual({ wait: 2 });
    L.mailMark(st, 'local');
    expect(L.mailBatches(st)[0].n).toEqual({ local: 2 });
  });
  test('信箱格式、清除、只有本人和店長看得到；員工只看得到寄給自己的信', () => {
    const st = fresh();
    expect(() => L.act(st, 'setEmail', { email: 'a@b' }, 'u4', at(8))).toThrow('信箱格式不對');
    expect(() => L.act(st, 'setEmail', { email: '<x>@example.com' }, 'u4', at(8))).toThrow('信箱格式不對');
    L.act(st, 'setEmail', { email: 'mei@example.com' }, 'u4', at(8));
    L.act(st, 'setEmail', { email: 'kai@example.com' }, 'u5', at(8));
    L.act(st, 'autoSchedule', { w: 1 }, 'u2', at(8, 10));
    L.act(st, 'publish', { w: 1 }, 'u2', at(8, 20));
    const kai = L.visible(st, 'u5');
    expect(kai.staff.find((x) => x.id === 'u4').email).toBeUndefined();
    expect(kai.staff.find((x) => x.id === 'u5').email).toBe('kai@example.com');
    expect(kai.outbox.map((x) => x.to)).toEqual(['u5']);
    const mgr = L.visible(st, 'u2');
    expect(mgr.staff.find((x) => x.id === 'u4').email).toBe('mei@example.com');
    expect(mgr.outbox.length).toBe(2);
    expect(L.act(st, 'setEmail', { email: '' }, 'u5', at(9))).toBe('已刪除信箱');
    expect(L.staffOf(st, 'u5').email).toBe('');
  });
  test('試用版的信標成「試用版不寄出」；最多留 200 則（信和 LINE 一起算）', () => {
    const st = demo();
    expect(st.outbox.length).toBeGreaterThan(0);
    expect(st.outbox.every((x) => x.st === 'demo')).toBe(true);
    for (let i = 0; i < 250; i += 1) L.mail(st, DNOW, 'u4', 't', 't');
    expect(st.outbox.length).toBe(L.OUTBOX_MAX);
    expect(L.OUTBOX_MAX).toBe(200);
  });
  test('試用資料：店長設定了每週四 15:00 自動發布，下週班表已經發布並寄信', () => {
    expect(L.schedCfgOf(DEMO)).toMatchObject({ on: true, dow: 3, t: 900 });
    expect(DEMO.pub[L.addDays(L.monday('2026-12-06'), 7)]).toBe(true);
    // 週四 15:00 自動發布那一批：寄信給 6 位有填信箱的人、LINE 給 4 位有綁定的人
    const b = L.mailBatches(DEMO).find((x) => x.date === '2026-12-03' && x.t === 900);
    expect(b.c).toEqual({ mail: { demo: 6 }, line: { demo: 4 } });
  });
});
