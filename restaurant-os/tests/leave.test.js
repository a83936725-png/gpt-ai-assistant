/* 請假與特休（live-leave.js）：特休天數照勞基法第 38 條、週年制的期間、兼職照工時比例、已休／剩下／到期折算、
   30 天內告知、假別的工資（病假折半、超過 30 天不給、生理假併入病假）、上限的擋與提醒、補登、離職結清、
   試用資料的提醒與建議、員工看不到別人的假別。全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js', 'live-chain.js', 'live-chain-ops.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const at = (date, min) => L.demo.at(date, min);
const bad = /NaN|undefined|Infinity|\[object|null/;
const TS = at('2026-12-08', 12 * 60 + 15);
const demo = L.demo.seed(TS);
const now = L.clock(TS);
const copy = (x) => JSON.parse(JSON.stringify(x));
const fresh = () => copy(demo);
const oops = (fn) => { try { fn(); } catch (e) { if (e instanceof L.Oops) return e.message; throw e; } return ''; };
const lineTexts = (n) => [n.title, n.value, ...n.calc, ...n.why, ...(n.from || []).map((r) => r.label), ...(n.to || []).map((r) => r.label), ...(n.todo || []).map((t) => t.text)];
const A = (st, sid) => L.alCalc(st, L.clock(TS), sid);
const alerts = (st, me, ts) => L.derive(st, me, ts || TS).alerts;

describe('特休天數（勞基法第 38 條第 1 項）', () => {
  test('照年資：6 個月 3 天、1 年 7 天、2 年 10 天、3 年 14 天、5 年 15 天、10 年 16 天，之後每年加 1 天，最多 30 天', () => {
    const t = [[5, 0], [6, 3], [11, 3], [12, 7], [23, 7], [24, 10], [35, 10], [36, 14], [59, 14], [60, 15], [119, 15], [120, 16], [132, 17], [12 * 23, 29], [12 * 24, 30], [12 * 30, 30]];
    t.forEach(([mo, d]) => expect(L.alDays(mo)).toBe(d));
  });
  test('週年制：滿 6 個月的 3 天在之後 6 個月內休；之後每個到職週年一段；月底到職照月底算', () => {
    expect(L.alPeriodAt('2026-03-01', '2026-08-31')).toMatchObject({ none: true, next: { from: '2026-09-01', days: 3 } });
    expect(L.alPeriodAt('2026-03-01', '2026-09-01')).toMatchObject({ k: 0, from: '2026-09-01', to: '2027-02-28', days: 3, next: { from: '2027-03-01', days: 7 } });
    expect(L.alPeriodAt('2026-03-01', '2027-03-01')).toMatchObject({ k: 1, from: '2027-03-01', to: '2028-02-29', days: 7 });
    expect(L.alPeriodAt('2020-03-01', '2026-12-08')).toMatchObject({ k: 6, from: '2026-03-01', to: '2027-02-28', days: 15 });
    expect(L.addMonths('2024-08-31', 6)).toBe('2025-02-28');
    expect(L.addMonths('2024-02-29', 12)).toBe('2025-02-28');
    expect(L.monthsBetween('2024-08-31', '2025-02-27')).toBe(5);
    expect(L.monthsBetween('2024-08-31', '2025-02-28')).toBe(6);
    expect(L.alPeriodAt('2026-03-01', '2026-02-01')).toBeNull();
    // 勞動部問答：到職滿 1 年時，前半年的 3 天加上第 2 年的 7 天，總共 10 天（3 天那段在滿 1 年時到期）
    const p0 = L.alPeriodAt('2025-12-08', '2026-06-08');
    const p1 = L.alPeriodAt('2025-12-08', '2026-12-08');
    expect(p0.days + p1.days).toBe(10);
    expect(L.addDays(p0.to, 1)).toBe(p1.from);
  });
  test('兼職照工時比例：近 4 週每週平均 ÷ 40；全職 1', () => {
    const st = fresh();
    const u7 = A(st, 'u7');
    const p = L.payEst(st, now, 'u7');
    expect(u7.r).toBe(Math.min(1, Math.round((p.wkH / 40) * 100) / 100));
    expect(u7.r).toBeLessThan(1);
    expect(u7.cur.hours).toBe(Math.round(u7.cur.days * 8 * u7.r * 10) / 10);
    expect(A(st, 'u2').r).toBe(1);
    expect(A(st, 'u2').cur.hours).toBe(15 * 8);
  });
});

describe('範例店：到職日、已休、剩下、折算', () => {
  test('每個員工都有到職日；老闆不算', () => {
    const all = L.alAll(demo, now);
    expect(all.map((x) => x.sid)).toEqual(['u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9']);
    all.forEach((x) => { expect(L.isDate(x.hire)).toBe(true); expect(x.noHire).toBeFalsy(); });
    expect(L.alCalc(demo, now, 'u1')).toBeNull();
  });
  test('已休＝核准的特休時數；剩下＝時數 − 已休；折算＝剩下 × 時薪', () => {
    const all = L.alAll(demo, now);
    all.filter((x) => x.cur).forEach((x) => {
      const C = x.cur;
      const ok = demo.leaves.filter((l) => l.sid === x.sid && l.kind === 'annual' && l.st === 'ok' && l.date >= C.from && l.date <= C.to);
      expect(C.used).toBe(Math.round(ok.reduce((n, l) => n + l.h, 0) * 10) / 10);
      expect(C.left).toBe(Math.round(Math.max(0, C.hours - C.used) * 10) / 10);
      expect(C.pay).toBe(Math.round(C.left * x.wage));
      expect(C.from <= now.date && now.date <= C.to).toBe(true);
    });
    const u4 = A(demo, 'u4');
    expect(u4.cur).toMatchObject({ days: 10, hours: 80, used: 40, pend: 0 });
    const u6 = A(demo, 'u6');
    expect(u6.cur.daysLeft).toBeLessThanOrEqual(L.AL_SOON);
    expect(u6.cur.left).toBeGreaterThan(0);
    expect(A(demo, 'u8').cur).toBeUndefined();
    expect(A(demo, 'u8').next.days).toBe(3);
  });
  test('需要處理：剛符合特休要告知、上一年度沒休完要折算、快到期；員工只看到自己的', () => {
    const t = alerts(demo, 'u2').map((x) => x.text);
    expect(t).toContain('林志豪開始有特休 14 天，要告知排休');
    expect(t).toContain('張家豪開始有特休 3 天，要告知排休');
    expect(t.some((x) => /^林志豪上一年度特休沒休 24 小時，要折算 NT\$5,520$/.test(x))).toBe(true);
    expect(t.some((x) => /^李佳穎特休 \d+\/\d+ 到期，還有 40 小時沒休$/.test(x))).toBe(true);
    // 系統啟用前就開始的期間：當作在系統外告知過，不提醒
    expect(t.some((x) => /陳怡君開始有特休|王小美開始有特休/.test(x))).toBe(false);
    const me = alerts(demo, 'u6').map((x) => x.text);
    expect(me.some((x) => /^你的特休 \d+\/\d+ 到期，還有 40 小時$/.test(x))).toBe(true);
    expect(me.some((x) => /林志豪|張家豪/.test(x))).toBe(false);
    expect(alerts(demo, 'u4').some((x) => /特休/.test(x.text))).toBe(false);
  });
  test('請假的假別：範例的病假、家庭照顧假、特休申請', () => {
    const k = (sid, st2) => demo.leaves.filter((l) => l.sid === sid && l.st === st2).map((l) => l.kind);
    expect(k('u6', 'ok')).toContain('sick');
    expect(k('u8', 'pending')).toEqual(['family']);
    expect(k('u4', 'ok')).toEqual(['annual', 'annual', 'annual', 'annual', 'annual']);
    demo.leaves.forEach((l) => { expect(L.LVK[l.kind]).toBeTruthy(); expect(l.h).toBeGreaterThan(0); expect(l.h).toBeLessThanOrEqual(8); });
  });
});

describe('申請、核准、補登', () => {
  test('特休：還沒滿 6 個月、超過剩下的擋下來；舊的方式（沒有假別）照常可以申請', () => {
    const st = fresh();
    expect(oops(() => L.act(st, 'leaveReq', { date: '2026-12-20', kind: 'annual' }, 'u8', TS))).toMatch(/到職滿 6 個月（2\/8）才有特休/);
    expect(oops(() => L.act(st, 'leaveReq', { date: '2026-12-20', kind: 'vacation' }, 'u8', TS))).toBe('請選假別');
    expect(L.act(st, 'leaveReq', { date: '2026-12-20', why: '有事' }, 'u8', TS)).toBe('已送出請假申請');
    // 張家豪只有 3 天（24 小時）：請 3 天可以，第 4 天擋下來
    ['2026-12-14', '2026-12-15', '2026-12-16'].forEach((d) => expect(oops(() => L.act(st, 'leaveReq', { date: d, kind: 'annual' }, 'u5', TS))).toBe(''));
    const used = st.leaves.filter((l) => l.sid === 'u5' && l.kind === 'annual').reduce((n, l) => n + l.h, 0);
    if (used + 8 > 24) expect(oops(() => L.act(st, 'leaveReq', { date: '2026-12-17', kind: 'annual' }, 'u5', TS))).toMatch(/^特休只剩 [\d.]+ 小時/);
    expect(L.alCalc(st, now, 'u5').cur.pend).toBe(used);
  });
  test('生理假每月 1 天；病假一年 30 天內折半、超過的不給；一年超過 3 天的生理假併入病假', () => {
    const st = fresh();
    expect(L.act(st, 'leaveReq', { date: '2026-12-20', kind: 'period' }, 'u6', TS)).toBe('已送出生理假申請');
    expect(oops(() => L.act(st, 'leaveReq', { date: '2026-12-22', kind: 'period' }, 'u6', TS))).toMatch('這個月已經請過生理假');
    const s = st.staff.find((x) => x.id === 'u6');
    const sick = st.leaves.find((l) => l.sid === 'u6' && l.kind === 'sick');
    const p = L.lvPay(st, sick);
    expect(p.rate).toBe(0.5);
    expect(p.amt).toBe(Math.round(sick.h * s.wage * 0.5));
    // 補 30 天病假（2026 年）：第 31 天以後不給工資
    for (let i = 0; i < 30; i += 1) st.leaves.push({ id: `lvx${String(i).padStart(2, '0')}`, sid: 'u9', date: L.addDays('2026-01-05', i), st: 'ok', kind: 'sick', h: 4 });
    const after = { id: 'lvy1', sid: 'u9', date: '2026-03-01', st: 'ok', kind: 'sick', h: 4 };
    st.leaves.push(after);
    expect(L.lvPay(st, after).rate).toBe(0);
    expect(L.lvPay(st, st.leaves.find((l) => l.id === 'lvx29')).rate).toBe(0.5);
    // 生理假：前 3 天不算進病假
    const by = { sick: { n: 10 }, period: { n: 5 } };
    expect(L.sickDays(by)).toBe(12);
    expect(L.lvCheck(st, now, 'u9', 'sick', '2026-12-20', 4).warn.join()).toMatch('超過 30 天的不給工資');
  });
  test('事假（含家庭照顧假）一年 14 天、家庭照顧假 7 天：只提醒不擋；婚假 115 年 10 月 1 日起 14 天', () => {
    const st = fresh();
    for (let i = 0; i < 14; i += 1) st.leaves.push({ id: `lvp${i}`, sid: 'u7', date: L.addDays('2026-02-02', i), st: 'ok', kind: i < 7 ? 'family' : 'personal', h: 4 });
    const w = L.lvCheck(st, now, 'u7', 'family', '2026-12-20', 4).warn.join('；');
    expect(w).toMatch('超過 14 天上限');
    expect(w).toMatch('家庭照顧假一年 7 天已經用完');
    expect(L.lvCap('marriage', '2026-10-01')).toBe(14);
    expect(L.lvCap('marriage', '2026-09-30')).toBe(8);
    for (let i = 0; i < 8; i += 1) st.leaves.push({ id: `lvm${i}`, sid: 'u2', date: L.addDays('2026-12-09', i), st: 'ok', kind: 'marriage', h: 8 });
    expect(L.lvCheck(st, now, 'u2', 'marriage', '2026-12-17', 8).warn.join()).toMatch('婚假第 9 天：工資照發，店裡可以向勞保局申請補助');
  });
  test('核准：時數照當天的班存下來、可以補選假別、工資寫進紀錄；特休核准前再檢查一次', () => {
    const st = fresh();
    const lv = st.leaves.find((l) => l.sid === 'u8' && l.st === 'pending');
    expect(L.act(st, 'leaveDecide', { id: lv.id, ok: true, kind: 'sick' }, 'u2', TS)).toMatch(/^已核准/);
    expect(lv.kind).toBe('sick');
    expect(st.log[0].chain[0]).toMatch(/^病假 [\d.]+ 小時・工資折半 NT\$[\d,]+（少 NT\$[\d,]+）$/);
    // 舊的申請沒有假別：核准時補選
    L.act(st, 'leaveReq', { date: '2026-12-21' }, 'u9', TS);
    const old = st.leaves[st.leaves.length - 1];
    expect(old.kind).toBeUndefined();
    L.act(st, 'leaveDecide', { id: old.id, ok: true, kind: 'personal' }, 'u2', TS);
    expect(old).toMatchObject({ kind: 'personal', st: 'ok' });
    expect(old.h).toBeGreaterThan(0);
  });
  test('補登：今天的病假移除還沒開始、沒打卡的班；之後的日子不能補登；同一天不能兩筆', () => {
    const st = fresh();
    const sh = st.shifts.filter((x) => x.date === now.date && x.s > now.min && !st.att.some((t) => t.shift === x.id));
    const sid = sh.length ? sh[0].sid : 'u9';
    const msg = L.act(st, 'leaveLog', { sid, date: now.date, kind: 'sick', why: '感冒' }, 'u2', TS);
    expect(msg).toMatch(/^已登記 .+ 12\/8 病假/);
    expect(st.shifts.some((x) => x.sid === sid && x.date === now.date && x.s > now.min)).toBe(false);
    expect(oops(() => L.act(st, 'leaveLog', { sid, date: now.date, kind: 'sick' }, 'u2', TS))).toBe('這天已經有請假紀錄');
    expect(oops(() => L.act(st, 'leaveLog', { sid, date: '2026-12-09', kind: 'sick' }, 'u2', TS))).toMatch('補登只能登記今天或以前');
    expect(oops(() => L.act(st, 'leaveLog', { sid: 'u8', date: '2026-06-01', kind: 'sick' }, 'u2', TS))).toBe('這天還沒到職');
    expect(oops(() => L.act(st, 'leaveLog', { sid: 'u9', date: '2026-12-01', kind: 'sick' }, 'u4', TS))).toBe('你的角色不能做這件事');
    expect(st.msgs.some((m) => m.to === sid && /幫你登記了 12\/8（二） 病假/.test(m.text))).toBe(true);
  });
});

describe('告知、折算、離職結清', () => {
  test('告知排休：記下日期、通知本人、提醒消失；第二次擋下來', () => {
    const st = fresh();
    expect(L.act(st, 'alNotice', { sid: 'u5' }, 'u2', TS)).toBe('已通知 張家豪');
    expect(st.alNote.u5[A(st, 'u5').cur.from]).toBe(now.date);
    expect(st.msgs.find((m) => m.to === 'u5').text).toMatch(/^【特休】你 2026\/11\/30–2027\/5\/29 這一年有特休 3 天，已休 0 小時、還有 24 小時/);
    expect(alerts(st, 'u2').some((x) => x.text.startsWith('張家豪開始有特休'))).toBe(false);
    expect(oops(() => L.act(st, 'alNotice', { sid: 'u5' }, 'u2', TS))).toMatch('已經在 12/8 告知過了');
    expect(oops(() => L.act(st, 'alNotice', { sid: 'u8' }, 'u2', TS))).toBe('這個人現在還沒有特休');
    // 超過 30 天沒告知：提醒變成紅色
    const late = alerts(fresh(), 'u2', at('2027-01-10', 12 * 60)).find((x) => x.text.startsWith('張家豪開始有特休'));
    expect(late.lvl).toBe('high');
  });
  test('上一年度沒休完：登記已發 → 記一筆薪資補發支出、通知本人、提醒消失', () => {
    const st = fresh();
    const P = A(st, 'u3').prev;
    expect(P).toMatchObject({ days: 10, hours: 80, used: 56, left: 24, pay: 24 * 230 });
    expect(L.act(st, 'alPay', { sid: 'u3' }, 'u2', TS)).toBe('已登記 林志豪 特休折算 NT$5,520');
    const e = st.exp[st.exp.length - 1];
    expect(e).toMatchObject({ cat: 'wage', amt: 5520, date: now.date });
    expect(L.EXP.wage).toMatch('薪資補發');
    expect(A(st, 'u3').prev.paid).toMatchObject({ h: 24, amt: 5520 });
    expect(alerts(st, 'u2').some((x) => /林志豪上一年度/.test(x.text))).toBe(false);
    expect(oops(() => L.act(st, 'alPay', { sid: 'u3' }, 'u2', TS))).toBe('已經登記發給了');
    expect(oops(() => L.act(st, 'alPay', { sid: 'u5' }, 'u2', TS))).toBe('沒有要折算的特休');
  });
  test('離職：停用帳號時列出要結清的特休（系統啟用前就結束的年度不算）', () => {
    const st = fresh();
    const C = A(st, 'u6').cur;
    expect(L.act(st, 'staffRemove', { id: 'u6' }, 'u2', TS)).toBe(`已停用 李佳穎；特休沒休完要折算 ${OS.money(C.pay)}`);
    expect(st.log[0].chain.join('；')).toMatch('離職要在 30 天內發給特休折算');
  });
  test('到職日：可以填、可以清掉、格式不對擋下來', () => {
    const st = fresh();
    const s = st.staff.find((x) => x.id === 'u8');
    const save = (hire) => L.act(st, 'staffSave', { id: 'u8', name: s.name, title: s.title, role: s.role, area: s.area, wage: s.wage, ft: s.ft, cap: s.cap, hire }, 'u2', TS);
    save('2026-05-01'); // 滿 7 個月：3 天
    expect(s.hire).toBe('2026-05-01');
    expect(A(st, 'u8').cur.days).toBe(3);
    save('2025-06-01'); // 滿 1 年 6 個月：7 天
    expect(A(st, 'u8').cur.days).toBe(7);
    expect(oops(() => save('2026/06/01'))).toMatch('到職日格式不對');
    expect(oops(() => save('2027-12-01'))).toMatch('到職日格式不對');
    save('');
    expect(s.hire).toBeUndefined();
    expect(A(st, 'u8').noHire).toBe(true);
    expect(alerts(st, 'u2').some((x) => x.text === '1 人還沒填到職日')).toBe(true);
  });
});

describe('隱私、保存、數字說明、建議', () => {
  test('員工看不到別人的假別、原因、時數和到職日；看得到自己的', () => {
    const V = L.visible(demo, 'u4');
    V.leaves.filter((l) => l.sid !== 'u4').forEach((l) => { expect(l.kind).toBeUndefined(); expect(l.why).toBeUndefined(); expect(l.h).toBeUndefined(); });
    expect(V.leaves.filter((l) => l.sid === 'u4').every((l) => l.kind === 'annual')).toBe(true);
    expect(V.staff.find((s) => s.id === 'u3').hire).toBeUndefined();
    expect(V.staff.find((s) => s.id === 'u4').hire).toBe(demo.staff.find((s) => s.id === 'u4').hire);
    // 員工自己的畫面算得出自己的特休
    expect(L.alCalc(V, now, 'u4').cur.left).toBe(A(demo, 'u4').cur.left);
    const M = L.visible(demo, 'u2');
    expect(M.leaves.find((l) => l.sid === 'u6' && l.kind === 'sick')).toBeTruthy();
  });
  test('請假紀錄留 800 天（特休要看上一個年度）', () => {
    const st = fresh();
    st.leaves.push({ id: 'lvold', sid: 'u2', date: L.addDays(now.date, -500), st: 'ok', kind: 'annual', h: 8 });
    st.leaves.push({ id: 'lvold2', sid: 'u2', date: L.addDays(now.date, -900), st: 'ok', kind: 'annual', h: 8 });
    L.prune(st, now);
    expect(st.leaves.some((l) => l.id === 'lvold')).toBe(true);
    expect(st.leaves.some((l) => l.id === 'lvold2')).toBe(false);
  });
  test('數字說明：每個人的特休、告知、到期、折算、今年的請假、每一筆請假都算得出來，沒有怪字', () => {
    const D = L.derive(demo, 'u2', TS);
    const keys = [];
    L.alAll(demo, now).forEach((x) => keys.push(['al', x.sid], ['lvYear', x.sid]));
    keys.push(['alNote', 'u3'], ['alNote', 'u5'], ['alExp', 'u6'], ['alPayDue', 'u3'], ['alNoHire', '']);
    demo.leaves.forEach((l) => keys.push(['leave', l.id]));
    keys.forEach(([k, a]) => {
      const n = L.why(demo, D, k, a);
      expect(n).toBeTruthy();
      lineTexts(n).forEach((t) => expect(String(t)).not.toMatch(bad));
    });
    const al = L.why(demo, D, 'al', 'u3');
    expect(al.calc).toContain('14 天 × 8 小時 ＝ 112 小時');
    expect(al.todo.map((t) => t.act)).toEqual(['alNotice', 'alPay']);
    expect(L.why(demo, D, 'al', 'u2').todo.map((t) => t.act)).toEqual(['alNotice']);
    expect(L.why(demo, D, 'alPayDue', 'u3').calc).toContain('24 小時 × 時薪 NT$230 ＝ NT$5,520');
    const pt = L.why(demo, D, 'al', 'u7');
    expect(pt.calc.some((t) => /^兼職照工時比例（勞動部問答）：近 \d 週平均每週 [\d.]+ 小時 ÷ 全職 40 小時 ＝ 0\.\d+/.test(t))).toBe(true);
    // 員工：只看得到自己的
    const D6 = L.derive(demo, 'u6', TS);
    expect(L.why(demo, D6, 'alMe', '').value).toBe('剩 40 小時');
    expect(L.why(demo, D6, 'lvYear', 'u3')).toBeNull();
    expect(L.why(demo, D6, 'al', 'u6')).toBeNull();
    // 說明裡連到的每一個說明也都算得出來（還沒有特休的人不連到告知）
    L.alAll(demo, now).forEach((x) => [...L.why(demo, D, 'al', x.sid).from, ...L.why(demo, D, 'al', x.sid).to].forEach((r) => expect(L.why(demo, D, r.k, r.a)).toBeTruthy()));
    expect(L.why(demo, D, 'al', 'u8').to.some((r) => r.k === 'alNote')).toBe(false);
    // 每一個提醒都點得開
    D.alerts.filter((x) => x.why && /^al/.test(x.why[0])).forEach((x) => expect(L.why(demo, D, x.why[0], x.why[1])).toBeTruthy());
  });
  test('建議：特休快到期（排在離峰省下折算）、上一年度要折算', () => {
    const D = L.derive(demo, 'u1', TS);
    const soon = D.advice.find((x) => x.id.startsWith('alSoon:'));
    const owe = D.advice.find((x) => x.id.startsWith('alOwe:'));
    expect(soon.imp).toBe(L.alAll(demo, now).filter((x) => x.cur && x.cur.left > 0 && x.cur.daysLeft <= 60).reduce((n, x) => n + x.cur.pay, 0));
    expect(owe).toMatchObject({ lvl: 'high', imp: 5520, title: '上一年度沒休完的特休要折算 NT$5,520' });
    [soon, owe].forEach((x) => { expect(L.why(demo, D, x.why[0], x.why[1])).toBeTruthy(); [x.title, x.text, ...x.calc, ...x.how].forEach((t) => expect(t).not.toMatch(bad)); });
  });
});
