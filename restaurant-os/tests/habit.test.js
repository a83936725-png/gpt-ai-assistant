/* 員工排班習慣（L.habit、L.habitWeek、數字說明 habit*）：照近 8 週已發布、已經上過的班算常上的班、星期幾幾點在班、
   上下班時間、每週天數和工時；某一週排的班和習慣比；員工只看得到自己的；不改資料。全部只跑規則，不連網路。 */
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
const r1 = (x) => Math.round(x * 10) / 10;

// 試用資料（週一 12:15）：從 11/9 起 4 週的班表和打卡
const TS = L.demo.at('2026-12-07', 12 * 60 + 15);
const NOW = L.clock(TS);
const seed = () => L.demo.seed(TS);
const DEMO = seed();
const MGR = 'u2';
const past = (st, sid) => st.shifts.filter((x) => x.sid === sid && !x.draft && x.date >= L.addDays(NOW.date, -L.PREF_DAYS) && x.date < NOW.date);

describe('習慣的數字', () => {
  const crew = L.crew(DEMO);
  test.each(crew.map((s) => [s.name, s.id]))('%s：班數、天數、工時、常上的班、星期幾都對得起來', (_, sid) => {
    const H = L.habit(DEMO, NOW, sid);
    const mine = past(DEMO, sid);
    expect(H.n).toBe(mine.length);
    expect(H.days).toBe(new Set(mine.map((x) => x.date)).size);
    expect(H.h).toBeCloseTo(mine.reduce((a, x) => a + OS.workH(x), 0), 6);
    expect(H.pats.reduce((a, p) => a + p.n, 0)).toBe(H.n);
    expect(H.pats.reduce((a, p) => a + p.share, 0)).toBeCloseTo(1, 6);
    H.pats.forEach((p, i) => { if (i) expect(p.n).toBeLessThanOrEqual(H.pats[i - 1].n); });
    expect(H.dowW.reduce((a, n) => a + n, 0)).toBe(H.days);
    expect(H.dowN.reduce((a, n) => a + n, 0)).toBe(H.span);
    H.heat.forEach((row, d) => row.forEach((n) => expect(n).toBeLessThanOrEqual(H.dowW[d])));
    expect(H.perW.days).toBe(r1(H.days / H.weeks));
    expect(H.perW.h).toBe(r1(H.h / H.weeks));
    expect(H.wk.reduce((a, w) => a + w.days, 0)).toBe(H.days);
    expect(H.wk.reduce((a, w) => a + w.h, 0)).toBeCloseTo(H.h, 4);
    // 最常的上班時間＝次數最多的（一樣多取早的）
    const cnt = {};
    mine.forEach((x) => { cnt[x.s] = (cnt[x.s] || 0) + 1; });
    const best = Math.max(...Object.values(cnt));
    expect(H.sTime.n).toBe(best);
    expect(H.sTime.x).toBe(Math.min(...Object.keys(cnt).filter((k) => cnt[k] === best).map(Number)));
    H.usual.forEach((d) => expect(H.dowR[d]).toBeGreaterThanOrEqual(L.HAB_DAY));
  });
  test('試用資料：店從 11/9 開始排班，看 4 週（28 天），每個星期幾各 4 次', () => {
    const H = L.habit(DEMO, NOW, 'u8');
    expect(H.start).toBe('2026-11-09');
    expect(H.end).toBe('2026-12-06');
    expect(H.span).toBe(28);
    expect(H.weeks).toBe(4);
    expect(H.dowN).toEqual([4, 4, 4, 4, 4, 4, 4]);
    expect(H.wk.map((w) => w.mon)).toEqual(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
  });
  test('黃雅婷：大部分 17:30–20:30（晚短），週一不上，假日中午也上', () => {
    const H = L.habit(DEMO, NOW, 'u8');
    expect([H.top.s, H.top.e, H.top.name]).toEqual([17 * 60 + 30, 20 * 60 + 30, '晚短']);
    expect(H.top.n).toBe(23); // 12/3 那個 17:30–20:30 換給李佳穎代（試用資料的換班）
    expect(H.dowW[0]).toBe(0);
    expect(H.never).toEqual([0]);
    expect(H.text).toMatch(/週一通常休/);
    expect(H.text).toMatch(/一週平均 5.8 天、23.3 小時/); // 4 週 23 天：12/3 換給李佳穎代，少一天
    const noon = L.HAB_H.indexOf(12);
    expect(H.heat[5][noon]).toBe(4); // 週六 12 點 4 次都在班
    expect(H.heat[1][noon]).toBe(0); // 週二 12 點不在
  });
  test('吳俊傑最常上中午的午短；林志豪週三、週四休', () => {
    expect(L.habit(DEMO, NOW, 'u7').top.name).toBe('午短');
    const H = L.habit(DEMO, NOW, 'u3');
    expect(L.habDays(H.usual)).toBe('週三、週四通常休');
  });
  test('打卡：平均提早幾分鐘到＝班表上班時間 − 打卡時間的平均', () => {
    const sid = 'u4';
    const H = L.habit(DEMO, NOW, sid);
    const mine = past(DEMO, sid);
    const att = DEMO.att.filter((a) => mine.some((x) => x.id === a.shift) && a.in != null);
    expect(H.nAtt).toBe(att.length);
    const avg = att.reduce((a, x) => a + (mine.find((y) => y.id === x.shift).s - x.in), 0) / att.length;
    expect(H.early).toBe(r1(avg));
    expect(H.lateN).toBe(att.filter((a) => a.late > 5).length);
  });
  test('請假、換班也算進來', () => {
    expect(L.habit(DEMO, NOW, 'u6').leaves).toBe(1); // 12/2 看醫生
    const sw = DEMO.swaps.filter((w) => w.st === 'ok');
    const H5 = L.habit(DEMO, NOW, 'u5');
    expect(H5.took).toBe(sw.filter((w) => w.to === 'u5').length);
  });
  test('只算已發布、已經上過的班：草稿、今天、以後、8 週以前的都不算', () => {
    const st = seed();
    const before = L.habit(st, NOW, 'u8').n;
    const base = { sid: 'u8', s: 17 * 60 + 30, e: 20 * 60 + 30 };
    st.shifts.push({ ...base, id: 'x1', date: '2026-12-01', draft: true }, { ...base, id: 'x2', date: NOW.date }, { ...base, id: 'x3', date: '2026-12-20' }, { ...base, id: 'x4', date: L.addDays(NOW.date, -L.PREF_DAYS - 1) });
    st.rev = (st.rev || 0) + 1;
    expect(L.habit(st, NOW, 'u8').n).toBe(before);
  });
  test('新店：從第一個班那天算起，沒資料的週不會算進平均', () => {
    const st = seed();
    st.shifts = st.shifts.filter((x) => x.date >= '2026-11-30');
    st.rev = (st.rev || 0) + 1;
    const H = L.habit(st, NOW, 'u8');
    expect(H.start).toBe('2026-11-30');
    expect(H.span).toBe(7);
    expect(H.weeks).toBe(1);
    expect(H.perW.days).toBe(H.days);
  });
  test('沒有上過班的人：沒有紀錄，不會出錯', () => {
    const st = seed();
    st.shifts = st.shifts.filter((x) => x.sid !== 'u9');
    st.rev = (st.rev || 0) + 1;
    const H = L.habit(st, NOW, 'u9');
    expect(H.n).toBe(0);
    expect(H.top).toBeNull();
    expect(H.text).toBe('這段期間還沒有上班紀錄');
    expect(L.habit(st, NOW, 'nobody')).toBeNull();
  });
  test('只是讀資料：算完資料一模一樣', () => {
    const st = seed();
    const a = plain(st);
    L.crew(st).forEach((s) => { L.habit(st, NOW, s.id); L.habitWeek(st, NOW, MGR, s.id, 1); });
    expect(plain(st)).toEqual(a);
  });
});

describe('排的班和習慣比', () => {
  const st = seed();
  L.act(st, 'autoSchedule', { w: 1 }, MGR, TS);
  test('列出這個人那週排的每一個班，常上的班／日子照定義', () => {
    L.crew(st).forEach((s) => {
      const H = L.habit(st, NOW, s.id);
      const X = L.habitWeek(st, NOW, MGR, s.id, 1);
      const v = L.view(st, NOW, MGR);
      expect(X.list.map((x) => x.id).sort()).toEqual(Sch.shifts(v, 1).filter((x) => x.sid === s.id).map((x) => x.id).sort());
      X.list.forEach((x) => {
        const p = H.pats.find((y) => y.s === x.s && y.e === x.e);
        expect(x.same).toBe(!!p && p.n >= L.HAB_MIN);
        expect(x.day).toBe(H.dowR[x.d] >= L.HAB_DAY);
      });
      expect(X.both).toBe(X.list.filter((x) => x.same && x.day).length);
    });
  });
  test('改成他沒上過的時間，就變成「和平常不一樣」', () => {
    const t = plain(st);
    const X0 = L.habitWeek(t, NOW, MGR, 'u8', 1);
    const sh = X0.list.find((x) => x.same && x.day);
    L.act(t, 'editShift', { id: sh.id, s: 13 * 60, e: 16 * 60 }, MGR, TS);
    const X1 = L.habitWeek(t, NOW, MGR, 'u8', 1);
    const y = X1.list.find((x) => x.id === sh.id);
    expect(y.same).toBe(false);
    expect(y.patN).toBe(0);
    expect(X1.both).toBeLessThan(X0.both);
  });
});

describe('數字說明', () => {
  const st = seed();
  L.act(st, 'autoSchedule', { w: 1 }, MGR, TS);
  const D = L.derive(st, MGR, TS);
  test('每個人、每一種數字都點得開，而且連過去的數字也打得開', () => {
    L.crew(st).forEach((s) => {
      const H = L.habit(st, NOW, s.id);
      const keys = [['habit', s.id], ['habitTime', s.id], ['habitWeek', `${s.id}|1`],
        ...H.pats.map((p) => ['habitPat', `${s.id}|${p.s}|${p.e}`]),
        ...OS.WEEK.map((_, d) => ['habitDay', `${s.id}|${d}`]),
        ...H.wk.map((w) => ['habitWk', `${s.id}|${w.mon}`])];
      keys.forEach(([k, a]) => {
        const n = L.why(st, D, k, a);
        expect(n).not.toBeNull();
        expect(n.calc.length).toBeGreaterThan(0);
        n.from.concat(n.to).forEach((r) => expect(L.why(st, D, r.k, r.a)).not.toBeNull());
      });
    });
  });
  test('說明的數字和習慣頁同一份', () => {
    const H = L.habit(st, NOW, 'u8');
    expect(L.why(st, D, 'habit', 'u8').value).toBe(`一週 ${H.perW.days} 天・${H.perW.h} 小時`);
    expect(L.why(st, D, 'habitPat', `u8|${H.top.s}|${H.top.e}`).value).toBe(`${H.top.n} 次・${Math.round(H.top.share * 100)}%`);
    expect(L.why(st, D, 'habitDay', 'u8|0').value).toBe('0/4 次有上');
    const X = L.habitWeek(st, NOW, MGR, 'u8', 1);
    expect(L.why(st, D, 'habitWeek', 'u8|1').value).toBe(`${X.both}/${X.n} 個和平常一樣`);
  });
  test('員工只看得到自己的習慣，看不到排的班和習慣比', () => {
    const me = L.derive(st, 'u5', TS);
    expect(L.why(st, me, 'habit', 'u8').title).toBe('張家豪的排班習慣');
    expect(L.why(st, me, 'habitTime', 'u8').title).toBe('張家豪的上下班時間');
    expect(L.why(st, me, 'habitWeek', 'u8|1')).toBeNull();
    expect(L.why(st, D, 'habit', 'u8').title).toBe('黃雅婷的排班習慣');
  });
  test('不存在的班別、星期、週回 null', () => {
    expect(L.why(st, D, 'habitPat', 'u8|1|2')).toBeNull();
    expect(L.why(st, D, 'habitDay', 'u8|9')).toBeNull();
    expect(L.why(st, D, 'habitWk', 'u8|2020-01-06')).toBeNull();
    expect(L.why(st, D, 'habit', 'nobody')).toBeNull();
  });
});
