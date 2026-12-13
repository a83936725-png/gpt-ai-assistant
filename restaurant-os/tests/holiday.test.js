/* 國定假日（engine.js 的 OS.HOLI）：日期、期限順延、班表和打卡的薪資加倍、預估跳過假日並學假日係數、
   行事曆標假日和順延、數字說明。全部只跑規則，不連網路。 */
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
const bad = /NaN|undefined|Infinity|\[object/;
const dow = (date) => L.dowOf(date);
// 12/22（二）：本週有 12/25 行憲紀念日；1/12（二）：過去有 12/25、1/1 兩個假日的日結
const TS1 = at('2026-12-22', 12 * 60 + 15);
const TS2 = at('2027-01-12', 12 * 60 + 15);
const demo1 = L.demo.seed(TS1);
const demo2 = L.demo.seed(TS2);
const copy = (x) => JSON.parse(JSON.stringify(x));

describe('國定假日的日期', () => {
  test('2026、2027 年各 16 天國定假日（勞工放假日），補假都在平日、原本那天都是週末', () => {
    ['2026', '2027'].forEach((y) => {
      const pay = Object.keys(OS.HOLI).filter((d) => d.startsWith(y) && OS.holiPay(d));
      expect(pay.length).toBe(16);
    });
    Object.entries(OS.HOLI).forEach(([d, h]) => {
      expect(L.isDate(d)).toBe(true);
      expect(h[0].length).toBeGreaterThan(1);
      if (h[1]) {
        expect(dow(d)).toBeLessThan(5);
        expect(dow(h[1])).toBeGreaterThanOrEqual(5);
        expect(OS.holiPay(h[1])).toBe(true); // 補的是一個真的國定假日
      }
    });
  });

  test('照人事總處的日曆表：2026 春節 2/14–2/22 連 9 天、2027 春節 2/4–2/10、光復節和行憲紀念日', () => {
    for (let d = '2026-02-14'; d <= '2026-02-22'; d = L.addDays(d, 1)) expect(OS.offDay(d)).toBe(true);
    expect(OS.offDay('2026-02-23')).toBe(false);
    for (let d = '2027-02-04'; d <= '2027-02-10'; d = L.addDays(d, 1)) expect(OS.HOLI[d]).toBeTruthy();
    expect(OS.holiOf('2026-10-25')).toMatchObject({ name: '光復節', pay: true });
    expect(OS.holiOf('2026-10-26')).toMatchObject({ name: '光復節補假', obs: '2026-10-25', pay: false });
    expect(OS.holiOf('2026-12-25')).toMatchObject({ name: '行憲紀念日', pay: true });
    expect(OS.holiOf('2027-12-31')).toMatchObject({ obs: '2028-01-01', pay: false }); // 2028 元旦碰到週六
    expect(OS.holiOf('2026-12-24')).toBe(null);
    // 沒有補班日：所有假日都不是「要上班的週六」
    expect(Object.keys(OS.HOLI).every((d) => OS.offDay(d))).toBe(true);
    // 2028 年還沒公布
    expect(OS.holiKnown('2027-06-01')).toBe(true);
    expect(OS.holiKnown('2028-03-01')).toBe(false);
  });

  test('期限順延（行政程序法第 48 條）：週六延到週一、週日和國定假日延到下一個上班日、連假延到連假後', () => {
    expect(OS.dueShift('2026-12-10')).toBe('2026-12-10'); // 平日不動
    expect(OS.dueShift('2026-12-12')).toBe('2026-12-14'); // 週六 → 週一
    expect(OS.dueShift('2027-01-10')).toBe('2027-01-11'); // 週日
    expect(OS.dueShift('2027-01-31')).toBe('2027-02-01');
    expect(OS.dueShift('2027-02-10')).toBe('2027-02-11'); // 春節補假
    expect(OS.dueShift('2026-02-14')).toBe('2026-02-23'); // 春節連假
    expect(OS.dueShift('2026-10-10')).toBe('2026-10-12'); // 國慶日週六 → 週日 → 週一
    expect(OS.dueShift('2026-12-25')).toBe('2026-12-28'); // 週五國定假日 → 下週一
  });
});

describe('薪資：國定假日上班工資加倍', () => {
  const W = { wage: 200 };
  const sh = (d, s, e) => ({ d, s, e });
  const five = [0, 1, 2, 3, 4].map((d) => sh(d, 600, 1110)); // 每天 8.5 小時、扣休息 8 小時

  test('8 小時內多給一倍；這些時數不算進一週 40 小時；超過 8 小時的照加班', () => {
    // 週一到週六都上班：週六是第 6 個上班日＝休息日上班
    const rest = 200 * (2 * 1.34 + 6 * 1.67);
    const p0 = Sch.payOf(W, [...five, sh(5, 600, 1110)]);
    expect(p0).toMatchObject({ hours: 48, ot: 0, holH: 0, restH: 8 });
    expect(p0.pay).toBeCloseTo(40 * 200 + rest);
    const hol = [false, false, false, false, true, false, false];
    const p1 = Sch.payOf(W, [...five, sh(5, 600, 1110)], hol);
    expect(p1).toMatchObject({ hours: 48, ot: 0, holH: 8, restH: 8 });
    expect(p1.pay).toBeCloseTo(40 * 200 + 8 * 200 + rest);
    // 國定假日只上 4 天班（週一到週四＋週五國定假日）：沒有休息日上班
    const p3 = Sch.payOf(W, [...five.slice(0, 3), sh(4, 600, 1110)], hol);
    expect(p3).toMatchObject({ holH: 8, restH: 0 });
    expect(p3.pay).toBe(32 * 200 + 8 * 200);
    // 國定假日排 10.5 小時（有薪 9.5）：加倍 8 小時，多的 1.5 小時算加班
    const p2 = Sch.payOf(W, [sh(4, 600, 1230)], hol);
    expect(p2).toMatchObject({ hours: 9.5, holH: 8, ot: 1.5 });
    expect(p2.pay).toBeCloseTo(9.5 * 200 + 8 * 200 + 1.5 * 200 * 0.34);
    // 沒有傳假日：跟以前一樣
    expect(Sch.payOf(W, five).pay).toBe(40 * 200);
  });

  test('班表：有 12/25 的那週，人力成本多出那天的加倍；數字說明寫得出算式', () => {
    const st = copy(demo1);
    const D = L.derive(st, 'u1', TS1);
    expect(D.dates[0]).toContain('2026-12-25');
    expect(Sch.holOf(D.v, 0)).toEqual([false, false, false, false, true, false, false]);
    expect(Sch.holOf(D.v, 1)).toEqual([false, false, false, false, true, false, false]); // 1/1 元旦也是週五
    const Lw = Sch.law(D.v, 0);
    const C = L.holiCost(st, '2026-12-25');
    expect(C.ppl.length).toBeGreaterThan(2);
    const holSum = OS.sum(Object.entries(Lw.per), ([sid, p]) => p.holH * L.staffOf(st, sid).wage);
    expect(holSum).toBeCloseTo(C.extra);
    expect(Sch.stats(D.v, 0).cost).toBeCloseTo(OS.sum(Object.values(Lw.per), (p) => p.pay));
    const y = L.why(st, D, 'wkCost', 0);
    expect(y.calc.join('\n')).toMatch(/國定假日加倍 [\d.]+ 小時/);
    expect(y.calc.join('\n')).toMatch(/12\/25（五）是行憲紀念日/);
    expect(y.why.join('')).toMatch(/勞基法第 39 條/);
    expect(JSON.stringify(y)).not.toMatch(bad);
    const sid = C.ppl[0].sid;
    const ws = L.why(st, D, 'wkStaff', `${sid}|0`);
    expect(ws.calc.join('\n')).toMatch(/行憲紀念日，國定假日加倍/);
  });

  test('打卡：12/25 上班的人力成本是有薪工時再加 8 小時內的一倍', () => {
    const st = copy(demo2);
    const D = L.derive(st, 'u1', TS2);
    const xs = st.att.filter((a) => a.date === '2026-12-25' && a.out != null);
    expect(xs.length).toBeGreaterThan(2);
    xs.forEach((a) => {
      const s = L.staffOf(st, a.sid);
      const h = OS.workH({ s: 0, e: L.workMin(a, D.now) });
      expect(L.attCost(st, a, D.now)).toBeCloseTo((h + Math.min(8, h)) * s.wage);
      expect(L.why(st, D, 'attRec', a.id).calc.join('\n')).toMatch(/國定假日加倍/);
    });
    // 平常日子不加倍
    const n = st.att.find((a) => a.date === '2026-12-24' && a.out != null);
    const s = L.staffOf(st, n.sid);
    expect(L.attCost(st, n, D.now)).toBeCloseTo(OS.workH({ s: 0, e: L.workMin(n, D.now) }) * s.wage);
  });
});

describe('預估：假日不當平常的參考，假日用過去假日的日結學係數', () => {
  test('平常的週五跳過 12/25、1/1；數字說明列出跳過的日子', () => {
    const st = copy(demo2);
    const f = L.dayForecast(st, '2027-01-15');
    expect(f.skip).toEqual(['2027-01-01', '2026-12-25']);
    expect(f.hist.every((x) => !OS.HOLI[x.date])).toBe(true);
    expect(f.holi).toBeUndefined();
    const D = L.derive(st, 'u1', TS2);
    expect(L.why(st, D, 'fc', '2027-01-15').calc.join('\n')).toMatch(/跳過國定假日：1\/1 元旦、12\/25 行憲紀念日/);
  });

  test('除夕：過去兩個假日的「實際 ÷ 平常」平均當係數（範例店在商圈，假日少一些）', () => {
    const st = copy(demo2);
    const f = L.dayForecast(st, '2027-02-05');
    expect(f.holi.name).toBe('除夕');
    expect(f.holi.past.map((x) => x.date)).toEqual(['2027-01-01', '2026-12-25']);
    const r = OS.sum(f.holi.past, (x) => x.orders / x.norm) / 2;
    expect(f.holi.f).toBeCloseTo(Math.round(r * 100) / 100);
    expect(f.holi.f).toBeGreaterThan(0.6);
    expect(f.holi.f).toBeLessThan(1);
    expect(f.n).toBe(Math.round(f.holi.n0 * f.holi.f));
    const D = L.derive(st, 'u1', TS2);
    const y = L.why(st, D, 'fc', '2027-02-05');
    expect(y.calc.join('\n')).toMatch(/假日係數 0\.\d+（平均；假日少 \d+%）/);
    expect(y.from.some((x) => x.a === '2026-12-25')).toBe(true);
    expect(JSON.stringify(y)).not.toMatch(bad);
  });

  test('第一次遇到假日（之前沒有假日的日結）：先照平常估，提醒店長自己調', () => {
    const st = copy(demo1);
    const f = L.dayForecast(st, '2026-12-25');
    expect(f.holi).toMatchObject({ name: '行憲紀念日', f: null });
    expect(f.n).toBe(f.holi.n0);
    const D = L.derive(st, 'u1', TS1);
    expect(L.why(st, D, 'fc', '2026-12-25').why.join('')).toMatch(/第一次遇到假日先照平常估/);
  });
});

describe('行事曆：標假日、法定期限順延', () => {
  test('月曆每天帶假日；這個月的假日列表；2028 年還沒公布', () => {
    const st = copy(demo1);
    const D = L.derive(st, 'u1', TS1);
    const M = L.cal(st, D, '2026-12');
    expect(M.holi.map((h) => h.date)).toEqual(['2026-12-25']);
    expect(M.days.find((d) => d.date === '2026-12-25').holi.name).toBe('行憲紀念日');
    expect(M.known).toBe(true);
    expect(L.cal(st, D, '2027-02').holi.map((h) => h.date)).toEqual(['2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-28']);
    // 前後 12 個月都看得到：2027-12 有資料
    expect(L.cal(st, D, '2027-12').known).toBe(true);
  });

  test('法定期限碰到週日、補假：寫「順延到哪天」；店裡自己排的事不順延', () => {
    const st = copy(demo1);
    const D = L.derive(st, 'u1', TS1);
    const J = L.cal(st, D, '2027-01').ev.filter((x) => x.kind === 'rt');
    const wht = J.find((x) => x.rt === 'mo-wht');
    expect(wht).toMatchObject({ date: '2027-01-10', due: '2027-01-11' });
    expect(wht.sub).toMatch(/遇週日順延到 1\/11（一）/);
    expect(J.find((x) => x.rt === 'y-wh')).toMatchObject({ date: '2027-01-31', due: '2027-02-01' });
    const F = L.cal(st, D, '2027-02').ev.filter((x) => x.kind === 'rt');
    expect(F.find((x) => x.rt === 'y-whs')).toMatchObject({ date: '2027-02-10', due: '2027-02-11' });
    expect(F.find((x) => x.rt === 'y-whs').sub).toMatch(/遇春節補假順延/);
    // 不是法定期限的不動（12/20 週日的預算、1/1 元旦的最低工資檢查）
    expect(L.cal(st, D, '2026-12').ev.find((x) => x.rt === 'y-budget')).toMatchObject({ date: '2026-12-20', due: '2026-12-20' });
    expect(J.find((x) => x.rt === 'y-wage').due).toBe('2027-01-01');
    // 打勾照原本那天
    expect(L.calRtOn(L.calRtOf('mo-wht').r, '2027-01-10')).toBe(true);
    // 數字說明：寫這次延到哪天
    const y = L.why(st, D, 'cal', wht.id);
    expect(y.why.join('')).toMatch(/行政程序法第 48 條.*這次 1\/10 是週日，最後一天是 1\/11（一）/);
    expect(L.why(st, D, 'cal', 'rt||y-budget').why.join('')).toMatch(/店裡自己排的固定時間/);
  });

  test('順延後的期限還沒過的不算逾期：1/11 早上 1/10 的扣繳不算過期，1/12 才算', () => {
    const st = copy(demo2);
    const d11 = L.derive(st, 'u1', at('2027-01-11', 9 * 60));
    delete st.calDone['mo-wht|2027-01-10'];
    const late11 = L.calSum(st, d11).late.map((x) => x.rt);
    expect(late11).not.toContain('mo-wht');
    const d12 = L.derive(st, 'u1', at('2027-01-12', 9 * 60));
    expect(L.calSum(st, d12).late.map((x) => x.rt)).toContain('mo-wht');
    expect(L.calRange(st, d11, '2027-01-10', '2027-01-10').find((x) => x.rt === 'mo-wht').lvl).toBe('');
  });

  test('手機行事曆檔：法定期限的說明寫遇假日順延', () => {
    const st = copy(demo1);
    const D = L.derive(st, 'u1', TS1);
    const text = L.ics(st, D).text.replace(/\r\n /g, '');
    const block = text.split('BEGIN:VEVENT').find((b) => b.includes('UID:rt-mo-wht@'));
    expect(block).toMatch(/行政程序法第 48 條/);
    expect(text.split('BEGIN:VEVENT').find((b) => b.includes('UID:rt-wk-num@'))).not.toMatch(/行政程序法/);
  });

  test('接下來 3 週的假日（今天頁的提醒）', () => {
    expect(L.holiNext('2026-12-08', L.HOLI_AHEAD).map((h) => h.date)).toEqual(['2026-12-25']);
    expect(L.holiNext('2026-12-22', L.HOLI_AHEAD).map((h) => h.date)).toEqual(['2026-12-25', '2027-01-01']);
    expect(L.holiNext('2026-11-10', L.HOLI_AHEAD)).toEqual([]);
  });
});

describe('數字說明：國定假日', () => {
  test('店長：那天排了誰、各多付多少、合計；連到人力成本和預估', () => {
    const st = copy(demo1);
    const D = L.derive(st, 'u2', TS1);
    const y = L.why(st, D, 'holi', '2026-12-25');
    const C = L.holiCost(st, '2026-12-25');
    expect(y.title).toBe('國定假日：行憲紀念日');
    expect(y.calc.join('\n')).toMatch(new RegExp(`排了 ${C.ppl.length} 人`));
    expect(y.calc.join('\n')).toContain(`這天國定假日多付 ${OS.money(C.extra)}`);
    expect(y.to.map((x) => x.k)).toEqual(['wkCost', 'fc']);
    expect(y.why.join('')).toMatch(/勞基法第 37 條.*第 39 條/);
    expect(y.why.join('')).toMatch(/時薪人員/);
    expect(JSON.stringify(y)).not.toMatch(bad);
  });

  test('員工：只看自己的班和加倍，看不到別人；補假說明公家機關放假、民間照約定', () => {
    const st = copy(demo1);
    const C = L.holiCost(st, '2026-12-25');
    const p = C.ppl.find((x) => L.staffOf(st, x.sid).role === 'staff');
    const D = L.derive(st, p.sid, TS1);
    const y = L.why(st, D, 'holi', '2026-12-25');
    const txt = y.calc.join('\n');
    expect(txt).toMatch(/你這天的班 .*工資加倍/);
    C.ppl.filter((x) => x.sid !== p.sid).forEach((x) => expect(txt).not.toContain(L.staffOf(st, x.sid).name));
    expect(y.why.join('')).not.toMatch(/時薪人員/);
    expect(y.to.map((x) => x.k)).toEqual(['myWeek']);
    const o = L.why(st, D, 'holi', '2027-02-10');
    expect(o.title).toBe('補假：春節補假');
    expect(o.calc.join('\n')).toMatch(/2\/7（日）是春節（初二），碰到週末/);
    expect(o.calc.join('\n')).not.toMatch(/期限順延/); // 員工沒有固定事項
    expect(o.why.join('')).toMatch(/系統不會自動把這天算加倍/);
    expect(L.why(st, D, 'holi', '2026-12-24')).toBe(null);
  });

  test('老闆：補假那天讓哪些法定期限順延', () => {
    const st = copy(demo1);
    const D = L.derive(st, 'u1', TS1);
    const y = L.why(st, D, 'holi', '2027-02-10');
    expect(y.calc.join('\n')).toMatch(/期限順延：繳扣繳稅款.* 2\/10 → 2\/11（四）/);
    expect(y.calc.join('\n')).toMatch(/期限順延：寄扣繳憑單給員工 2\/10 → 2\/11（四）/);
  });
});
