/* 員工拿到的資料（L.visible）：看不到成本、營收目標、別人的打卡時間和跟自己無關的換班；
   「今天誰在班」只有名字。店長、老闆照樣看得到全部。用試用模式的範例店（4 週的資料）跑。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const L = ctx.OS.live;
const TS = L.demo.at('2026-12-08', 18 * 60 + 30); // 週二晚上：5 個人在班
const st = L.demo.seed(TS);
const staffIds = st.staff.filter((s) => s.active && s.role === 'staff').map((s) => s.id);
const mgrId = st.staff.find((s) => s.active && s.role === 'manager').id;
const today = L.clock(TS).date;
// 找一個今天有在班（打了上班卡還沒下班）的同事，和另一位員工
const onNow = st.att.filter((a) => a.date === today && a.out == null).map((a) => a.sid);

describe('員工看得到的資料', () => {
  test('範例店這時候有好幾個人在班（測試的前提）', () => {
    expect(onNow.length).toBeGreaterThan(1);
  });

  const me = staffIds.find((id) => onNow.includes(id)) || staffIds[0];
  const out = L.visible(st, me, TS);

  test('食材單價、盤點損耗金額、每日營收目標都拿不到', () => {
    expect(st.ing.some((i) => i.cost > 0)).toBe(true);
    expect(out.ing.every((i) => i.cost === 0)).toBe(true);
    expect(out.counts.every((c) => c.lossCost === undefined)).toBe(true);
    expect(st.store.target).toBeGreaterThan(0);
    expect(out.store.target).toBe(0);
  });

  test('打卡只給自己的；別人只給今天誰在班的名字', () => {
    expect(st.att.some((a) => a.sid !== me)).toBe(true);
    expect(out.att.every((a) => a.sid === me)).toBe(true);
    const others = [...new Set(onNow.filter((sid) => sid !== me))];
    expect(out.duty.slice().sort()).toEqual(others.slice().sort());
    const D = L.derive(out, me, TS);
    expect(D.onDuty.map((a) => a.sid).sort()).toEqual([...new Set(onNow)].sort());
    expect(D.onDuty.filter((a) => a.sid !== me).every((a) => a.duty && a.in === undefined)).toBe(true);
    expect(D.late).toEqual([]);
  });

  test('換班只給跟自己有關的', () => {
    const x = JSON.parse(JSON.stringify(st));
    const [a, b, c] = staffIds;
    x.swaps.push({ id: 'swX', shift: 'nope', from: b, to: c, why: '私事', st: 'pending', at: today });
    x.swaps.push({ id: 'swY', shift: 'nope', from: b, to: a, why: '看醫生', st: 'pending', at: today });
    const v = L.visible(x, a, TS);
    expect(v.swaps.map((w) => w.id)).toContain('swY');
    expect(v.swaps.map((w) => w.id)).not.toContain('swX');
  });

  test('今天頁的數字說明（在班名單）對員工只列名字，沒有時間、NaN、undefined', () => {
    const D = L.derive(out, me, TS);
    const w = L.why(out, D, 'onDuty', '');
    const text = JSON.stringify(w);
    expect(text).not.toMatch(/NaN|undefined/);
    const others = D.onDuty.filter((a) => a.sid !== me).map((a) => st.staff.find((s) => s.id === a.sid).name);
    others.forEach((n) => { expect(text).toContain(n); expect(text).not.toMatch(new RegExp(`${n}（\\d`)); });
  });

  test('店長看得到全部：成本、目標、每個人的打卡和換班', () => {
    const m = L.visible(st, mgrId, TS);
    expect(m.ing.some((i) => i.cost > 0)).toBe(true);
    expect(m.store.target).toBe(st.store.target);
    expect(m.att.length).toBe(st.att.length);
    expect(m.duty).toBeUndefined();
    const D = L.derive(m, mgrId, TS);
    expect(D.onDuty.every((a) => !a.duty && a.in != null)).toBe(true);
  });
});
