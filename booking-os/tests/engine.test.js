/* 預約成交中樞的規則引擎：預約、LINE 綁定、自動通知、諮詢結果、匯入、範例資料。 */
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
    book(st, { serviceId: 'seminar', staffId: 'king', startAt: sem, phone: '0912-555-902' });
    book(st, { serviceId: 'seminar', staffId: 'king', startAt: sem, phone: '0912-555-903' });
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

  test('陪跑：沒填表單才提醒；填了就把摘要送給 KING', () => {
    const st = fresh();
    const start = at(5, '19:30'); // 週六
    const a = book(st, {
      serviceId: 'coach', staffId: 'king', startAt: start, lineUid: 'Uccccccccccccccccccccccccccccccc1',
    });
    const b = book(st, {
      serviceId: 'coach', staffId: 'king', startAt: start, phone: '0912-555-950', lineUid: 'Uccccccccccccccccccccccccccccccc2',
    });
    BK.submitForm(st, a.b.code, { pain: '新品回購率低', revenue: '100–1000 萬' }, MON + HOUR);
    run(st, MON, start - 12 * HOUR);
    expect(st.messages.filter((m) => m.ruleId === 'r12').map((m) => m.customerId)).toEqual([b.c.id]);
    expect(st.tasks.filter((x) => x.ruleId === 'r13')).toHaveLength(1);
    const king = st.messages.find((m) => m.ruleId === 'r14');
    expect(king.staffId).toBe('king');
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
});
