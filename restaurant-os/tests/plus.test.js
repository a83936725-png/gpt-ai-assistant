/* 第二十二輪：下週可上班時間問卷（發、填、提醒、照問卷排班、截止那天自動提醒和排草稿、衝突通知）、
   匯入檔案（班表、日結、每道菜銷售、配方、盤點：表頭自動判斷、日期時間各種寫法、預覽、復原）、
   叫貨建議（實際用量 vs 照銷售、老手經驗、習慣）、說的／打字盤點、行銷（活動成效、推薦）、員工看得到什麼、數字說明。
   全部只跑規則，不連網路。 */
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

// 試用資料：週一 12:15；問卷問下週（12/14–12/20），週三 12/9 截止
const TS = L.demo.at('2026-12-07', 12 * 60 + 15);
const NOW = L.clock(TS);
const MON = '2026-12-14';
const seed = () => L.demo.seed(TS);
const DEMO = seed();
const act = (st, type, arg, me, ts) => L.act(st, type, arg, me, ts || TS);
const oops = (fn) => { try { fn(); } catch (e) { if (e instanceof L.Oops) return e.message; throw e; } return ''; };
const msgsTo = (st, to) => st.msgs.filter((m) => m.to === to).map((m) => m.text);
// 動作之後新增的通知（新的放最前面，舊的可能被擠掉）
const since = (st, top) => st.msgs.slice(0, top ? st.msgs.indexOf(top) : st.msgs.length);
const nextWeek = (st) => st.shifts.filter((x) => x.date >= MON && x.date <= '2026-12-20');
const clearNext = (st) => { st.shifts = st.shifts.filter((x) => x.date < MON); delete (st.pub || {})[MON]; st.rev += 1; };

describe('問卷：試用資料', () => {
  test('上週五發的問卷，5 個人填了，發問卷的店長自己不用填', () => {
    const k = L.svStat(DEMO, NOW, MON);
    expect(k.sv.due).toBe('2026-12-09');
    expect(k.sv.by).toBe('u2');
    expect(Object.keys(k.sv.ans).sort()).toEqual(['u3', 'u4', 'u5', 'u8', 'u9']);
    expect(k.crew.map((s) => s.id)).not.toContain('u2');
    expect(k.left.map((s) => s.id).sort()).toEqual(['u6', 'u7']);
    expect(k.late).toBe(false);
    expect(k.open).toBe(true);
  });
  test('填的時段會變成那一週的可上班時段（只改那週，平常登記的不動）', () => {
    const v = L.view(DEMO, NOW, 'u2');
    expect(v.availW[1].u5[3]).toBe('off'); // 張家豪週四期末考
    expect(v.availW[1].u8[5]).toBe('600-1080'); // 黃雅婷週六 10:00–18:00
    expect(v.capW[1].u5).toBe(20);
    expect((v.availW[0].u5 || [])[3]).not.toBe('off');
    expect(OS.availLabel('600-1080')).toBe('10:00–18:00');
    expect(OS.availOk({ u8: v.availW[1].u8 }, 'u8', 5, 10 * 60, 18 * 60)).toBe(true);
    expect(OS.availOk({ u8: v.availW[1].u8 }, 'u8', 5, 9 * 60 + 30, 14 * 60)).toBe(false);
  });
});

describe('問卷：填、提醒、衝突', () => {
  test('員工填自己的；自訂時間至少 2 小時、以 30 分鐘為單位；時數 0–60', () => {
    const st = seed();
    expect(oops(() => act(st, 'surveyFill', { mon: MON, d: ['all', 'all', 'all', 'all', 'all', 'all', '600-650'] }, 'u6'))).toMatch('至少 2 小時');
    expect(oops(() => act(st, 'surveyFill', { mon: MON, d: ['all', 'all', 'all', 'all', 'all', 'all', '615-900'] }, 'u6'))).toMatch('每天都要選');
    expect(oops(() => act(st, 'surveyFill', { mon: MON, d: Array(7).fill('all'), max: 61 }, 'u6'))).toMatch('0–60');
    expect(oops(() => act(st, 'surveyFill', { mon: '2026-12-07', d: Array(7).fill('all') }, 'u6'))).toMatch('沒有問卷');
    const msg = act(st, 'surveyFill', { mon: MON, d: ['all', 'am', 'pm', 'off', '600-900', 'all', 'all'], max: 24, note: '週四要上課' }, 'u6');
    expect(msg).toMatch('已送出');
    expect(plain(st.survey[MON].ans.u6)).toMatchObject({ d: ['all', 'am', 'pm', 'off', '600-900', 'all', 'all'], max: 24, note: '週四要上課' });
  });
  test('員工帶別人的 sid 只會填到自己；店長可以幫填（紙本交回來的），記下是誰代填', () => {
    const st = seed();
    act(st, 'surveyFill', { mon: MON, sid: 'u7', d: Array(7).fill('pm') }, 'u6');
    expect(st.survey[MON].ans.u7).toBeUndefined();
    expect(st.survey[MON].ans.u6.d[0]).toBe('pm');
    act(st, 'surveyFill', { mon: MON, sid: 'u7', d: Array(7).fill('am') }, 'u2');
    expect(st.survey[MON].ans.u7.by).toBe('u2');
  });
  test('大家都填好了 → 通知店長可以照問卷排班；再按提醒會說大家都填好了', () => {
    const st = seed();
    act(st, 'surveyFill', { mon: MON, d: Array(7).fill('all') }, 'u6');
    expect(msgsTo(st, 'manager').some((t) => /大家都填好了/.test(t))).toBe(false);
    act(st, 'surveyFill', { mon: MON, d: Array(7).fill('all') }, 'u7');
    expect(msgsTo(st, 'manager').some((t) => /大家都填好了/.test(t))).toBe(true);
    expect(oops(() => act(st, 'surveyRemind', { mon: MON }, 'u2'))).toBe('大家都填好了');
  });
  test('提醒只通知還沒填的人，記下提醒紀錄；員工不能按提醒', () => {
    const st = seed();
    const top = st.msgs[0];
    expect(act(st, 'surveyRemind', { mon: MON }, 'u2')).toMatch('已提醒 2 人');
    const to = since(st, top).map((m) => m.to).sort();
    expect(to).toEqual(['u6', 'u7']);
    expect(st.survey[MON].rems).toHaveLength(1);
    expect(oops(() => act(st, 'surveyRemind', { mon: MON }, 'u3'))).toMatch('角色不能');
  });
  test('已經排的班和填的時間衝突 → 通知店長，問卷那段列出衝突', () => {
    const st = seed();
    clearNext(st);
    st.shifts.push({ id: 'cx', sid: 'u6', date: '2026-12-16', s: 9 * 60, e: 14 * 60, draft: true });
    const msg = act(st, 'surveyFill', { mon: MON, d: ['all', 'all', 'pm', 'all', 'all', 'all', 'all'] }, 'u6');
    expect(msg).toMatch('衝突');
    expect(msgsTo(st, 'manager')[0]).toMatch('李佳穎 填的可上班時間和已排的班衝突');
    expect(L.svStat(st, NOW, MON).clash.map((x) => x.id)).toEqual(['cx']);
    const D = L.derive(st, 'u2', TS);
    expect(D.alerts.some((a) => a.why && a.why[0] === 'svClash')).toBe(true);
  });
  test('發問卷：截止日要在今天到下週日之前；改截止日只通知還沒填的人', () => {
    const st = seed();
    expect(oops(() => act(st, 'surveySend', { mon: MON, due: '2026-12-14' }, 'u2'))).toMatch('截止日要在');
    expect(oops(() => act(st, 'surveySend', { mon: MON, due: '2026-12-06' }, 'u2'))).toMatch('截止日要在');
    const top = st.msgs[0];
    expect(act(st, 'surveySend', { mon: MON, due: '2026-12-10' }, 'u2')).toMatch('已更新截止日並再通知：2 人要填');
    expect(st.survey[MON].due).toBe('2026-12-10');
    expect(since(st, top).map((m) => m.to).sort()).toEqual(['u6', 'u7']);
  });
  test('新的一週發問卷：通知大家，預設截止日是那週一的前 5 天（週三）', () => {
    const st = seed();
    delete st.survey[MON];
    expect(act(st, 'surveySend', {}, 'u2')).toMatch('問卷已發出：7 人要填');
    expect(st.survey[MON].due).toBe('2026-12-09');
    expect(msgsTo(st, 'all')[0]).toMatch('12/14–12/20');
  });
});

describe('問卷：照問卷排班', () => {
  const run = () => {
    const st = seed();
    clearNext(st);
    act(st, 'surveyRun', { mon: MON }, 'u2');
    return st;
  };
  const ST = run();
  test('排的班都在問卷填的時間內；填了最多 20 小時的不會超過；週四期末考的那天沒排', () => {
    const v = L.view(ST, NOW, 'u2');
    const sh = Sch.shifts(v, 1);
    expect(sh.length).toBeGreaterThan(20);
    expect(sh.filter((x) => !OS.availOk(Sch.avOf(v, 1), x.sid, x.d, x.s, x.e))).toEqual([]);
    const u5 = sh.filter((x) => x.sid === 'u5');
    expect(u5.some((x) => x.d === 3)).toBe(false);
    expect(u5.reduce((a, x) => a + OS.workH(x), 0)).toBeLessThanOrEqual(20); // 工時（扣掉休息）
    expect(nextWeek(ST).every((x) => x.draft)).toBe(true);
  });
  test('排完記下：幾個班、還缺人的時段、誰沒填；通知店長', () => {
    const r = ST.survey[MON].run;
    expect(r.n).toBe(nextWeek(ST).length);
    expect(r.ans).toBe(5);
    expect(r.of).toBe(7);
    expect(r.left.sort()).toEqual(['u6', 'u7']);
    expect(msgsTo(ST, 'manager')[0]).toMatch(/^【問卷排班】12\/14 那週照問卷排了 \d+ 個班（草稿）/);
    expect(msgsTo(ST, 'manager')[0]).toMatch('2 人沒填');
  });
  test('還缺人的時段整理成「週五 12:00–14:00」；排完後還缺人會出現在店長的待辦', () => {
    expect(L.svGaps([[4, 12, 1], [4, 13, 2], [5, 18, 1]])).toBe('週五 12:00–14:00；週六 18:00–19:00');
    expect(L.svGaps([[0, 9, 1], [4, 12, 1], [4, 13, 2], [5, 18, 3]], 2)).toBe('週五 12:00–14:00；週六 18:00–19:00');
    const st = plain(ST);
    st.survey[MON].run.short = [[4, 12, 1]];
    const D = L.derive(st, 'u2', TS);
    expect(D.alerts.some((a) => a.why && a.why[0] === 'svRun')).toBe(true);
  });
  test('下週已經發布就不能照問卷排；這週已經開始的問卷不能排', () => {
    const st = seed();
    st.pub = { ...(st.pub || {}), [MON]: { date: NOW.date, t: NOW.min, by: 'u2' } };
    expect(oops(() => act(st, 'surveyRun', { mon: MON }, 'u2'))).toMatch('已經發布');
    expect(oops(() => act(st, 'surveyRun', { mon: '2026-12-07' }, 'u2'))).toMatch('沒有問卷');
  });
});

describe('問卷：截止那天系統自動做', () => {
  const at = (date, min) => L.demo.at(date, min);
  test('截止那天 10 點：提醒還沒填的人（只提醒一次）', () => {
    const st = seed();
    expect(L.tickDue(st, at('2026-12-09', 9 * 60 + 50))).toBe(false);
    expect(L.tickDue(st, at('2026-12-09', 10 * 60 + 5))).toBe(true);
    expect(L.svTick(st, at('2026-12-09', 10 * 60 + 5))).toBe('提醒 2 人填問卷');
    expect(st.survey[MON].rem.n).toBe(2);
    expect(L.svTick(st, at('2026-12-09', 11 * 60))).toBe('');
  });
  test('截止那天晚上：下週還沒有班 → 照問卷排好草稿（系統排）', () => {
    const st = seed();
    clearNext(st);
    st.survey[MON].rem = { date: '2026-12-09', t: 600, n: 2 };
    expect(L.svTick(st, at('2026-12-09', L.CRON_H * 60 + 5))).toBe('照問卷排好下週草稿');
    expect(st.survey[MON].run.sys).toBe(1);
    expect(nextWeek(st).length).toBe(st.survey[MON].run.n);
    expect(L.svTick(st, at('2026-12-09', L.CRON_H * 60 + 30))).toBe('');
  });
  test('下週已經有班 → 不自動排，只把衝突通知店長', () => {
    const st = seed();
    clearNext(st);
    st.survey[MON].rem = { date: '2026-12-09', t: 600, n: 2 };
    st.shifts.push({ id: 'k1', sid: 'u5', date: '2026-12-17', s: 600, e: 900, draft: true }); // 張家豪週四填不行
    expect(L.svTick(st, at('2026-12-09', L.CRON_H * 60 + 5))).toBe('問卷截止：下週已經有班');
    expect(st.survey[MON].skip.why).toBe('下週已經有班');
    expect(msgsTo(st, 'manager')[0]).toMatch('1 個和問卷填的時間衝突：張家豪');
  });
  test('還沒填的員工有待辦；截止那天變成急件', () => {
    const D = L.derive(seed(), 'u7', TS);
    const a = D.alerts.find((x) => x.why && x.why[0] === 'svMe');
    expect(a.text).toBe('12/14 那週可上班時間問卷還沒填');
    expect(a.lvl).not.toBe('high');
    const D2 = L.derive(seed(), 'u7', at('2026-12-09', 9 * 60));
    expect(D2.alerts.find((x) => x.why && x.why[0] === 'svMe').lvl).toBe('high');
    const D3 = L.derive(seed(), 'u5', TS);
    expect(D3.alerts.some((x) => x.why && x.why[0] === 'svMe')).toBe(false);
  });
});

describe('匯入：看懂各種寫法', () => {
  test('日期：西元、民國、月/日、8 碼、Excel 日期序號、中文年月日', () => {
    expect(L.impDate('2026/12/1', NOW)).toBe('2026-12-01');
    expect(L.impDate('2026-12-01 00:00:00', NOW)).toBe('2026-12-01');
    expect(L.impDate('115/12/1', NOW)).toBe('2026-12-01');
    expect(L.impDate('12/1', NOW)).toBe('2026-12-01');
    expect(L.impDate('20261201', NOW)).toBe('2026-12-01');
    expect(L.impDate('45658', NOW)).toBe('2025-01-01');
    expect(L.impDate('2026年12月1日', NOW)).toBe('2026-12-01');
    expect(L.impDate('２０２６／１２／１', NOW)).toBe('2026-12-01');
    expect(L.impDate('2026/2/30', NOW)).toBe('');
    expect(L.impDate('明天', NOW)).toBe('');
  });
  test('時間：10:30、1030、10點半、Excel 的時間；時段「10:00-14:30」', () => {
    expect(L.impTime('10:30')).toBe(630);
    expect(L.impTime('10:30:00')).toBe(630);
    expect(L.impTime('1030')).toBe(630);
    expect(L.impTime('10點半')).toBe(630);
    expect(L.impTime('10點')).toBe(600);
    expect(L.impTime('0.4375')).toBe(630);
    expect(L.impTime('25:00')).toBeNull();
    expect(L.impTime('10:75')).toBeNull();
    expect(plain(L.impSpan('10:00-14:30'))).toEqual([600, 870]);
    expect(plain(L.impSpan('16:30～21:30'))).toEqual([990, 1290]);
  });
  test('數字：千分位、NT$、元、全形', () => {
    expect(L.impNum('NT$48,200')).toBe(48200);
    expect(L.impNum('１２３元')).toBe(123);
    expect(L.impNum('3.5')).toBe(3.5);
    expect(L.impNum('abc')).toBeNull();
  });
  test('名字：完全一樣 → 去掉括號 → 只有一個互相包含的', () => {
    expect(L.matchName(DEMO.ing, '滷肉').id).toBe('pork');
    expect(L.matchName(DEMO.menu, '手工水餃').id).toBe('m5');
    expect(L.matchName(DEMO.menu, '牛肉麵')).toBeNull(); // 紅燒、番茄兩種，不亂猜
  });
  test('表頭自動判斷：POS 報表前面有標題列也找得到；只有「品項、數量」時看名字是食材還是菜', () => {
    const pos = [['日日麵飯館 商品銷售報表'], ['列印時間 2026/12/07'], ['商品名稱', '數量', '銷售額'], ['紅燒牛肉麵', '35', '7000']];
    const R = L.impRead(DEMO, pos);
    expect(R.kind).toBe('sales');
    expect(R.head).toBe(2);
    expect(plain(R.raw[0])).toEqual({ line: 4, item: '紅燒牛肉麵', qty: '35', amt: '7000' });
    expect(L.impRead(DEMO, [['品項', '數量'], ['牛腱', '6.5'], ['拉麵條', '22']]).kind).toBe('counts');
    expect(L.impRead(DEMO, [['品項', '數量'], ['紅燒牛肉麵', '6'], ['滷肉飯套餐', '22']]).kind).toBe('sales');
    expect(L.impRead(DEMO, [['日期', '員工', '上班', '下班'], ['2026/12/14', '王小美', '10:30', '14:30']]).kind).toBe('shifts');
    expect(L.impRead(DEMO, [['日期', '營業額', '單數'], ['2026/10/01', '48200', '232']]).kind).toBe('days');
    expect(L.impRead(DEMO, [['菜名', '食材', '用量'], ['紅燒牛肉麵', '牛腱', '0.12']]).kind).toBe('recipes');
    expect(L.impRead(DEMO, [['a', 'b'], ['1', '2']])).toBeNull();
  });
});

describe('匯入：每一種資料、預覽、復原', () => {
  const imp = (st, table, kind, extra, me) => {
    const R = L.impRead(st, table, kind);
    return act(st, 'importData', { kind: R.kind, rows: R.raw, file: 'test.csv', ...extra }, me || 'u2');
  };
  test('每道菜銷售：新的菜加進菜單（售價＝金額 ÷ 數量）；同一天再匯一次用新的數字；合計列略過；復原', () => {
    const st = seed();
    const t = [['日期', '品項', '數量', '金額'], ['2026/12/06', '紅燒牛肉麵', '40', '8000'], ['2026/12/06', '麻辣臭豆腐', '12', '1440'], ['2026/12/06', '合計', '52', '9440']];
    const P = L.impRows(st, 'sales', L.impRead(st, t).raw, NOW, {});
    expect(P.rows).toHaveLength(2);
    expect(P.skip.map((x) => x.why)).toEqual(['合計列']);
    expect(P.add).toEqual(['麻辣臭豆腐']);
    expect(L.impSum(P)).toBe('12/6（日）・2 道菜・共 52 份');
    const before = st.items['2026-12-06'].m1;
    expect(imp(st, t)).toBe('已匯入每道菜銷售 2 列，略過 1 列，菜單新增 1 道');
    const m = L.matchName(st.menu, '麻辣臭豆腐');
    expect(m.price).toBe(120);
    expect(st.items['2026-12-06'].m1).toBe(40);
    expect(st.items['2026-12-06'][m.id]).toBe(12);
    imp(st, t);
    expect(st.items['2026-12-06'].m1).toBe(40); // 不會變成 80
    expect(st.menu.filter((x) => x.name === '麻辣臭豆腐')).toHaveLength(1);
    const id = st.imports[0].id;
    act(st, 'importUndo', { id }, 'u2');
    act(st, 'importUndo', { id: st.imports[1].id }, 'u2');
    expect(st.items['2026-12-06'].m1).toBe(before);
    expect(L.matchName(st.menu, '麻辣臭豆腐')).toBeNull();
    expect(oops(() => act(st, 'importUndo', { id }, 'u2'))).toMatch('已經復原過');
  });
  test('報表沒有日期欄：用選的那一天；沒選就看不懂', () => {
    const st = seed();
    const t = [['商品名稱', '數量'], ['紅燒牛肉麵', '33'], ['滷肉飯套餐', '29']];
    expect(oops(() => imp(st, t))).toMatch('沒有日期');
    expect(imp(st, t, null, { date: '2026-12-05' })).toMatch('已匯入每道菜銷售 2 列');
    expect(st.items['2026-12-05'].m3).toBe(29);
  });
  test('日結：已經有日結的日子略過、不蓋掉；還沒到的日子略過；復原只拿掉匯入的', () => {
    const st = seed();
    const t = [['日期', '營業額', '單數', '內用', '外帶', '外送'], ['2026/12/06', '1', '1', '', '', ''], ['2026/10/01', '48,200', '232', '26000', '13500', '8700'], ['2026/12/20', '1', '1']];
    const old = st.sales['2026-12-06'].rev;
    expect(imp(st, t)).toBe('已匯入日結 1 列，略過 2 列');
    expect(st.sales['2026-12-06'].rev).toBe(old);
    expect(plain(st.sales['2026-10-01'])).toMatchObject({ rev: 48200, orders: 232, ch: [26000, 13500, 8700], note: '匯入' });
    act(st, 'importUndo', { id: st.imports[0].id }, 'u2');
    expect(st.sales['2026-10-01']).toBeUndefined();
    expect(st.sales['2026-12-06'].rev).toBe(old);
  });
  test('班表：下週的班變草稿；找不到的員工列出來；和已排的班重疊略過；復原', () => {
    const st = seed();
    clearNext(st);
    const t = [['日期', '員工', '時間'], ['2026/12/14', '王小美', '10:30-14:30'], ['2026/12/14', '林志豪', '16:30-21:30'], ['2026/12/14', '王小美', '11:00-13:00'], ['2026/12/15', '路人甲', '10:00-14:00'], ['2026/12/01', '王小美', '10:00-14:00']];
    const P = L.impRows(st, 'shifts', L.impRead(st, t).raw, NOW, {});
    expect(P.unknown).toEqual(['路人甲']);
    expect(P.skip.map((x) => x.why)).toEqual(['過去的日子']);
    expect(imp(st, t)).toBe('已匯入班表 2 列，略過 3 列');
    expect(nextWeek(st).map((x) => [x.sid, x.s, x.e, x.draft])).toEqual([['u4', 630, 870, true], ['u3', 990, 1290, true]]);
    expect(st.imports[0].why).toEqual(expect.arrayContaining([['過去的日子', 1], ['和已排的班重疊', 1]]));
    expect(msgsTo(st, 'manager')[0]).toMatch('都是草稿');
    act(st, 'importUndo', { id: st.imports[0].id }, 'u2');
    expect(nextWeek(st)).toHaveLength(0);
  });
  test('配方：改原本的菜、新增沒有的菜、售價跟著改；復原回到原本的配方', () => {
    const st = seed();
    const t = [['菜名', '食材', '用量', '售價'], ['紅燒牛肉麵', '牛腱', '0.15', '220'], ['紅燒牛肉麵', '拉麵條', '0.2', ''], ['牛肉炒飯', '牛腱', '0.08', '160'], ['牛肉炒飯', '白米', '0.2', ''], ['牛肉炒飯', '神秘醬', '1', '']];
    expect(imp(st, t)).toBe('已匯入配方 4 列，略過 1 列，菜單新增 1 道');
    const m1 = st.menu.find((x) => x.id === 'm1');
    expect(plain(m1.rec)).toEqual({ beef: 0.15, noodle: 0.2 });
    expect(m1.price).toBe(220);
    expect(plain(L.matchName(st.menu, '牛肉炒飯').rec)).toEqual({ beef: 0.08, rice: 0.2 });
    act(st, 'importUndo', { id: st.imports[0].id }, 'u2');
    expect(plain(st.menu.find((x) => x.id === 'm1').rec)).toEqual(plain(DEMO.menu.find((x) => x.id === 'm1').rec));
    expect(st.menu.find((x) => x.id === 'm1').price).toBe(200);
    expect(L.matchName(st.menu, '牛肉炒飯')).toBeNull();
  });
  test('盤點：等於做一次盤點；復原把庫存改回來；之後又盤點過就不能復原', () => {
    const st = seed();
    const b = st.ing.find((x) => x.id === 'beef').stock;
    const n = st.counts.length;
    expect(imp(st, [['食材', '實盤'], ['牛腱', '6.5'], ['拉麵條', '22']])).toBe('已匯入盤點 2 列');
    expect(st.ing.find((x) => x.id === 'beef').stock).toBe(6.5);
    expect(st.counts).toHaveLength(n + 1);
    act(st, 'importUndo', { id: st.imports[0].id }, 'u2');
    expect(st.ing.find((x) => x.id === 'beef').stock).toBe(b);
    expect(st.counts).toHaveLength(n);
    imp(st, [['食材', '實盤'], ['牛腱', '6.5']]);
    act(st, 'count', { vals: { noodle: 20 } }, 'u2');
    expect(oops(() => act(st, 'importUndo', { id: st.imports[0].id }, 'u2'))).toMatch('之後又盤點過');
  });
  test('只有店長以上能匯入；一次最多 2000 列；沒有可以匯入的會說第幾列哪裡不對', () => {
    const st = seed();
    expect(oops(() => imp(st, [['食材', '實盤'], ['牛腱', '6.5']], null, null, 'u3'))).toMatch('角色不能');
    const rows = Array.from({ length: L.IMP_MAX + 1 }, () => ({ item: '牛腱', qty: '1' }));
    expect(oops(() => act(st, 'importData', { kind: 'counts', rows }, 'u2'))).toMatch('一次最多 2000 列');
    expect(oops(() => imp(st, [['日期', '營業額', '單數'], ['昨天', '1', '1']]))).toBe('沒有可以匯入的資料：第 2 列日期看不懂');
    expect(oops(() => act(st, 'importData', { kind: 'xxx', rows: [{}] }, 'u2'))).toBe('不認得這種資料');
  });
  test('匯入紀錄最多留 20 筆', () => {
    const st = seed();
    for (let k = 0; k < 22; k += 1) imp(st, [['食材', '實盤'], ['牛腱', String(5 + k / 10)]]);
    expect(st.imports).toHaveLength(20);
  });
});

describe('菜單與配方', () => {
  test('新增、改配方、同名不行、刪除；配方只留對得到的食材', () => {
    const st = seed();
    expect(act(st, 'menuSave', { name: '牛肉炒飯', price: '160', rec: [['beef', '0.08'], ['rice', '0.2'], ['nope', '1'], ['veg', '']] }, 'u2')).toBe('已儲存 牛肉炒飯');
    const m = L.matchName(st.menu, '牛肉炒飯');
    expect(plain(m.rec)).toEqual({ beef: 0.08, rice: 0.2 });
    expect(oops(() => act(st, 'menuSave', { name: '牛肉炒飯', price: 1 }, 'u2'))).toBe('菜單已經有這道菜');
    expect(oops(() => act(st, 'menuSave', { name: '', price: 1 }, 'u2'))).toBe('請填菜名');
    act(st, 'menuSave', { id: m.id, name: '牛肉炒飯', price: 170, rec: { beef: 0.1 } }, 'u2');
    expect(plain(L.matchName(st.menu, '牛肉炒飯'))).toMatchObject({ price: 170, rec: { beef: 0.1 } });
    act(st, 'menuRemove', { id: m.id }, 'u2');
    expect(L.matchName(st.menu, '牛肉炒飯')).toBeNull();
    expect(oops(() => act(st, 'menuSave', { name: 'x', price: 1 }, 'u3'))).toMatch('角色不能');
  });
  test('每道菜的銷售：近 7 天份數、占比、和前 7 天比', () => {
    const X = L.dishStats(DEMO, NOW, 7);
    expect(X.days).toHaveLength(7);
    expect(X.prevDays).toHaveLength(7);
    expect(X.list[0].qty).toBeGreaterThanOrEqual(X.list[1].qty);
    expect(X.list.reduce((a, m) => a + m.share, 0)).toBeCloseTo(1, 5);
    expect(X.all).toBeCloseTo(X.list.reduce((a, m) => a + m.qty, 0), 0);
    const use = L.recUse(DEMO, '2026-12-06');
    const it = DEMO.items['2026-12-06'];
    expect(use.beef).toBeCloseTo((it.m1 + it.m2) * 0.12, 5);
  });
});

describe('叫貨建議：實際用量、照銷售、老手經驗', () => {
  const P = L.orderPlan(DEMO, NOW);
  const of = (iid) => P.find((p) => p.iid === iid);
  test('每項食材都算得出來：實際（盤點）優先，沒有就照銷售，再沒有就補到標準量', () => {
    expect(P).toHaveLength(DEMO.ing.length);
    P.forEach((p) => {
      expect(['count', 'sales', 'par']).toContain(p.by);
      expect(Number.isFinite(p.sug)).toBe(true);
      expect(p.sug).toBeGreaterThanOrEqual(0);
      if (p.sug) expect(Math.abs(p.sug / p.step - Math.round(p.sug / p.step))).toBeLessThan(1e-6);
    });
    const b = of('beef');
    expect(b.by).toBe('count');
    expect(b.cnt.n).toBeGreaterThanOrEqual(2);
    expect(b.sal.n).toBeGreaterThanOrEqual(2);
    expect(b.cover).toBe(2);
    expect(of('rice').cover).toBe(3); // 隔天才到的多撐一天
  });
  test('建議量＝(每單用量 × 預估單量 ＋ 安全量 − 庫存 − 在途) × 老手調整，照叫貨單位進位', () => {
    const b = of('beef');
    expect(b.need).toBeCloseTo(b.rate * b.fcN + b.i.safety - b.stock - b.inQty, 6);
    expect(b.kBy).toBe('set');
    expect(b.k).toBeCloseTo(1.1, 6);
    expect(b.raw).toBeCloseTo(Math.max(0, b.need) * 1.1, 6);
    expect(b.sug).toBe(b.raw > 0 ? Math.ceil(Math.round((b.raw / b.step) * 100) / 100) * b.step : 0);
  });
  test('實際比照銷售算的多：差異算得出來（試用資料的牛腱多 1 成多）', () => {
    const b = of('beef');
    expect(b.gap).toBeCloseTo(b.cnt.per / b.sal.per - 1, 6);
    expect(b.gap).toBeGreaterThan(0.05);
  });
  test('習慣：過去實際叫的 ÷ 建議，3 次以上取中位數（0.7–1.5）', () => {
    expect(of('leg').kBy).toBe('hab');
    expect(of('leg').k).toBeCloseTo(1.1, 6);
    expect(L.habitOf({ hab: [1.2, 1.3] })).toBeNull();
    expect(L.habitOf({ hab: [3, 3, 3] })).toBe(1.5);
    expect(L.habitOf({ hab: [0.1, 0.5, 0.6] })).toBe(0.7);
  });
  test('照建議叫貨：記下建議量和備註；沒有固定調整的會記成習慣', () => {
    const st = seed();
    const p = L.orderPlan(st, NOW).find((x) => x.iid === 'veg');
    const n = st.pos.length;
    const q = p.sug ? p.sug + 1 : 3;
    expect(act(st, 'orderPlan', { items: [{ iid: 'veg', qty: q, note: '颱風前多叫' }, { iid: 'beef', qty: 0 }] }, 'u2')).toMatch('已叫 1 項');
    const po = st.pos[st.pos.length - 1];
    expect(st.pos).toHaveLength(n + 1);
    expect(plain(po)).toMatchObject({ iid: 'veg', qty: q, sug: p.sug, note: '颱風前多叫', st: 'sent' });
    if (p.sug) expect(st.ing.find((x) => x.id === 'veg').hab.slice(-1)[0]).toBeCloseTo(Math.round((q / (p.raw / p.k)) * 100) / 100, 2);
    expect(oops(() => act(st, 'orderPlan', { items: [] }, 'u2'))).toBe('沒有要叫的品項');
  });
  test('記經驗：固定多叫／少叫幾 %（-50 到 +100）、備註；清空回到照習慣', () => {
    const st = seed();
    expect(oops(() => act(st, 'ingTip', { iid: 'veg', adj: 120 }, 'u2'))).toMatch('-50% 到 +100%');
    act(st, 'ingTip', { iid: 'veg', adj: '-10', tip: '雨天少叫' }, 'u2');
    expect(plain(st.ing.find((x) => x.id === 'veg'))).toMatchObject({ adj: -10, tip: '雨天少叫' });
    expect(L.orderPlan(st, NOW).find((x) => x.iid === 'veg').k).toBeCloseTo(0.9, 6);
    act(st, 'ingTip', { iid: 'veg', adj: '', tip: '' }, 'u2');
    expect(st.ing.find((x) => x.id === 'veg').adj).toBeUndefined();
    expect(st.ing.find((x) => x.id === 'veg').tip).toBeUndefined();
  });
});

describe('說的或打字盤點', () => {
  test('中文數字', () => {
    expect(L.cnNum('十二')).toBe(12);
    expect(L.cnNum('兩百五十')).toBe(250);
    expect(L.cnNum('三點五')).toBe(3.5);
    expect(L.cnNum('一千零五')).toBe(1005);
    expect(L.cnNum('二十')).toBe(20);
  });
  test('一句話裡好幾項、數字在前或在後、斤和克和毫升換算、聽不懂的列出來', () => {
    const P = L.parseCount('牛腱三點五公斤、拉麵條 二十，雞腿80支 滷蛋兩百五十 青菜一斤半 冬瓜紅茶基底 500 毫升、不知道 12', DEMO.ing);
    expect(plain(P.vals)).toEqual({ beef: 3.5, noodle: 20, leg: 80, egg: 250, veg: 0.9, tea: 0.5 });
    expect(P.miss).toEqual(['不知道 12']);
    expect(plain(L.parseCount('還有 3 公斤牛腱', DEMO.ing).vals)).toEqual({ beef: 3 });
    expect(plain(L.parseCount('牛腱3.5拉麵條20', DEMO.ing).vals)).toEqual({ beef: 3.5, noodle: 20 });
    expect(plain(L.parseCount('滷肉 500 克', DEMO.ing).vals)).toEqual({ pork: 0.5 });
  });
});

describe('行銷：活動成效、推薦', () => {
  test('活動成效：活動期間每天和開始前 4 週的同一個星期幾比', () => {
    const st = seed();
    const from = '2026-11-30';
    // 開始前 4 週：每天 200 單、40,000 元；活動期間：每天 220 單、44,000 元
    for (let k = 1; k <= 28; k += 1) { const d = L.addDays(from, -k); st.sales[d] = { ...(st.sales[d] || {}), orders: 200, rev: 40000, ch: [40000, 0, 0] }; }
    for (let k = 0; k < 7; k += 1) { const d = L.addDays(from, k); st.sales[d] = { ...(st.sales[d] || {}), orders: 220, rev: 44000, ch: [44000, 0, 0] }; }
    act(st, 'campStart', { mk: 'gbp', from, to: '2026-12-06', cost: 0 }, 'u2');
    const E = L.campEffect(st, st.camps[0], NOW);
    expect(E.n).toBe(7);
    expect(E.lift).toBe(140);
    expect(E.liftPct).toBeCloseTo(0.1, 6);
    expect(E.revLift).toBe(28000);
    expect(E.gross).toBe(Math.round(28000 * (1 - E.food)));
    expect(E.net).toBe(E.gross);
    expect(E.running).toBe(false);
    expect(E.other.map((x) => x.mk).sort()).toEqual(['ads', 'hero', 'review']);
  });
  test('開始活動：有花錢的同時記到支出（可以不記）；開始日、花費要合理；結束', () => {
    const st = seed();
    const n = st.exp.length;
    act(st, 'campStart', { mk: 'ads', cost: '3000' }, 'u2');
    expect(st.exp).toHaveLength(n + 1);
    expect(plain(st.exp[st.exp.length - 1])).toMatchObject({ cat: 'mkt', amt: 3000 });
    expect(st.camps[0].exp).toBe(1);
    act(st, 'campStart', { mk: 'kol', cost: 1000, exp: false }, 'u2');
    expect(st.exp).toHaveLength(n + 1);
    expect(oops(() => act(st, 'campStart', { mk: 'ads', cost: -1 }, 'u2'))).toMatch('花費要在');
    expect(oops(() => act(st, 'campStart', { mk: 'ads', from: '2026-01-01' }, 'u2'))).toMatch('開始日要在');
    expect(oops(() => act(st, 'campStart', {}, 'u2'))).toBe('請選策略或填活動名稱');
    act(st, 'campEnd', { id: st.camps[0].id }, 'u2');
    expect(st.camps[0].to).toBe(NOW.date);
    act(st, 'campDel', { id: st.camps[0].id }, 'u2');
    expect(st.camps.some((x) => x.mk === 'kol')).toBe(false);
  });
  test('照店裡的資料推薦：最冷的那天、雨天、賣得少的菜；進行中的同一種活動不推薦；出餐慢的客訴先提醒', () => {
    const R = L.mktRecs(DEMO, NOW);
    const ids = R.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['weekday', 'combo']));
    expect(ids).not.toContain('review'); // 試用資料的評論邀請活動還在進行
    expect(ids).not.toContain('hero'); // IG 招牌菜短影音也還在進行
    R.forEach((x) => { expect(x.why.length).toBeGreaterThan(0); expect(L.mktOf(x.mk)).not.toBeNull(); });
    expect(R.map((x) => x.score)).toEqual(R.map((x) => x.score).slice().sort((a, b) => b - a));
    const st = seed();
    st.camps = [];
    const R2 = L.mktRecs(st, NOW);
    expect(R2.find((x) => x.id === 'hero').title).toMatch(/^主打招牌：/);
    expect(R2.find((x) => x.id === 'hero').title).not.toMatch('紅茶');
  });
  test('策略庫：線上和線下都有，每個都有做法和要看的數字', () => {
    expect(L.MKT.filter((x) => x.ch === 'online').length).toBeGreaterThanOrEqual(5);
    expect(L.MKT.filter((x) => x.ch === 'offline').length).toBeGreaterThanOrEqual(5);
    L.MKT.forEach((x) => { expect(x.how.length).toBeGreaterThan(0); expect(x.kpi).toBeTruthy(); expect(x.cost).toBeTruthy(); });
    expect(new Set(L.MKT.map((x) => x.id)).size).toBe(L.MKT.length);
  });
});

describe('員工看得到什麼', () => {
  test('員工看不到別人的問卷備註、照問卷排班紀錄、匯入紀錄、行銷活動、叫貨經驗', () => {
    const st = seed();
    clearNext(st);
    act(st, 'surveyRun', { mon: MON }, 'u2');
    const v = L.visible(st, 'u3');
    expect(v.survey[MON].ans.u5).toEqual({ d: st.survey[MON].ans.u5.d, max: 20 });
    expect(v.survey[MON].ans.u3.note).toBe(st.survey[MON].ans.u3.note);
    expect(v.survey[MON].run).toBeUndefined();
    expect(v.imports).toEqual([]);
    expect(v.camps).toEqual([]);
    expect(v.ing.some((i) => i.tip || i.adj != null || i.hab)).toBe(false);
    expect(st.survey[MON].ans.u5.note).toBe('週四期末考'); // 原本的資料不動
    const m = L.visible(st, 'u2');
    expect(m.imports.length).toBeGreaterThan(0);
    expect(m.ing.find((i) => i.id === 'beef').adj).toBe(10);
  });
  test('太舊的每道菜銷售、問卷會清掉', () => {
    const st = seed();
    st.items['2025-01-01'] = { m1: 1 };
    st.survey['2025-01-06'] = { due: '2025-01-01', ans: {}, by: 'u2' };
    L.prune(st, NOW);
    expect(st.items['2025-01-01']).toBeUndefined();
    expect(st.survey['2025-01-06']).toBeUndefined();
    expect(st.survey[MON]).toBeTruthy();
  });
});

describe('數字說明', () => {
  const D = L.derive(DEMO, 'u2', TS);
  const st = DEMO;
  const keys = [
    ['svDone', MON], ['svAns', `${MON}|u5`], ['svMe', MON], ['svClash', MON], ['imp', 'IM-1'], ['dishAll', ''], ['dish', 'm1'],
    ['plan', 'beef'], ['plan', 'leg'], ['plan', 'rice'], ['planGap', 'beef'], ['camp', 'MK-1'], ['camp', 'MK-2'], ['camp', 'MK-3'],
    ...L.mktRecs(st, NOW).map((x) => ['mktRec', x.id]),
  ];
  test.each(keys)('%s %s：有標題、怎麼算、原因，沒有 NaN／undefined，往下點的也算得出來', (k, a) => {
    const n = L.why(st, D, k, a);
    expect(n).not.toBeNull();
    expect(n.title).toBeTruthy();
    expect(n.calc.length).toBeGreaterThan(0);
    expect(n.why.length).toBeGreaterThan(0);
    expect(JSON.stringify(n)).not.toMatch(/NaN|undefined|Infinity/);
    n.from.concat(n.to).forEach((r) => expect(L.why(st, D, r.k, r.a)).not.toBeNull());
  });
  test('照問卷排班之後的說明', () => {
    const s2 = seed();
    clearNext(s2);
    act(s2, 'surveyRun', { mon: MON }, 'u2');
    const n = L.why(s2, L.derive(s2, 'u2', TS), 'svRun', MON);
    expect(n.value).toMatch(/個時段|都夠/);
    expect(n.calc.join('')).toMatch(/\d+ 個班/);
    expect(JSON.stringify(n)).not.toMatch(/NaN|undefined/);
  });
  test('今日預估：說明拿來做排班、備料、叫貨', () => {
    const n = L.why(st, D, 'fc', NOW.date);
    expect(n.why.join('')).toMatch('這個數字拿來做三件事');
  });
});
