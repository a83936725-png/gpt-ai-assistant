/* 營業日：預設凌晨 4:00 才換日（店長可以改 0–6 點），過了午夜的班、打卡、日結都算前一天；班可以跨過午夜。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

// 跟瀏覽器一樣載入，含試用模式（live-demo.js）
const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-demo.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const Sch = OS.sched;
// 2026-12-04 是週五
const at = (date, hhmm) => Date.parse(`${date}T${hhmm}:00+08:00`);
const FRI = '2026-12-04';
const SAT = '2026-12-05';
const T0 = at('2026-12-03', '10:00'); // 週四 10:00 開店

function store() {
  const st = L.create({
    store: '測試店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'y',
  }, T0);
  st.staff.forEach((s) => { s.pinTemp = false; });
  return st;
}
const idOf = (st, name) => st.staff.find((s) => s.name === name).id;
const MGR = (st) => idOf(st, '陳怡君');

describe('營業日的時鐘', () => {
  test('週六 00:20 還是週五（第 1460 分鐘）；04:00 才換成週六', () => {
    expect(L.clock(at(FRI, '18:00'))).toMatchObject({ date: FRI, min: 1080, dow: 4, cut: 240 });
    expect(L.clock(at(SAT, '00:20'))).toMatchObject({ date: FRI, min: 1460, dow: 4 });
    expect(L.clock(at(SAT, '03:59'))).toMatchObject({ date: FRI, min: 1679 });
    expect(L.clock(at(SAT, '04:00'))).toMatchObject({ date: SAT, min: 240, dow: 5 });
    expect(L.clock(at(SAT, '00:20'), 0)).toMatchObject({ date: SAT, min: 20 }); // 0 點換日＝以前的算法
  });

  test('過了午夜的時間照樣寫 00:20，需要時加「隔天」；訊息上寫實際的日期', () => {
    expect(OS.hm(1460)).toBe('00:20');
    expect(OS.hmd(1560)).toBe('隔天 02:00');
    expect(OS.hmd(600)).toBe('10:00');
    expect(L.stamp(FRI, 1460)).toBe('12/5 00:20');
    expect(L.stamp(FRI, 600)).toBe('12/4 10:00');
    expect(L.dayMin(120, 240)).toBe(1560);
    expect(L.dayMin(600, 240)).toBe(600);
  });

  test('換日時間是門市設定：舊資料沒有這欄用 4:00；店長可以改 0–6 點', () => {
    const st = store();
    expect(st.store.dayStart).toBe(240);
    delete st.store.dayStart; // 舊門市
    expect(L.cutOf(st)).toBe(240);
    expect(L.checkBackup(JSON.parse(JSON.stringify(st)))).toBe('');
    L.act(st, 'settings', { dayStart: 0 }, MGR(st), at(FRI, '15:00'));
    expect(L.cutOf(st)).toBe(0);
    expect(L.at(st, at(SAT, '00:20')).date).toBe(SAT);
    L.act(st, 'settings', { dayStart: 999 }, MGR(st), at(FRI, '15:00'));
    expect(L.cutOf(st)).toBe(360);
    expect(L.act(st, 'settings', { dayStart: 120 }, MGR(st), at(FRI, '15:00'))).toMatch(/已儲存/);
    expect(st.log[0].chain).toContain('每天 02:00 換日');
    expect(L.checkBackup({ ...JSON.parse(JSON.stringify(st)), store: { ...st.store, dayStart: 999 } })).toMatch(/換日時間/);
  });
});

describe('跨過午夜的班和打卡', () => {
  test('週五 18:00 上班、週六 01:30 下班：同一筆週五的打卡，有薪 7.0 小時', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    L.act(st, 'clockIn', {}, mei, at(FRI, '18:00'));
    // 過了午夜還沒下班：還是「今天在班」、不算忘記打卡
    const D = L.derive(st, MGR(st), at(SAT, '00:20'));
    expect(D.now.date).toBe(FRI);
    expect(D.onDuty.map((a) => a.sid)).toContain(mei);
    expect(D.forgot).toHaveLength(0);
    const msg = L.act(st, 'clockOut', {}, mei, at(SAT, '01:30'));
    expect(msg).toBe('下班打卡完成，今天 7.0 小時');
    const mine = st.att.filter((a) => a.sid === mei);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ date: FRI, in: 1080, out: 1530 });
    expect(OS.workH({ s: mine[0].in, e: mine[0].out })).toBe(7);
    expect(L.month(st, L.clock(at(SAT, '12:00'))).hours[mei]).toBe(7);
    expect(st.log[0].chain[0]).toBe('18:00–01:30，有薪工時 7.0 小時');
  });

  test('忘記打下班卡：到換日時間（04:00）之後才算忘記；店長可以補登到隔天', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    L.act(st, 'clockIn', {}, mei, at(FRI, '17:00'));
    expect(L.derive(st, MGR(st), at(SAT, '03:59')).forgot).toHaveLength(0);
    const D = L.derive(st, MGR(st), at(SAT, '04:01'));
    expect(D.forgot.map((a) => a.sid)).toEqual([mei]);
    expect(() => L.act(st, 'clockOut', {}, mei, at(SAT, '04:30'))).toThrow(/請店長補登/);
    const x = D.forgot[0];
    expect(() => L.act(st, 'fixAtt', { id: x.id, out: x.in + 1441 }, MGR(st), at(SAT, '10:00'))).toThrow(/隔天同一個時間/);
    L.act(st, 'fixAtt', { id: x.id, out: 1560 }, MGR(st), at(SAT, '10:00')); // 隔天 02:00
    expect(st.att.find((a) => a.id === x.id).out).toBe(1560);
    expect(st.msgs[0].text).toMatch(/補登為 隔天 02:00/);
  });

  test('週五 22:00–02:00 的班算週五：勞基法算進週五 4 小時；隔天太早上班會提醒間隔不到 11 小時', () => {
    const st = store();
    const lee = idOf(st, '李佳穎');
    expect(L.act(st, 'addShift', { sid: lee, date: FRI, s: 1320, e: 1560 }, MGR(st), T0)).toMatch(/已排/);
    const sh = st.shifts.find((x) => x.sid === lee && x.date === FRI);
    expect(sh).toMatchObject({ s: 1320, e: 1560 });
    const view = (ts) => L.view(st, L.clock(ts), MGR(st));
    const law = Sch.law(view(T0), 0);
    expect(law.per[lee].dayH[4]).toBe(4); // 週五（一週的第 5 天）；4 小時的班不扣休息
    expect(law.per[lee].hours).toBe(4);
    expect(law.issues.filter((i) => i.sid === lee && i.lvl === 'bad')).toHaveLength(0);
    // 週六 11:00 上班：02:00 下班只隔 9 小時
    L.act(st, 'addShift', { sid: lee, date: SAT, s: 660, e: 900 }, MGR(st), T0);
    const gap = Sch.law(view(T0), 0).issues.filter((i) => i.sid === lee && /間隔/.test(i.rule));
    expect(gap).toHaveLength(1);
    expect(gap[0].text).toMatch(/02:00 下班.*11:00 上班，只隔 9\.0 小時/);
    // 週六 00:20：這個班還在進行中，還沒打卡的話店長看到「還沒打卡」
    const D = L.derive(st, MGR(st), at(SAT, '00:20'));
    expect(D.today.some((x) => x.id === sh.id)).toBe(true);
    expect(D.late.map((x) => x.id)).toContain(sh.id);
    // 這時候打卡，對到的是這個班
    L.act(st, 'clockIn', {}, lee, at(SAT, '00:25'));
    const a = st.att.find((x) => x.sid === lee);
    expect(a).toMatchObject({ date: FRI, shift: sh.id, in: 1465, late: 145 });
  });

  test('班的時間：下班最晚到上班後 24 小時；上班要在這個營業日裡', () => {
    const st = store();
    const lee = idOf(st, '李佳穎');
    expect(() => L.act(st, 'addShift', { sid: lee, date: FRI, s: 600, e: 600 + 1441 }, MGR(st), T0)).toThrow(/隔天同一個時間/);
    expect(() => L.act(st, 'addShift', { sid: lee, date: FRI, s: 1440 + 240, e: 1440 + 300 }, MGR(st), T0)).toThrow(/上班時間不對/);
    expect(() => L.act(st, 'addShift', { sid: lee, date: FRI, s: 900, e: 800 }, MGR(st), T0)).toThrow(/晚於上班/);
    L.act(st, 'addShift', { sid: lee, date: FRI, s: 600, e: 900 }, MGR(st), T0);
    const sh = st.shifts.find((x) => x.sid === lee && x.date === FRI);
    L.act(st, 'editShift', { id: sh.id, s: 1080, e: 1530 }, MGR(st), T0); // 改成 18:00–隔天 01:30
    expect(st.shifts.find((x) => x.id === sh.id)).toMatchObject({ s: 1080, e: 1530 });
    expect(() => L.act(st, 'editShift', { id: sh.id, s: 1080, e: 1080 + 1441 }, MGR(st), T0)).toThrow(/隔天同一個時間/);
  });
});

describe('日結、任務、叫貨都照營業日', () => {
  test('週六 00:20 日結（沒選日期）：記在週五', () => {
    const st = store();
    const msg = L.act(st, 'dayClose', { rev: 48200, orders: 231 }, MGR(st), at(SAT, '00:20'));
    expect(msg).toBe('已完成 12/4 日結');
    expect(st.sales[FRI]).toMatchObject({ rev: 48200, orders: 231, at: 1460 });
    expect(st.sales[SAT]).toBeUndefined();
    const D = L.derive(st, MGR(st), at(SAT, '00:30'));
    expect(D.closed).toBe(true);
    expect(D.alerts.some((x) => /今天還沒日結/.test(x.text))).toBe(false);
    // 04:00 以後是週六，週六還沒日結
    expect(L.derive(st, MGR(st), at(SAT, '21:30')).closed).toBe(false);
  });

  test('任務：午夜過後還是週五的任務（照樣算逾時），04:00 才換成週六的；02:00 的任務排在一天最後', () => {
    const st = store();
    const t = st.tasks[0];
    L.act(st, 'task', { id: t.id, done: true }, MGR(st), at(FRI, '10:00'));
    const late = L.derive(st, MGR(st), at(SAT, '00:20'));
    expect(late.tasks.find((x) => x.id === t.id).done).toBeTruthy();
    expect(late.tasks.filter((x) => !x.done).every((x) => x.overdue)).toBe(true);
    const sat = L.derive(st, MGR(st), at(SAT, '04:05'));
    expect(sat.now.date).toBe(SAT);
    expect(sat.tasks.find((x) => x.id === t.id).done).toBeNull();
    L.act(st, 'taskSave', { title: '關店後倒垃圾', due: 120, area: 'all' }, MGR(st), at(FRI, '15:00'));
    const trash = st.tasks.find((x) => x.title === '關店後倒垃圾');
    expect(trash.due).toBe(1560);
    expect(st.msgs[0].text).toMatch(/隔天 02:00 前/);
    const D = L.derive(st, MGR(st), at(FRI, '23:00'));
    expect(D.tasks[D.tasks.length - 1].id).toBe(trash.id);
    expect(D.tasks.find((x) => x.id === trash.id).overdue).toBe(false);
    // 舊資料裡存成 120 的任務也一樣算 26:00
    trash.due = 120;
    expect(L.derive(st, MGR(st), at(FRI, '23:00')).tasks.find((x) => x.id === trash.id)).toMatchObject({ due: 1560, overdue: false });
  });

  test('叫貨：晚上叫、午夜後到的寫「隔天 01:00 到」；換日以後才到的寫明天', () => {
    const st = store();
    const i = st.ing.find((x) => x.lead === 180) || st.ing[0];
    i.lead = 180;
    L.act(st, 'order', { iid: i.id, qty: 1 }, MGR(st), at(FRI, '22:00'));
    expect(st.msgs[0].text).toMatch(/預計 隔天 01:00 到/);
    const po = st.pos[st.pos.length - 1];
    expect(po).toMatchObject({ date: FRI, eta: 1500 });
    expect(L.dueText(po, L.clock(at(FRI, '22:30')))).toBe('預計 隔天 01:00 到');
    expect(L.dueText(po, L.clock(at(SAT, '01:10')))).toBe('預計已到');
    i.lead = 600;
    L.act(st, 'order', { iid: i.id, qty: 1 }, MGR(st), at(FRI, '22:00'));
    expect(st.msgs[0].text).toMatch(/明天到/);
    expect(L.dueText(st.pos[st.pos.length - 1], L.clock(at(FRI, '22:30')))).toBe('預計明天到');
  });

  test('員工看到的「今天誰在班」也照營業日：午夜後還沒下班的人照樣列出', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    const lee = idOf(st, '李佳穎');
    L.act(st, 'clockIn', {}, lee, at(FRI, '20:00'));
    const v = L.visible(st, mei, at(SAT, '00:20'));
    expect(v.duty).toEqual([lee]);
    expect(L.visible(st, mei, at(SAT, '04:30')).duty).toEqual([]);
  });
});

describe('試用模式：時間往後撥照營業日走', () => {
  test('從週五 21:00 撥到週六 00:30：還是週五，資料的日期一樣', () => {
    const st = L.demo.seed(at(FRI, '12:15'));
    expect(st.demo.day).toBe(FRI);
    L.demo.advance(st, at(FRI, '12:15'), at(SAT, '00:30'));
    const D = L.derive(st, 'u2', at(SAT, '00:30'));
    expect(D.now.date).toBe(FRI);
    expect(Object.keys(st.sales).every((d) => d <= FRI)).toBe(true);
    expect(st.att.every((a) => a.date <= FRI)).toBe(true);
  });
});
