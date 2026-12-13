/* 法規與申報（live-law.js）：出勤紀錄保存 5 年（勞基法第 30 條）、員工下載自己的出勤紀錄。
   全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const at = (date, min) => L.demo.at(date, min);
const TS = at('2026-12-08', 12 * 60 + 15);
const demo = L.demo.seed(TS);
const copy = (x) => JSON.parse(JSON.stringify(x));

describe('出勤紀錄保存 5 年（勞基法第 30 條第 5 項）', () => {
  test('超過畫面保留天數的打卡整理到每月紀錄，不是刪掉；5 年後才刪', () => {
    const st = copy(demo);
    const before = st.att.filter((x) => x.sid === 'u3' && x.out != null).length;
    L.prune(st, L.clock(at('2027-06-30', 600)));
    expect(st.att.length).toBe(0);
    const rows = L.attRows(st, 'u3', '2026-01-01', '2026-12-31').filter((r) => !r.leave);
    expect(rows.length).toBe(st.attArc.u3['2026-11'].length + st.attArc.u3['2026-12'].length);
    expect(rows.filter((r) => r.out != null).length).toBe(before);
    // 同一天照上班時間排
    rows.forEach((r, i) => { if (i && rows[i - 1].date === r.date) expect(rows[i - 1].in).toBeLessThan(r.in); });
    L.prune(st, L.clock(at('2031-11-30', 600)));
    expect(Object.keys(st.attArc.u3)).toEqual(['2026-11', '2026-12']);
    L.prune(st, L.clock(at('2032-01-02', 600)));
    expect(Object.keys(st.attArc.u3)).toEqual([]);
  });

  test('出勤紀錄下載：每天上下班到分鐘、有薪工時、補登註記；員工只拿得到自己的', () => {
    const st = copy(demo);
    const x = st.att.find((a) => a.sid === 'u3' && a.out != null);
    x.fixedBy = 'u2';
    L.prune(st, L.clock(at('2027-06-30', 600)));
    const csv = L.attCsv(st, 'u3', '2026-11-01', '2026-12-31');
    const lines = csv.trim().split('\n');
    expect(lines[0].replace('﻿', '')).toBe('姓名,日期,星期,上班,下班,有薪工時,請假,備註');
    expect(lines.some((l) => l.startsWith(`林志豪,${x.date},`) && l.endsWith('店長補登'))).toBe(true);
    expect(lines.slice(1).every((l) => /^林志豪,\d{4}-\d{2}-\d{2},.,(\d{2}:\d{2})?,(\d{2}:\d{2})?,(\d+\.\d{2})?,/.test(l))).toBe(true);
    const v = L.visible(st, 'u4');
    expect(Object.keys(v.attArc)).toEqual(['u4']);
    expect(Object.keys(L.visible(st, 'u2').attArc).length).toBeGreaterThan(1);
  });
});

const D = (st, sid, ts = TS) => L.derive(st, sid, ts);
const Sch = OS.sched;
const bad = /NaN|undefined|Infinity|\[object/;
const act = (st, type, a, who, ts = TS) => L.act(st, type, a, who, ts);
// 編輯人員：帶著原本的欄位（staffSave 一次存整個人）
const edit = (st, sid, extra, who, ts) => { const s = L.staffOf(st, sid); return act(st, 'staffSave', { id: sid, name: s.name, title: s.title, role: s.role, area: s.area, wage: s.wage, ft: s.ft, cap: s.cap, ...extra }, who, ts); };

describe('溫度紀錄（食品良好衛生規範準則）', () => {
  test('溫度任務要填冷藏、冷凍才能打勾；超過法定標準通知店長、列在需要處理', () => {
    const st = copy(demo);
    const t = st.tasks.find((x) => L.isTempTask(x) && x.id === 't8');
    expect(t).toBeTruthy();
    const ts = at('2026-12-08', 14 * 60 + 20);
    delete (st.done['2026-12-08'] || {}).t8;
    expect(() => act(st, 'task', { id: 't8', done: true }, 'u3', ts)).toThrow('請填冷藏和冷凍溫度');
    expect((st.done['2026-12-08'] || {}).t8).toBeUndefined();
    expect(() => act(st, 'task', { id: 't8', done: true, c: 80, f: -18 }, 'u3', ts)).toThrow('請填冷藏和冷凍溫度');
    expect(act(st, 'task', { id: 't8', done: true, c: 4, f: -19 }, 'u3', ts)).toBe('已記錄：冷藏 4°C、冷凍 -19°C');
    expect(st.done['2026-12-08'].t8).toMatchObject({ c: 4, f: -19 });
    const msg = act(st, 'task', { id: 't8', done: true, c: 8.5, f: -15 }, 'u3', ts);
    expect(msg).toMatch('冷藏 8.5°C 超過 7°C');
    expect(msg).toMatch('冷凍 -15°C 高於 -18°C');
    expect(st.msgs[0]).toMatchObject({ to: 'manager' });
    expect(st.msgs[0].text).toMatch('【溫度異常】');
    const al = D(st, 'u2', ts).alerts.find((a) => /溫度異常/.test(a.text));
    expect(al).toMatchObject({ lvl: 'high', why: ['task', 't8'] });
    // 一般任務不用填
    expect(act(st, 'task', { id: 't3', done: true }, 'u4', ts)).toBe('已完成');
  });

  test('溫度紀錄保存 5 年：舊的整理成每月紀錄，下載 CSV 有日期、時間、溫度、記錄人、結果', () => {
    const st = copy(demo);
    const n = L.tempRows(st, '2026-11-01', '2026-12-31').length;
    expect(n).toBeGreaterThan(20);
    L.prune(st, L.clock(at('2027-06-30', 600)));
    expect(L.tempRows(st, '2026-11-01', '2026-12-31').length).toBe(n);
    const csv = L.tempCsv(st, '2026-11-01', '2026-12-31').replace('﻿', '').trim().split('\n');
    expect(csv[0]).toBe('日期,時間,冷藏（°C）,冷凍（°C）,記錄人,項目,結果');
    expect(csv.length).toBe(n + 1);
    expect(csv.slice(1).every((l) => /^2026-1[12]-\d{2},\d{2}:\d{2},-?\d+(\.\d)?,-?\d+(\.\d)?,/.test(l))).toBe(true);
    L.prune(st, L.clock(at('2032-01-02', 600)));
    expect(L.tempRows(st, '2026-11-01', '2026-12-31').length).toBe(0);
  });
});

describe('工資清冊與薪資單（勞基法第 23、24、39 條）', () => {
  test('範例店上個月：每個人應發 − 扣除 ＝ 實發；各項加起來等於應發；清冊合計對得上', () => {
    const st = copy(demo);
    const P = L.payroll(st, '2026-11');
    expect(P.rows.length).toBeGreaterThan(5);
    P.rows.forEach((r) => {
      const items = L.PAY_ITEMS.reduce((n, [k]) => n + (r[k] || 0), 0) - (r.lvDed || 0);
      expect(r.gross).toBe(Math.max(0, items));
      expect(r.ded).toBe(L.PAY_DED.filter(([k]) => k !== 'lvDed').reduce((n, [k]) => n + (r[k] || 0), 0));
      expect(r.net).toBe(r.gross - r.ded);
      expect(JSON.stringify(r)).not.toMatch(bad);
    });
    expect(P.gross).toBe(P.rows.reduce((n, r) => n + r.gross, 0));
  });

  test('時薪人員一週 6 天：休息日那天不算本薪，照 1⅓、1⅔ 算；平日超過 8 小時多給 1/3', () => {
    const st = L.create({ store: '測試店', ownerName: '店主', ownerPin: 'x' }, at('2027-03-01', 480));
    act(st, 'staffSave', { name: '小新', title: '外場', area: 'floor', role: 'staff', wage: 210, pinHash: 'x$y$z' }, 'u1', at('2027-03-01', 480));
    const sid = st.staff.find((s) => s.name === '小新').id;
    // 2027-03-01（一）到 03-06（六）每天 10:00–19:00（扣休息 1 小時＝8 小時）；週一多做到 21:00（10 小時）
    ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06'].forEach((date, i) => {
      st.att.push({ id: `a${i}`, sid, date, in: 600, out: i === 0 ? 21 * 60 : 19 * 60, late: 0 });
    });
    const r = L.payCalc(st, sid, '2027-03');
    expect(r.days).toBe(6);
    expect(r.rest1 + r.rest2).toBe(8);
    expect(r.rest1).toBe(2);
    expect(r.ot1).toBe(r.hours - 48 > 0 ? Math.min(2, r.hours - 48) : 0);
    expect(r.base).toBe(Math.round((r.hours - 8) * 210));
    expect(r.restPay).toBe(Math.round(210 * (2 * 4 / 3 + 6 * 5 / 3)));
    expect(r.otPay).toBe(Math.round(210 * (r.ot1 / 3 + r.ot2 * 2 / 3)));
    // 時薪 210 低於 2027 年最低工資 205？沒有：210 ≥ 205
    expect(r.rate).toBe(210);
  });

  test('月薪人員：本薪是月薪，每小時工資 ＝ 月薪 ÷ 240；月薪不能低於最低工資', () => {
    const st = copy(demo);
    const ts = at('2026-12-08', 13 * 60);
    expect(() => edit(st, 'u3', { salary: 20000 }, 'u1', ts)).toThrow('月薪不能低於最低工資');
    edit(st, 'u3', { salary: 48000 }, 'u1', ts);
    const r = L.payCalc(st, 'u3', '2026-11');
    expect(r.monthly).toBe(true);
    expect(r.rate).toBe(200);
    // 系統 11/9 才啟用、林志豪到職很久：整月在職，本薪就是月薪
    expect(r.base).toBe(48000);
  });

  test('關帳：清冊存下來、每個人收到薪資單；員工只看得到自己的；這個月還沒結束不能關', () => {
    const st = copy(demo);
    const ts = at('2026-12-08', 13 * 60);
    expect(() => act(st, 'payClose', { ym: '2026-12' }, 'u2', ts)).toThrow('這個月還沒結束');
    expect(() => act(st, 'payClose', { ym: '2026-11' }, 'u4', ts)).toThrow();
    const n = L.payroll(st, '2026-11').rows.length;
    expect(act(st, 'payClose', { ym: '2026-11' }, 'u2', ts)).toBe(`已關帳，${n} 人收到薪資單`);
    expect(st.payArc['2026-11'].rows.length).toBe(n);
    expect(st.msgs.filter((m) => /【薪資單】11 月/.test(m.text)).length).toBe(n);
    const v = L.visible(st, 'u4');
    expect(v.payArc['2026-11'].rows.map((r) => r.sid)).toEqual(['u4']);
    expect(L.lawStatus(st, D(st, 'u2', ts)).rows.find((r) => r.id === 'pay').lvl).toBe('ok');
    // 重新關帳（更正）：薪資單標「已更正」
    act(st, 'payClose', { ym: '2026-11' }, 'u2', ts);
    expect(st.msgs[0].text).toMatch('（已更正）');
    // 員工看自己的薪資單：怎麼算點得開，沒有怪字
    const Dv = D(v, 'u4', ts);
    const w = L.why(v, Dv, 'payRow', '2026-11|u4');
    expect(w.value).toMatch(/^實發 NT\$/);
    expect(JSON.stringify(w)).not.toMatch(bad);
    expect(L.why(v, Dv, 'payRow', '2026-11|u3')).toBeNull();
  });
});

describe('排班：童工、連續上班（勞基法第 36、47、48 條）', () => {
  test('未滿 16 歲：每天最多 8 小時、晚上 8 點後不能上班；未滿 18 歲沒有同意書列要處理', () => {
    const st = copy(demo);
    const ts = at('2026-12-08', 13 * 60);
    edit(st, 'u8', { birth: L.addDays(L.addMonths('2026-12-08', -12 * 15), -30) }, 'u2', ts);
    const Dm = D(st, 'u2', ts);
    expect(Sch.canWork(Dm.v, [], [], 'u8', 1, 2, 17 * 60, 21 * 60, { anyTime: true })).toBe('童工晚上 8 點到早上 6 點不能上班');
    expect(Sch.canWork(Dm.v, [], [], 'u8', 1, 2, 9 * 60, 19 * 60, { anyTime: true })).toBe('童工每天最多 8 小時');
    expect(Sch.canWork(Dm.v, [], [], 'u8', 1, 2, 10 * 60, 14 * 60, { anyTime: true })).toBe('');
    const r = L.staffLaw(st, Dm.now, 'u8');
    expect(r.age).toBe(15);
    expect(r.items.find((x) => x.k === 'birth')).toMatchObject({ lvl: 'warn' });
    edit(st, 'u8', { guard: false }, 'u2', ts);
    expect(L.staffLaw(st, Dm.now, 'u8').items.find((x) => x.k === 'guard')).toMatchObject({ lvl: 'bad' });
  });

  test('下週接著本週：已經連上 6 天的人，下週一不能再排', () => {
    const st = copy(demo);
    const Dm = D(st, 'u2');
    const v = Dm.v;
    const on = (sid, w) => new Set(Sch.shifts(v, w).filter((x) => x.sid === sid).map((x) => x.d));
    // 找本週週二到週日都有班的人；沒有就自己排
    const sid = 'u6';
    v.shifts = v.shifts.filter((x) => !(x.sid === sid && (x.w || 0) === 1));
    [1, 2, 3, 4, 5, 6].forEach((d) => { if (!on(sid, 0).has(d)) v.shifts.push({ id: `t${d}`, sid, w: 0, d, s: 600, e: 900 }); });
    v.shifts = v.shifts.filter((x) => !(x.sid === sid && (x.w || 0) === 0 && x.d === 0));
    expect(Sch.canWork(v, [], [], sid, 1, 0, 600, 900, { anyTime: true })).toBe('連續上班會超過 6 天');
    expect(Sch.canWork(v, [], [], sid, 1, 1, 600, 900, { anyTime: true })).toBe('');
  });
});

describe('各機關的規定：狀態、適用、登記完成', () => {
  test('範例店：每一項都有機關、法條、為什麼；沒有要處理的；數字說明點得開', () => {
    const st = copy(demo);
    const Dm = D(st, 'u1');
    const S = L.lawStatus(st, Dm);
    expect(L.LAW_AG.length).toBe(10);
    L.LAW.filter((x) => !x.hide).forEach((x) => {
      expect(L.LAW_AG[x.ag]).toBeTruthy();
      expect(x.law.length).toBeGreaterThan(3);
      expect(x.why.length).toBeGreaterThan(20);
    });
    expect(new Set(L.LAW.map((x) => x.id)).size).toBe(L.LAW.length);
    expect(S.bad).toBe(0);
    expect(S.rows.every((r) => !bad.test(r.v))).toBe(true);
    S.rows.forEach((r) => {
      const w = L.why(st, Dm, 'law', r.id);
      expect(w).toBeTruthy();
      expect(JSON.stringify(w)).not.toMatch(bad);
    });
    ['bad', 'warn', 'todo', 'ok', ''].forEach((k) => expect(JSON.stringify(L.why(st, Dm, 'lawSum', k))).not.toMatch(bad));
    ['certNeed', 'labels'].forEach((k) => expect(JSON.stringify(L.why(st, Dm, k, ''))).not.toMatch(bad));
    expect(JSON.stringify(L.why(st, Dm, 'tempMon', '2026-12'))).not.toMatch(bad);
    st.staff.filter((s) => s.role !== 'owner').forEach((s) => expect(JSON.stringify(L.why(st, Dm, 'staffLaw', s.id))).not.toMatch(bad));
  });

  test('店家資料決定適用：300 平方公尺以上才要防火管理人、公安申報；小規模營業人按季繳', () => {
    const st = copy(demo);
    const ts = at('2026-12-08', 13 * 60);
    const row = (id) => L.lawStatus(st, D(st, 'u1', ts)).rows.find((r) => r.id === id);
    expect(row('fpm').lvl).toBe('na');
    act(st, 'lawProf', { area: 350 }, 'u1', ts);
    expect(row('fpm').lvl).toBe('todo');
    expect(row('pub').lvl).toBe('todo');
    act(st, 'lawProf', { inv: 'small' }, 'u1', ts);
    expect(L.calRtFor(st, 'owner').map((x) => x.id)).toContain('q-vat');
    expect(() => act(st, 'lawProf', { kind: 'xx' }, 'u1', ts)).toThrow('請選業別');
    expect(() => act(st, 'lawProf', { area: 10 }, 'u4', ts)).toThrow();
  });

  test('登記完成：有到期日的到期前 30 天要注意、過期要處理；可以取消', () => {
    const st = copy(demo);
    const ts = at('2026-12-08', 13 * 60);
    expect(() => act(st, 'lawDone', { id: 'pli', date: '2026-12-01' }, 'u1', ts)).toThrow('請填到期日');
    expect(() => act(st, 'lawDone', { id: 'att' }, 'u1', ts)).toThrow('這一項不用登記');
    act(st, 'lawDone', { id: 'pli', date: '2026-01-01', exp: '2026-12-20' }, 'u1', ts);
    const row = (t) => L.lawStatus(st, D(st, 'u1', t)).rows.find((r) => r.id === 'pli');
    expect(row(ts)).toMatchObject({ lvl: 'warn', v: '2026-12-20 到期' });
    expect(row(at('2026-12-21', 600)).lvl).toBe('bad');
    expect(D(st, 'u1', at('2026-12-21', 600)).alerts.some((a) => a.why && a.why[0] === 'lawSum')).toBe(true);
    act(st, 'lawUndo', { id: 'pli' }, 'u1', ts);
    expect(row(ts).lvl).toBe('todo');
  });

  test('菜單標示：豬肉、牛肉原產地照用到的食材；沒填原產地列出來', () => {
    const st = copy(demo);
    const B = L.labels(st);
    expect(B.meat.map((x) => x.text)).toEqual(['豬肉原產地：台灣', '牛肉原產地：澳洲']);
    expect(B.miss).toBe(0);
    delete st.ing.find((i) => i.id === 'beef').orig;
    expect(L.labels(st).meat.find((x) => x.k === 'beef').text).toBe('牛肉原產地：（還沒填）');
    expect(L.labels(st).miss).toBe(1);
  });

  test('烹調技術士證：一般餐館廚房一半要持證，未滿一人以一人計；麵店不用', () => {
    const st = copy(demo);
    expect(L.certNeed(st)).toMatchObject({ n: 3, need: 2, have: 2, ok: true });
    st.law.p.kind = 'noodle';
    expect(L.certNeed(st)).toMatchObject({ need: 0, ok: true });
  });

  test('教育訓練：時數 0.5–40、要選人；員工只看得到自己參加的', () => {
    const st = copy(demo);
    const ts = at('2026-12-08', 13 * 60);
    expect(() => act(st, 'trainLog', { k: 'food', h: 3, sids: [] }, 'u2', ts)).toThrow('請選參加的人');
    expect(() => act(st, 'trainLog', { k: 'food', h: 60, sids: ['u4'] }, 'u2', ts)).toThrow('時數要在');
    const before = L.trainH(st, 'u4', 2026, ['food', 'cert']);
    act(st, 'trainLog', { k: 'food', date: '2026-12-01', h: 1.5, sids: ['u4', 'u6'] }, 'u2', ts);
    expect(L.trainH(st, 'u4', 2026, ['food', 'cert'])).toBe(before + 1.5);
    const v = L.visible(st, 'u4');
    expect(v.train.every((x) => x.sids.length === 1 && x.sids[0] === 'u4')).toBe(true);
  });
});

describe('客訴寫到身體不適（食品安全衛生管理法第 7 條）', () => {
  test('提醒店長立即通報衛生局，聯絡資料保留不刪', () => {
    const st = copy(demo);
    const ts = at('2026-12-08', 13 * 60);
    act(st, 'cmpAdd', { ch: 'phone', cat: 'food', lvl: 'high', text: '吃完回家一直拉肚子', custName: '王先生', custTel: '0912000000' }, 'u2', ts);
    const x = st.cmp.find((c) => c.text === '吃完回家一直拉肚子');
    expect(x).toMatchObject({ sick: 1, hold: 1 });
    expect(st.msgs.some((m) => /【食安】/.test(m.text) && /衛生局/.test(m.text))).toBe(true);
  });
});

describe('隱私：員工看不到別人的法定資料', () => {
  test('出生日期、健康檢查、加保日、月薪、眷屬都拿掉；自己的留著', () => {
    const st = copy(demo);
    const v = L.visible(st, 'u4');
    v.staff.filter((s) => s.id !== 'u4' && s.role !== 'owner').forEach((s) => ['birth', 'hc', 'pe', 'insIn', 'salary', 'cert', 'guard'].forEach((k) => expect(s[k]).toBeUndefined()));
    expect(v.staff.find((s) => s.id === 'u4').birth).toBeTruthy();
    expect(v.posArc).toBeUndefined();
  });
});
