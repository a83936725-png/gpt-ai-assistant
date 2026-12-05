/* 勞基法估算（簡化版）：連續上班跨週檢查、加班費分段、基本工資提醒。 */
import { describe, expect, test } from '@jest/globals';
import { loadEngine } from '../../restaurant-api/index.js';

const OS = loadEngine();
const L = OS.live;
const Sch = OS.sched;
// 2026-12-03（四）10:00 台北；本週一 11/30，下週一 12/7
const T0 = Date.parse('2026-12-03T10:00:00+08:00');
const now = L.clock(T0);

function store() {
  const st = L.create({
    store: '測試店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'y',
  }, T0);
  st.staff.forEach((s) => { s.pinTemp = false; });
  return st;
}
const crew = (st) => L.crew(st);
let n = 0;
// 從 from 開始連續 days 天，每天 10:00–15:00（有薪 4.5 小時）
function streak(st, sid, from, days, s = 600, e = 900) {
  for (let i = 0; i < days; i += 1) { n += 1; st.shifts.push({ id: `t${n}`, sid, date: L.addDays(from, i), s, e }); }
}
const law = (st, w) => Sch.law(L.view(st, now, 'u1'), w);
const runs = (st, w, sid) => law(st, w).issues.filter((x) => x.sid === sid && /連續上班/.test(x.rule));

describe('連續上班：跨週一起算，最多連續 6 天（第 36 條：每 7 天至少 1 天例假）', () => {
  test('本週二到下週六連續 12 天：以前兩週各 6 天都沒抓到，現在下週一（第 7 天）就標違規', () => {
    const st = store();
    const sid = crew(st)[2].id;
    streak(st, sid, '2026-12-01', 12);
    expect(runs(st, 0, sid)).toHaveLength(0); // 本週只有 6 天，還沒到第 7 天
    const bad = runs(st, 1, sid);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ lvl: 'bad', d: 0 });
    expect(bad[0].text).toMatch(/12 天/);
  });

  test('上週四到本週三連續 7 天：上週的班也算', () => {
    const st = store();
    const sid = crew(st)[3].id;
    streak(st, sid, '2026-11-26', 7);
    const bad = runs(st, 0, sid);
    expect(bad).toHaveLength(1);
    expect(bad[0].d).toBe(2);
  });

  test('連續 6 天、休 1 天、再 6 天：沒有違規', () => {
    const st = store();
    const sid = crew(st)[4].id;
    streak(st, sid, '2026-12-01', 6);
    streak(st, sid, '2026-12-08', 6);
    expect(runs(st, 0, sid)).toHaveLength(0);
    expect(runs(st, 1, sid)).toHaveLength(0);
  });

  test('AI 排下週：本週二到週日都上班的人，下週一不會再排（不會連續 7 天）', () => {
    const st = store();
    crew(st).forEach((s) => streak(st, s.id, '2026-12-01', 6, 660, 960));
    st.pub['2026-11-30'] = true;
    L.act(st, 'autoSchedule', { w: 1 }, 'u1', T0);
    expect(st.shifts.filter((x) => x.date === '2026-12-07')).toHaveLength(0);
    crew(st).forEach((s) => expect(runs(st, 1, s.id)).toHaveLength(0));
    expect(st.shifts.filter((x) => x.date > '2026-12-07').length).toBeGreaterThan(10); // 其他天照排
  });
});

describe('加班費：每天加班前 2 小時 ×1.34、第 3–4 小時 ×1.67', () => {
  test('一天 12 小時：加班 4 小時＝2×0.34＋2×0.67', () => {
    const st = store();
    const s = crew(st)[2];
    n += 1;
    st.shifts.push({ id: `t${n}`, sid: s.id, date: '2026-12-09', s: 480, e: 1260 }); // 08:00–21:00，扣休息 1 小時＝12 小時
    const p = law(st, 1).per[s.id];
    expect(p.hours).toBe(12);
    expect(p.ot).toBe(4);
    expect(p.otPay).toBeCloseTo((2 * 0.34 + 2 * 0.67) * s.wage, 6);
    expect(p.pay).toBeCloseTo(12 * s.wage + (2 * 0.34 + 2 * 0.67) * s.wage, 6);
    const warn = law(st, 1).issues.find((x) => x.sid === s.id && x.rule === '有加班');
    expect(warn.text).toMatch(/1\.67/);
  });

  test('一天 10 小時：加班 2 小時都是 ×1.34', () => {
    const st = store();
    const s = crew(st)[3];
    n += 1;
    st.shifts.push({ id: `t${n}`, sid: s.id, date: '2026-12-09', s: 600, e: 1260 }); // 11 小時扣 1 小時＝10 小時
    const p = law(st, 1).per[s.id];
    expect(p.ot).toBe(2);
    expect(p.otPay).toBeCloseTo(2 * 0.34 * s.wage, 6);
  });

  test('一週 6 天各 8 小時：第 6 天的 8 小時是加班，前 2 小時 ×1.34、其餘 ×1.67', () => {
    const st = store();
    const s = crew(st)[4];
    streak(st, s.id, '2026-12-07', 6, 540, 1080); // 09:00–18:00，扣 1 小時＝8 小時
    const p = law(st, 1).per[s.id];
    expect(p.hours).toBe(48);
    expect(p.ot).toBe(8);
    expect(p.otPay).toBeCloseTo((2 * 0.34 + 6 * 0.67) * s.wage, 6);
  });
});

describe('基本工資：時薪低於 2026 年 NT$196 時提醒（不擋）', () => {
  test('新增或修改時薪 180：照存，但訊息和紀錄都提醒', () => {
    const st = store();
    expect(L.MIN_WAGE).toBe(196);
    const msg = L.act(st, 'staffSave', {
      name: '低薪新人', title: '外場兼職', role: 'staff', area: 'floor', wage: 180, ft: false, cap: 20, pinHash: 'h',
    }, 'u1', T0);
    expect(msg).toMatch(/基本工資/);
    const s = st.staff.find((x) => x.name === '低薪新人');
    expect(s.wage).toBe(180);
    expect(st.log[0].chain.join('')).toMatch(/基本工資/);
    const ok = L.act(st, 'staffSave', {
      id: s.id, name: s.name, title: s.title, role: 'staff', area: 'floor', wage: 196, ft: false, cap: 20,
    }, 'u1', T0);
    expect(ok).not.toMatch(/基本工資/);
    expect(L.act(st, 'staffSave', {
      id: s.id, name: s.name, title: s.title, role: 'staff', area: 'floor', wage: 150, ft: false, cap: 20,
    }, 'u1', T0)).toMatch(/基本工資/);
  });
});
