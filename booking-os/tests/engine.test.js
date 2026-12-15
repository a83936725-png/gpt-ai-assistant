/* 預約成交中樞的規則引擎：預約、LINE 綁定、自動通知、確認出席、改約、收件匣、診斷、諮詢結果、匯入、範例資料。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'booking-os', 'js');
const ctx = vm.createContext({ console });
['engine.js', 'demo.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { BK, BKDemo } = ctx;
const { MIN, HOUR, DAY } = BK;
const MON = new Date(2026, 11, 14, 9, 0).getTime(); // 2026/12/14 週一 09:00
const at = (days, hhmm) => BK.at(BK.dayStart(MON) + days * DAY + 2 * HOUR, hhmm);
const fresh = () => BK.blank(MON - 30 * DAY);
const book = (st, x, now = MON) => BK.book(st, {
  name: '測試', phone: '0912-555-900', serviceId: 'eve', staffId: 'coco', startAt: at(1, '14:00'), ...x,
}, now);
const run = (st, from, to) => { const out = []; for (let t = from; t <= to; t += 10 * MIN) out.push(...BK.tick(st, t)); return out; };

describe('預約', () => {
  test('預約成功：建立客戶、6 碼預約碼、階段變成已預約', () => {
    const st = fresh();
    const { b, c } = book(st, { brand: '小店', revenue: 'r2', problem: 'growth' });
    expect(b.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(c.stage).toBe('booked');
    expect(c.phone).toBe('0912555900');
    expect(BK.findCode(`你好 我的預約碼是 ${b.code.toLowerCase()}`)).toBe(b.code);
  });

  test('同一個時段同一位顧問只能約一次；說明會可以多人', () => {
    const st = fresh();
    book(st);
    expect(() => book(st, { phone: '0912-555-901' })).toThrow('剛被約走');
    const sem = BK.slots(st, 'seminar', '', MON, 3)[0].times[0].at;
    book(st, { serviceId: 'seminar', staffId: 'kim', startAt: sem, phone: '0912-555-902' });
    book(st, { serviceId: 'seminar', staffId: 'kim', startAt: sem, phone: '0912-555-903' });
    expect(st.bookings.filter((b) => b.startAt === sem)).toHaveLength(2);
  });

  test('太近的時間、沒有聯絡方式都會擋下來', () => {
    const st = fresh();
    expect(() => book(st, { startAt: MON + 30 * MIN })).toThrow('太近');
    expect(() => book(st, { phone: '', email: '' })).toThrow('手機或 Email');
  });

  test('同一支手機再預約，合併成同一位客戶', () => {
    const st = fresh();
    const a = book(st);
    const b = book(st, { startAt: at(2, '10:00'), name: '測試二' });
    expect(b.c.id).toBe(a.c.id);
    expect(st.customers).toHaveLength(1);
  });
});

describe('LINE 綁定與自動通知', () => {
  test('30 分鐘內傳預約碼：確認訊息用 LINE 送；顧問收到新預約通知', () => {
    const st = fresh();
    const { b, c } = book(st);
    BK.tick(st, MON);
    expect(st.messages.filter((m) => m.to === 'customer')).toHaveLength(0); // 還沒有 LINE，先等
    expect(st.messages.find((m) => m.to === 'staff' && m.staffId === 'coco').text).toContain('新預約');
    const r = BK.bindLine(st, `預約碼 ${b.code}`, 'U0123456789abcdef0123456789abcdef', '小測', MON + 5 * MIN);
    expect(r.c).toBe(c);
    BK.tick(st, MON + 6 * MIN);
    const m = st.messages.find((x) => x.ruleId === 'r1');
    expect(m.status).toBe('queued');
    expect(m.text).toContain(`#form-${b.code}`);
  });

  test('一直沒綁 LINE：開客服待辦，附上要通知的內容', () => {
    const st = fresh();
    book(st);
    run(st, MON, MON + HOUR);
    const t = st.tasks.find((x) => x.kind === 'nolink');
    expect(t.role).toBe('cs');
    expect(t.text).toContain('已幫你預約');
  });

  test('先加好友、後預約：傳預約碼時把兩筆資料合併', () => {
    const st = fresh();
    BK.follow(st, 'Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'LINE 名字', MON - DAY);
    const { b } = book(st);
    expect(st.customers).toHaveLength(2);
    const r = BK.bindLine(st, b.code, 'Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '', MON);
    expect(st.customers).toHaveLength(1);
    expect(r.c.lineUid).toBe('Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(r.c.stage).toBe('booked');
  });

  test('前一天、前一小時提醒；改約後照新時間重排', () => {
    const st = fresh();
    const { b } = book(st, { lineUid: 'Ubbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' });
    run(st, MON, b.startAt - 30 * MIN);
    expect(st.messages.filter((m) => m.ruleId === 'r3' || m.ruleId === 'r4')).toHaveLength(2);
    const later = at(3, '15:30');
    const from = b.startAt - 20 * MIN;
    BK.reschedule(st, b.id, later, from);
    run(st, from, later - 30 * MIN);
    expect(st.messages.filter((m) => m.ruleId === 'r3')).toHaveLength(2);
  });

  test('陪跑：沒填表單才提醒；填了就把摘要送給 KIM', () => {
    const st = fresh();
    const start = at(5, '19:30'); // 週六
    const a = book(st, {
      serviceId: 'coach', staffId: 'kim', startAt: start, lineUid: 'Uccccccccccccccccccccccccccccccc1',
    });
    const b = book(st, {
      serviceId: 'coach', staffId: 'kim', startAt: start, phone: '0912-555-950', lineUid: 'Uccccccccccccccccccccccccccccccc2',
    });
    BK.submitForm(st, a.b.code, { pain: '新品回購率低', revenue: '100–1000 萬' }, MON + HOUR);
    run(st, MON, start - 12 * HOUR);
    expect(st.messages.filter((m) => m.ruleId === 'r12').map((m) => m.customerId)).toEqual([b.c.id]);
    expect(st.tasks.filter((x) => x.ruleId === 'r13')).toHaveLength(1);
    const kim = st.messages.find((m) => m.ruleId === 'r14');
    expect(kim.staffId).toBe('kim');
    expect(a.c.revenue).toBe('r2');
  });
});

describe('諮詢結果', () => {
  test('還沒成交：隔天、第 3 天、第 7 天送培育訊息，第 7 天交回成交師', () => {
    const st = fresh();
    const { b, c } = book(st, { lineUid: 'Udddddddddddddddddddddddddddddddd', problem: 'price' });
    BK.addMeeting(st, { bookingId: b.id, text: '客戶：最大的問題是客人太少\n客戶：課程有點貴，我要再想想' }, b.startAt + HOUR);
    BK.outcome(st, b.id, { result: 'lost', reason: '價格' }, b.startAt + HOUR);
    expect(c.stage).toBe('nurture');
    run(st, b.startAt + HOUR, b.startAt + 8 * DAY);
    const ids = st.messages.filter((m) => m.ruleId && m.to === 'customer').map((m) => m.ruleId);
    expect(ids).toEqual(expect.arrayContaining(['r7', 'r8', 'r9']));
    expect(st.messages.find((m) => m.ruleId === 'r7').text).toContain('【卡關】');
    expect(st.tasks.find((x) => x.ruleId === 'r10').role).toBe('closer');
  });

  test('培育中途成交：剩下的培育訊息不再送', () => {
    const st = fresh();
    const { b, c } = book(st, { lineUid: 'Ueeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee' });
    BK.outcome(st, b.id, { result: 'lost', reason: '時機還沒到' }, b.startAt + HOUR);
    run(st, b.startAt + HOUR, b.startAt + 2 * DAY);
    BK.buy(st, c.id, 'course', 0, b.startAt + 2 * DAY);
    run(st, b.startAt + 2 * DAY, b.startAt + 9 * DAY);
    expect(st.messages.some((m) => m.ruleId === 'r8' || m.ruleId === 'r9')).toBe(false);
    expect(c.stage).toBe('won');
    expect(st.purchases[0].amount).toBe(39800);
  });

  test('成交看板拖到培育中：有出席紀錄就記成還沒成交', () => {
    const st = fresh();
    const { b, c } = book(st);
    BK.attend(st, b.id, b.startAt + HOUR);
    BK.move(st, c.id, 'nurture', { reason: '價格' }, b.startAt + HOUR);
    expect(b.result).toBe('lost');
    expect(b.reason).toBe('價格');
  });

  test('逐字稿整理成重點和標籤', () => {
    const s = BK.summarize('客戶：目前一個月營收大概 45 萬\n客戶：最大的問題是平日客人太少\n客戶：四萬塊有點貴，我要跟老婆討論\n顧問：下週我們再約一次');
    expect(s.points.現況[0]).toContain('45 萬');
    expect(s.points.卡關[0]).toContain('客人太少');
    expect(s.tags).toEqual(expect.arrayContaining(['價格顧慮', '需跟人討論']));
  });

  test('成交分數在 0 到 100 之間，營業額越高越前面', () => {
    const st = fresh();
    const big = book(st, { revenue: 'r4', phone: '0912-555-911' }).c;
    const small = book(st, { revenue: 'r1', phone: '0912-555-912', startAt: at(2, '14:00') }).c;
    const [x, y] = [BK.score(st, big, MON).n, BK.score(st, small, MON).n];
    expect(x).toBeGreaterThan(y);
    expect(x).toBeLessThanOrEqual(100);
    expect(BK.priority(st, MON)[0].c).toBe(big);
  });
});

describe('匯入建檔', () => {
  test('CSV：引號、全形逗號內容、BOM 都讀得懂', () => {
    const rows = BK.parseCSV('﻿姓名,備註\n"王小明","有逗號,也有""引號"""\n');
    expect(rows).toEqual([['姓名', '備註'], ['王小明', '有逗號,也有"引號"']]);
  });

  test('名單、表單回覆合併成同一位，營業額和日期換算正確', () => {
    const st = fresh();
    const go = (kind) => {
      const [h, ...rows] = BK.parseCSV(BK.SAMPLES[kind]);
      return BK.importRows(st, kind, h, rows, BK.guessMap(h, kind), MON);
    };
    expect(go('leads').created).toBe(3);
    const rep = go('forms');
    expect(rep.merged).toBe(2);
    expect(rep.created).toBe(0);
    const c = st.customers.find((x) => x.name === '高振宇');
    expect(c.revenue).toBe('r3');
    expect(Object.keys(c.fields)).toEqual(expect.arrayContaining(['想解決的一件事', '團隊人數']));
    expect(BK.parseDate('2026/12/12 下午 3:21:08', MON)).toBe(new Date(2026, 11, 12, 15, 21).getTime());
    go('bookings');
    go('purchases');
    expect(c.stage).toBe('won');
    expect(BK.tick(st, MON)).toEqual([]); // 匯入的舊預約不會觸發自動訊息
  });
});

describe('確認出席、改約、LINE 收件匣、診斷', () => {
  const bind = (st, b, uid, now = MON + MIN) => BK.receive(st, uid, `預約碼 ${b.code}`, '', now);

  test('LINE 回覆：預約碼綁定、「確認出席」自動確認、「我要改時間」回改約連結、其他進收件匣', () => {
    const st = fresh();
    const { b, c } = book(st);
    const r1 = bind(st, b, 'Uaaa');
    expect(r1.kind).toBe('bind');
    expect(c.lineUid).toBe('Uaaa');
    expect(r1.reply).toMatch('綁定成功');
    const r2 = BK.receive(st, 'Uaaa', '確認出席！', '', MON + HOUR);
    expect(r2.kind).toBe('confirm');
    expect(b.confirmedAt).toBe(MON + HOUR);
    const r3 = BK.receive(st, 'Uaaa', '我要改時間', '', MON + 2 * HOUR);
    expect(r3.kind).toBe('change');
    expect(r3.reply).toContain(`#my-${b.code}`);
    expect(BK.unread(st)).toBe(0); // 系統處理掉的不用人回
    BK.receive(st, 'Uaaa', '請問可以帶合夥人嗎？', '', MON + 3 * HOUR);
    expect(BK.unread(st)).toBe(1);
    expect(BK.unread(st, c.id)).toBe(1);
    expect(BK.readAll(st, c.id)).toBe(1);
    expect(BK.unread(st)).toBe(0);
    expect(st.messages.filter((m) => m.auto)).toHaveLength(3);
  });

  test('開始前 3 小時內才說要改時間：不給連結，留在收件匣給人回', () => {
    const st = fresh();
    const { b, c } = book(st);
    bind(st, b, 'Uaaa');
    const r = BK.receive(st, 'Uaaa', '我要改時間', '', b.startAt - 2 * HOUR);
    expect(r.kind).toBe('msg');
    expect(r.reply).toMatch('顧問');
    expect(r.reply).not.toContain('#my-');
    expect(BK.unread(st, c.id)).toBe(1);
  });

  test('前一天提醒附確認按鈕；3 小時前還沒確認才開客服待辦，沒 LINE 的不重複開', () => {
    const st = fresh();
    const a = book(st);
    const b = book(st, { phone: '0912-555-901', startAt: at(1, '15:30') });
    const n = book(st, { phone: '0912-555-902', startAt: at(1, '19:30') }); // 沒有 LINE
    bind(st, a.b, 'Ua');
    bind(st, b.b, 'Ub');
    run(st, MON, a.b.startAt - DAY + 10 * MIN);
    expect(st.messages.find((m) => m.bookingId === a.b.id && m.quick).quick).toEqual(['確認出席', '我要改時間']);
    expect(BK.upcoming(st, MON + HOUR).some((u) => u.rule.id === 'r18' && u.booking.id === n.b.id)).toBe(false);
    BK.receive(st, 'Ua', '確認出席', '', a.b.startAt - 20 * HOUR);
    run(st, a.b.startAt - 20 * HOUR, n.b.startAt - 2 * HOUR);
    expect(st.tasks.filter((t) => t.ruleId === 'r18').map((t) => t.customerId)).toEqual([b.c.id]);
  });

  test('後台改約通知客戶；客戶自己改約通知顧問；開始前 3 小時鎖住', () => {
    const st = fresh();
    const { b } = book(st);
    bind(st, b, 'Ua');
    book(st, { phone: '0912-555-901', startAt: at(2, '11:30') });
    expect(BK.canMove(st, b.id, at(2, '10:00'), MON)).toBe(true);
    expect(BK.canMove(st, b.id, at(2, '11:30'), MON)).toBe(false); // COCO 那時有別人
    expect(BK.canMove(st, b.id, b.startAt, MON)).toBe(false);
    BK.confirm(st, b.id, MON + 30 * MIN);
    BK.reschedule(st, b.id, at(2, '10:00'), MON + HOUR);
    expect(b.confirmedAt).toBe(0); // 新時間要重新確認
    const toCust = st.messages.filter((m) => m.to === 'customer' && m.bookingId === b.id).pop();
    expect(toCust.text).toContain(`#my-${b.code}`);
    const slot = BK.slots(st, 'eve', 'coco', MON + 2 * HOUR, 3).flatMap((d) => d.times).find((x) => x.at !== b.startAt && x.at > MON + DAY);
    BK.selfReschedule(st, b.code, slot.at, MON + 2 * HOUR);
    expect(b.startAt).toBe(slot.at);
    expect(st.messages.filter((m) => m.to === 'staff' && m.staffId === 'coco').pop().text).toContain('自己把');
    expect(BK.journey(st, b.customerId).some((x) => x.kind === 'resched' && /客戶自己改約/.test(x.text))).toBe(true);
    expect(() => BK.selfReschedule(st, b.code, slot.at + 17 * MIN, MON + 3 * HOUR)).toThrow('沒有空');
    expect(() => BK.selfReschedule(st, b.code, at(4, '10:00'), b.startAt - 2 * HOUR)).toThrow('3 小時');
  });

  test('客戶自己取消：預約取消、顧問收到原因、階段退回', () => {
    const st = fresh();
    const { b, c } = book(st);
    BK.selfCancel(st, b.code, '時間不方便', MON + HOUR);
    expect(b.status).toBe('cancelled');
    expect(st.messages.find((m) => m.to === 'staff' && /取消/.test(m.text)).text).toContain('時間不方便');
    expect(c.stage).toBe('lead');
    expect(() => BK.selfCancel(st, b.code, '', MON + 2 * HOUR)).toThrow('不能取消');
  });

  test('創業卡關診斷：算出最卡的地方，帶進預約和客戶資料', () => {
    const r = BK.diagnose([1, 0, 1, 0, 1]);
    expect(r.done).toBe(true);
    expect(r.problem).toBe('customers');
    expect(r.scores.find((x) => x.id === 'customers').n).toBe(5);
    expect(BK.diagnose([0]).done).toBe(false);
    expect(BK.diagnose([]).problem).toBe('');
    const st = fresh();
    const { c } = book(st, { quiz: [3, 3, 2, 2, 2], problem: '' });
    expect(c.problem).toBe('funding');
    expect(c.quiz.answers).toHaveLength(5);
    expect(BK.journey(st, c.id).some((x) => x.kind === 'quiz')).toBe(true);
    expect(c.owner).toBe('coco'); // 第一次約誰，LINE 就先由誰負責
  });

  test('指派負責人、常用回覆', () => {
    const st = fresh();
    const { c } = book(st);
    BK.assign(st, c.id, 'wayne', MON + HOUR);
    expect(c.owner).toBe('wayne');
    BK.assign(st, c.id, '', MON + 2 * HOUR);
    expect(c.owner).toBe('');
    expect(() => BK.assign(st, c.id, 'nobody', MON)).toThrow();
    expect(st.events.filter((e) => e.type === 'assign')).toHaveLength(2);
    BK.saveReplies(st, [{ title: '營業時間', text: '週一到週六 10:00–19:00' }, { title: '', text: '沒有標題的會刪掉' }]);
    expect(st.replies.map((x) => x.title)).toEqual(['營業時間']);
  });

  test('舊資料升級：KING 改成 KIM、補上確認出席步驟和常用回覆，跑兩次不重複', () => {
    const st = fresh();
    const { b } = book(st);
    const k = st.settings.staff.find((x) => x.id === 'kim');
    k.id = 'king'; k.name = 'KING';
    b.staffId = 'king';
    st.tasks.push({ id: 't0', title: '整理名單給 KING', at: MON, done: false });
    st.rev = 1;
    delete st.replies;
    st.rules = st.rules.filter((r) => r.id !== 'r18');
    const r3 = st.rules.find((r) => r.id === 'r3');
    delete r3.confirm; r3.text = '{姓名} 提醒你：明天 {時間}';
    BK.migrate(st);
    BK.migrate(st);
    expect(st.settings.staff.find((x) => x.id === 'kim').name).toBe('KIM');
    expect(st.settings.staff.some((x) => x.id === 'king')).toBe(false);
    expect(b.staffId).toBe('kim');
    expect(st.tasks[0].title).toBe('整理名單給 KIM');
    expect(r3.confirm).toBe(true);
    expect(r3.text).toMatch('確認出席');
    expect(st.rules.filter((r) => r.id === 'r18')).toHaveLength(1);
    expect(st.replies.length).toBeGreaterThan(0);
    expect(st.rev).toBe(2);
  });
});

describe('範例資料', () => {
  const realNow = new Date(2026, 11, 15, 13, 0).getTime();
  const st = BKDemo.seed(realNow);

  test('用真的規則跑出來，沒有任何一步失敗', () => {
    expect(BKDemo.errors).toEqual([]);
    expect(BK.validate(st)).toBe(true);
    expect(st.customers).toHaveLength(24);
  });

  test('今天有 1 對 1 諮詢和陪跑；沒 LINE 的洪建宏交給客服', () => {
    const today = st.bookings.filter((b) => BK.dayKey(b.startAt) === BK.dayKey(realNow));
    expect(today.map((b) => b.serviceId)).toEqual(expect.arrayContaining(['eve', 'coach']));
    const hong = st.customers.find((c) => c.name === '洪建宏');
    expect(st.tasks.some((x) => x.customerId === hong.id && x.kind === 'nolink')).toBe(true);
    const zhang = st.customers.find((c) => c.name === '張雅婷');
    expect(st.messages.some((m) => m.customerId === zhang.id && m.ruleId === 'r12')).toBe(true);
  });

  test('每一則自動訊息都對得上規則，沒有留在待送', () => {
    expect(st.messages.filter((m) => m.status === 'queued')).toHaveLength(0);
    st.messages.filter((m) => m.ruleId).forEach((m) => expect(st.rules.some((r) => r.id === m.ruleId)).toBe(true));
    expect(BK.report(st, realNow, 30).deals).toBe(4);
  });

  test('有 LINE 未讀、已確認出席、客戶自己改約、做過診斷的客戶', () => {
    expect(BK.unread(st)).toBeGreaterThan(0);
    expect(st.bookings.some((b) => b.confirmedAt)).toBe(true);
    expect(st.events.some((e) => e.type === 'resched' && /客戶自己改約/.test(e.text))).toBe(true);
    expect(st.customers.filter((c) => c.quiz).length).toBeGreaterThan(0);
    expect(st.settings.staff[0]).toMatchObject({ id: 'kim', name: 'KIM', role: 'boss' });
  });
});
