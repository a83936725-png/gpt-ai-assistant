/* 人事成本（engine.js 的 OS.LAB、OS.insOf；live-staffing.js 的 L.payEst、L.insEst、L.minWageChk；schedule.js 的加班級距）：
   跟勞保局、健保署公布的金額對得上、最低工資照日期換、範例店的估算、提醒、建議、數字說明。全部只跑規則，不連網路。 */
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
const Sch = OS.sched;
const at = (date, min) => L.demo.at(date, min);
const bad = /NaN|undefined|Infinity|\[object|null/;
const sum = (xs, f) => xs.reduce((n, x) => n + (f ? f(x) : x), 0);
// 12/8（二）中午：離 2027-01-01 還有 24 天；1/12（二）：新的最低工資已經生效
const TS1 = at('2026-12-08', 12 * 60 + 15);
const TS2 = at('2027-01-12', 12 * 60 + 15);
const demo1 = L.demo.seed(TS1);
const demo2 = L.demo.seed(TS2);
const copy = (x) => JSON.parse(JSON.stringify(x));
const setWage = (st, id, wage, ts) => {
  const s = st.staff.find((x) => x.id === id);
  L.act(st, 'staffSave', { id, name: s.name, title: s.title, role: s.role, area: s.area, wage, ft: s.ft, cap: s.cap }, 'u1', ts);
};
const lineTexts = (n) => [n.title, n.value, ...n.calc, ...n.why, ...(n.from || []).map((r) => r.label), ...(n.to || []).map((r) => r.label)];

describe('官方分級表與金額', () => {
  const ins = (m, d, o) => OS.insOf(m, d, o);
  test('勞保局分擔金額表：最低一級的雇主負擔（勞保＋就保）', () => {
    // 115 年：29,500 × 11.5% × 70% ＋ 29,500 × 1% × 70% ＝ 2,375 ＋ 207 ＝ 2,582
    const a = ins(29500, '2026-06-01');
    expect(a.g.li).toBe(29500);
    expect(a.er.li + a.er.ei).toBe(2582);
    // 部分工時第 1 級 11,100：11,100 × 11.5% × 70% ＋ 11,100 × 1% × 70% ＝ 894 ＋ 78 ＝ 972
    expect(ins(11000, '2026-06-01', { part: true }).er.li + ins(11000, '2026-06-01', { part: true }).er.ei).toBe(972);
    // 116 年：費率 12%，第 1 級 30,900 → 2,812；部分工時 11,100 → 1,010
    expect(ins(30900, '2027-06-01').er.li + ins(30900, '2027-06-01').er.ei).toBe(2812);
    expect(ins(11000, '2027-06-01', { part: true }).er.li + ins(11000, '2027-06-01', { part: true }).er.ei).toBe(1010);
  });
  test('職災 0.19%、墊償 0.025%、勞退 6%、健保 5.17% × 60% × 1.56', () => {
    const a = ins(29500, '2026-06-01');
    expect(a.er.occ).toBe(56);
    expect(a.er.fund).toBe(7);
    expect(a.er.pen).toBe(1770);
    expect(a.er.nhi).toBe(1428);
    // 健保署負擔金額表 115.1.1：投保金額 80,200 的投保單位負擔 3,881
    expect(ins(80200, '2026-03-01').er.nhi).toBe(3881);
    expect(a.total).toBe(2582 + 56 + 7 + 1428 + 1770);
  });
  test('分級表：由小到大、第 1 級就是最低工資、最高一級', () => {
    [2026, 2027].forEach((y) => {
      const Y = OS.LAB[y];
      [Y.liFull, Y.liPart, Y.occG, Y.penG, Y.nhiG].forEach((list) => list.slice(1).forEach((g, i) => expect(g).toBeGreaterThan(list[i])));
      expect(Y.liFull[0]).toBe(Y.minM);
      expect(Y.occG[0]).toBe(Y.minM);
      expect(Y.nhiG[0]).toBe(Y.minM);
      expect(Y.liFull[Y.liFull.length - 1]).toBe(45800);
      expect(Y.occG[Y.occG.length - 1]).toBe(72800);
      expect(Y.penG[0]).toBe(1500);
      expect(Y.penG[Y.penG.length - 1]).toBe(150000);
      expect(Y.penG).toContain(Y.minM);
      expect(Y.liPart.every((g) => g < Y.minM)).toBe(true);
    });
    // 116 年 30,900 取代 30,300 那一級
    expect(OS.LAB[2026].penG).toContain(30300);
    expect(OS.LAB[2027].penG).not.toContain(30300);
    expect(OS.LAB[2027].liPart).toContain(29500);
    expect(OS.LAB[2027].nhiDraft).toBe(true);
    expect(OS.LAB[2026].nhiDraft).toBe(false);
  });
  test('級距：剛好、中間、超過最高一級；兼職月薪到最低工資就不用部分工時級距；不在店裡加健保是 0', () => {
    expect(OS.gradeOf([10, 20, 30], 20)).toBe(20);
    expect(OS.gradeOf([10, 20, 30], 21)).toBe(30);
    expect(OS.gradeOf([10, 20, 30], 99)).toBe(30);
    expect(ins(45067, '2026-12-01').g.li).toBe(45800);
    expect(ins(200000, '2026-12-01').g.li).toBe(45800);
    expect(ins(200000, '2026-12-01').g.pen).toBe(150000);
    const p = ins(22930, '2026-12-01', { part: true });
    expect(p.part).toBe(true);
    expect(p.g.li).toBe(23100);
    expect(p.g.occ).toBe(29500); // 職災、健保沒有部分工時級距
    expect(p.g.nhi).toBe(29500);
    expect(p.g.pen).toBe(23100); // 勞退照實際月薪
    expect(ins(31000, '2026-12-01', { part: true }).part).toBe(false);
    expect(ins(22930, '2026-12-01', { part: true, nhi: false }).er.nhi).toBe(0);
  });
  test('最低工資照日期換；還沒公布的年份用最近一年並標示', () => {
    expect(OS.minWage('2026-12-31')).toMatchObject({ h: 196, m: 29500, known: true });
    expect(OS.minWage('2027-01-01')).toMatchObject({ h: 205, m: 30900, known: true });
    expect(OS.minWage('2028-03-01')).toMatchObject({ h: 205, year: 2027, known: false });
    expect(OS.minWage('2025-03-01')).toMatchObject({ year: 2026, known: false });
  });
});

describe('加班費級距（勞基法第 24 條）', () => {
  const s = { wage: 200 };
  const sh = (d, s0, e0) => ({ d, s: s0 * 60, e: e0 * 60 });
  test('一天 12 小時：前 2 小時 × 0.34、再 2 小時 × 0.67', () => {
    const p = Sch.payOf(s, [sh(0, 8, 21)]); // 13 小時扣休息 1 小時 ＝ 12
    expect(p.hours).toBe(12);
    expect(p.ot).toBe(4);
    expect(p.ot1).toBe(2);
    expect(p.ot2).toBe(2);
    expect(p.otPay).toBeCloseTo(200 * (2 * 0.34 + 2 * 0.67));
    expect(p.pay).toBeCloseTo(12 * 200 + p.otPay);
  });
  test('每天 8 小時、一週 6 天：第 6 天是休息日上班，前 2 小時加給 1.34、之後 1.67（第 24 條第 2 項）', () => {
    const p = Sch.payOf(s, [0, 1, 2, 3, 4, 5].map((d) => sh(d, 9, 18)));
    expect(p.hours).toBe(48);
    expect(p).toMatchObject({ restD: 5, restH: 8, rest1: 2, rest2: 6, ot: 0, otAll: 8 });
    expect(p.restPay).toBeCloseTo(200 * (2 * 1.34 + 6 * 1.67));
    // 時薪人員：時薪已含休息日工資，休息日上班整段照 1⅓／1⅔ 給（勞動部問答）
    expect(p.pay).toBeCloseTo(40 * 200 + p.restPay);
    // 月薪人員：月薪之外另給休息日工資，金額一樣
    const m = Sch.payOf({ wage: 200, ft: true }, [0, 1, 2, 3, 4, 5].map((d) => sh(d, 9, 18)));
    expect(m.pay).toBeCloseTo(40 * 200 + p.restPay);
  });
  test('休息日只上 3 小時：照實際時數算（2 × 1.34 ＋ 1 × 1.67）；不算進每天 8 小時、每週 40 小時', () => {
    const p = Sch.payOf(s, [...[0, 1, 2, 3, 4].map((d) => sh(d, 9, 18)), sh(6, 11, 14)]);
    expect(p).toMatchObject({ restD: 6, restH: 3, rest1: 2, rest2: 1, ot: 0, offD: -1 });
    expect(p.restPay).toBeCloseTo(200 * (2 * 1.34 + 1 * 1.67));
  });
  test('7 天都上班：第 7 天是例假，工資加倍；勞基法檢查列違規', () => {
    const p = Sch.payOf(s, [0, 1, 2, 3, 4, 5, 6].map((d) => sh(d, 9, 18)));
    expect(p).toMatchObject({ restD: 5, offD: 6, offH: 8, otAll: 8 });
    expect(p.pay).toBeCloseTo(48 * 200 + p.restPay + 8 * 200);
  });
  test('沒加班就沒有加班費', () => {
    const p = Sch.payOf(s, [sh(0, 9, 18)]);
    expect([p.ot, p.ot1, p.ot2, p.otPay]).toEqual([0, 0, 0, 0]);
  });
});

describe('範例店：每月雇主負擔', () => {
  const st = copy(demo1);
  const D = L.derive(st, 'u1', TS1);
  test('月薪（估）＝近 4 週已發布的班，平均每週工時 × 時薪 × 52 ÷ 12', () => {
    const crew = L.crew(st).filter((s) => s.wage > 0);
    expect(crew.length).toBeGreaterThan(5);
    crew.forEach((s) => {
      const p = L.payEst(st, D.now, s.id);
      expect(p.n).toBe(4);
      expect(p.guess).toBe(false);
      p.weeks.forEach((w) => expect(L.dowOf(w.mon)).toBe(0));
      expect(p.weeks[p.weeks.length - 1].mon).toBe(L.addDays(L.monday(D.now.date), -7));
      expect(p.monthly).toBe(Math.round(p.wkH * s.wage * 52 / 12));
      if (!s.ft) expect(p.wkH).toBeLessThanOrEqual(s.cap);
    });
    expect(L.payEst(st, D.now, 'nobody')).toBeNull();
  });
  test('合計＝每個人加總；占月薪 15%–30%；兼職用部分工時級距、每週 12 小時以上才在店裡加健保', () => {
    const E = L.insEst(st, D.now);
    expect(E.year).toBe(2026);
    expect(E.rows.length).toBe(L.crew(st).filter((s) => s.wage > 0).length);
    expect(E.total).toBe(sum(E.rows, (r) => r.ins.total));
    expect(E.total).toBe(sum(L.INS_KEYS, (k) => E.er[k]));
    expect(E.rate).toBeGreaterThan(0.15);
    expect(E.rate).toBeLessThan(0.3);
    E.rows.slice(1).forEach((r, i) => expect(E.rows[i].ins.total).toBeGreaterThanOrEqual(r.ins.total));
    E.rows.forEach((r) => {
      expect(r.ins.part).toBe(!r.ft && r.monthly < 29500);
      expect(r.nhiNeed).toBe(r.ft || r.wkH >= 12);
      expect(r.ins.er.nhi > 0).toBe(r.nhiNeed);
    });
  });
  test('明年 1 月 1 日起：費率 12%、最低一級 30,900，同樣的人和工時要多付', () => {
    const N = L.insNext(st, D.now);
    expect(N.date).toBe('2027-01-01');
    expect(N.next.year).toBe(2027);
    expect(N.diff).toBe(N.next.total - N.cur.total);
    expect(N.diff).toBeGreaterThan(0);
    // 2027 年的數字公布以前（假設 2028 年還沒有），不給
    expect(L.insNext(st, { ...D.now, date: '2027-06-01', dow: L.dowOf('2027-06-01') })).toBeNull();
  });
  test('換一個人的時薪：快取跟著資料版本更新', () => {
    const s2 = copy(demo1);
    const D2 = L.derive(s2, 'u1', TS1);
    const a = L.insEst(s2, D2.now).total;
    setWage(s2, 'u2', 400, TS1);
    const D3 = L.derive(s2, 'u1', TS1);
    expect(L.insEst(s2, D3.now).total).toBeGreaterThan(a);
  });
});

describe('最低工資提醒', () => {
  test('12/8：沒有人低於 196；1/1 起 205，列出要調的人和每月多付', () => {
    const st = copy(demo1);
    const D = L.derive(st, 'u1', TS1);
    const W = L.minWageChk(st, D.now);
    expect(W.cur.h).toBe(196);
    expect(W.below).toEqual([]);
    expect(W.next.date).toBe('2027-01-01');
    expect(W.next.days).toBe(24);
    expect(W.next.h).toBe(205);
    const low = L.crew(st).filter((s) => s.wage > 0 && s.wage < 205).map((s) => s.id).sort();
    expect(W.next.rows.map((r) => r.sid).sort()).toEqual(low);
    expect(low.length).toBeGreaterThan(0);
    W.next.rows.forEach((r) => {
      expect(r.m2).toBe(Math.round(r.wkH * 205 * 52 / 12));
      expect(r.pay).toBe(r.m2 - r.m1);
      expect(r.pay).toBeGreaterThan(0);
      expect(r.ins).toBeGreaterThanOrEqual(0);
    });
    expect(W.next.extra).toBe(sum(W.next.rows, (r) => r.pay + r.ins));
    const al = D.alerts.filter((a) => a.why && a.why[0] === 'minWage');
    expect(al.length).toBe(1);
    expect(al[0].lvl).toBe('mid');
    expect(al[0].text).toContain('205');
    expect(al[0].sub).toContain(OS.money(W.next.extra));
    // 員工看不到
    expect(L.derive(st, 'u7', TS1).alerts.some((a) => a.why && a.why[0] === 'minWage')).toBe(false);
  });
  test('離 1/1 超過 45 天不提醒', () => {
    const st = L.demo.seed(at('2026-11-10', 12 * 60));
    const D = L.derive(st, 'u1', at('2026-11-10', 12 * 60));
    expect(L.minWageChk(st, D.now).next).toBeNull();
    expect(D.alerts.some((a) => a.why && a.why[0] === 'minWage')).toBe(false);
  });
  test('1/12：範例店已經調到 205；還是 196 的人要馬上調（緊急）', () => {
    const st = copy(demo2);
    const D = L.derive(st, 'u1', TS2);
    expect(L.crew(st).filter((s) => s.wage > 0).every((s) => s.wage >= 205)).toBe(true);
    expect(L.minWageChk(st, D.now).below).toEqual([]);
    expect(D.alerts.some((a) => a.why && a.why[0] === 'minWage')).toBe(false);
    setWage(st, 'u7', 196, TS2);
    const D2 = L.derive(st, 'u1', TS2);
    const W = L.minWageChk(st, D2.now);
    expect(W.below.map((x) => x.sid)).toEqual(['u7']);
    const al = D2.alerts.find((a) => a.why && a.why[0] === 'minWage');
    expect(al.lvl).toBe('high');
    expect(al.text).toContain('205');
  });
  test('新增員工的預設時薪不低於當天的最低工資', () => {
    expect(L.hireWage(copy(demo1), '2026-12-08')).toBeGreaterThanOrEqual(196);
    expect(L.hireWage(copy(demo1), '2027-01-05')).toBeGreaterThanOrEqual(205);
  });
});

describe('數字說明與建議', () => {
  const st = copy(demo1);
  const D = L.derive(st, 'u1', TS1);
  test('每個人、全店、明年、最低工資的說明都算得出來', () => {
    const E = L.insEst(st, D.now);
    E.rows.forEach((r) => {
      const n = L.why(st, D, 'insP', r.sid);
      expect(n.value).toBe(OS.money(r.ins.total));
      lineTexts(n).forEach((t) => expect(t).not.toMatch(bad));
      expect(n.calc.join('\n')).toContain(OS.money(r.monthly));
      const n2 = L.why(st, D, 'insP', `${r.sid}|2027-01-01`);
      expect(n2.title).toContain('2027');
      lineTexts(n2).forEach((t) => expect(t).not.toMatch(bad));
    });
    const m = L.why(st, D, 'insM', '');
    expect(m.value).toBe(OS.money(E.total));
    expect(m.from.length).toBe(E.rows.length);
    expect(m.calc.join('\n')).toContain('2027 年 1 月 1 日起');
    expect(m.calc.join('\n')).toContain('固定成本填的勞健保');
    lineTexts(m).forEach((t) => expect(t).not.toMatch(bad));
    const m2 = L.why(st, D, 'insM', '2027-01-01');
    expect(m2.value).toBe(OS.money(L.insNext(st, D.now).next.total));
    const w = L.why(st, D, 'minWage', '');
    expect(w.value).toContain('205');
    lineTexts(w).forEach((t) => expect(t).not.toMatch(bad));
    // 店長看不到固定成本
    const Dm = L.derive(st, 'u2', TS1);
    const mm = L.why(st, Dm, 'insM', '');
    expect(mm.calc.join('\n')).not.toContain('固定成本填的');
    expect(mm.to.some((r) => r.k === 'fixedM')).toBe(false);
    // 員工看不到
    expect(L.why(st, L.derive(st, 'u7', TS1), 'insM', '')).toBeNull();
  });
  test('固定成本的說明附上估算；建議指出勞健保填少了', () => {
    const f = L.why(st, D, 'fixedM', '');
    expect(f.calc.join('\n')).toContain(OS.money(L.insEst(st, D.now).total));
    const a = D.advice.find((x) => x.id === 'ins:2026-12');
    expect(a.lvl).toBe('high');
    expect(a.title).toContain('NT$21,000');
    expect(a.go).toMatchObject({ act: 'why', k: 'insM' });
    expect(L.derive(st, 'u2', TS1).advice.some((x) => x.id.startsWith('ins:'))).toBe(false);
    // 改成照估算填，就不再提醒
    const s2 = copy(demo1);
    const E = L.insEst(s2, L.derive(s2, 'u1', TS1).now);
    const fixed = s2.fin.fixed.map((x) => (/勞健保/.test(x.name) ? { ...x, amt: E.total } : x));
    L.act(s2, 'finSet', { fixed }, 'u1', TS1);
    expect(L.derive(s2, 'u1', TS1).advice.some((x) => x.id.startsWith('ins:'))).toBe(false);
  });
});
