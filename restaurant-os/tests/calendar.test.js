/* 行事曆（live-cal.js）：固定事項的規則、每個角色看到的事、打勾、手機行事曆檔（.ics）、數字說明。
   全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console, TextDecoder });
ctx.window = ctx;
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js', 'live-chain.js', 'live-chain-ops.js', 'live-views.js', 'live-views-sched.js', 'live-views-biz.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const C = L.chain;
const V = OS.lv;
const DAY = '2026-12-07';
const TS = L.demo.at(DAY, 12 * 60 + 15);
const copy = (x) => JSON.parse(JSON.stringify(x));
const demo = L.demo.seed(TS);
const fresh = () => copy(demo);
const D = (st, sid, ts = TS) => L.derive(st, sid, ts);
const bad = /NaN|undefined|Infinity|\[object/;
const at = (date, min) => L.demo.at(date, min);

describe('固定事項', () => {
  test('每一項都寫清楚：代號不重複、誰做、哪一類、為什麼、至少兩步，要去的頁面那個角色有', () => {
    const ids = L.CAL_RT.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(L.CAL_RT.length).toBeGreaterThanOrEqual(25);
    L.CAL_RT.forEach((x) => {
      expect(Object.keys(L.CAL_WHO)).toContain(x.who);
      expect(Object.keys(L.CAL_AREA)).toContain(x.area);
      expect(x.why.length).toBeGreaterThan(10);
      expect(x.how.length).toBeGreaterThanOrEqual(2);
      const r = x.r;
      if (r.k === 'w') expect(r.wd >= 0 && r.wd <= 6).toBe(true);
      else if (r.k === 'm') {
        expect(r.d === -1 || (r.d >= 1 && r.d <= 28)).toBe(true); // 29、30、31 日不是每個月都有：要月底就寫 -1
        if (r.ms) expect([...r.ms].sort((a, b) => a - b)).toEqual(r.ms);
      } else {
        expect(r.k).toBe('y');
        expect(r.d).toBeLessThanOrEqual(L.calLast(`2027-${String(r.m).padStart(2, '0')}`)); // 2/29 這種不是每年都有
      }
      if (x.go) {
        if (x.who.includes('m')) expect(V.NAV.manager).toContain(x.go);
        expect(V.NAV.owner).toContain(x.go);
      }
    });
  });

  test('法定期限：營業稅單月 15 日、扣繳每月 10 日、勞健保月底、消防 5 月和 11 月底、營所稅 5 月、暫繳 9 月', () => {
    const r = (id) => L.calRtOf(id).r;
    expect(r('bi-vat')).toEqual({ k: 'm', d: 15, ms: [1, 3, 5, 7, 9, 11] });
    expect(r('bi-blank')).toEqual({ k: 'm', d: 10, ms: [1, 3, 5, 7, 9, 11] }); // 空白字軌：次期開始 10 日內
    expect(r('mo-wht')).toEqual({ k: 'm', d: 10 });
    expect(r('mo-ins')).toEqual({ k: 'm', d: -1 });
    expect(r('h-fire')).toEqual({ k: 'm', d: -1, ms: [5, 11] }); // 餐廳屬甲類場所：每半年，5 月底、11 月底前
    expect(r('y-wh')).toEqual({ k: 'y', m: 1, d: 31 });
    expect(r('y-whs')).toEqual({ k: 'y', m: 2, d: 10 });
    expect(r('y-cit')).toEqual({ k: 'y', m: 5, d: 31 });
    expect(r('y-prepay')).toEqual({ k: 'y', m: 9, d: 30 });
    expect(L.calRtOf('y-train').why).toMatch(/3 小時/);
    expect(L.calRtOf('y-train').why).toMatch(/8 小時/);
    expect(L.calRtOf('bi-blank').dl).toBe(2); // 空白字軌 10 日沒有順延
    expect(L.calDue(L.calRtOf('bi-blank'), '2027-01-10')).toBe('2027-01-10'); // 週日也不順延
    expect(L.calRtOf('q-vat').r).toEqual({ k: 'm', d: 10, ms: [2, 5, 8, 11] }); // 小規模營業人：國稅局查定，按季繳
    expect(L.calRtOf('q-lm').r).toEqual({ k: 'm', d: 25, ms: [3, 6, 9, 12] }); // 勞資會議每 3 個月至少一次
  });

  test('日子：週幾、月底（2 月、閏年）、只有某些月份、每年', () => {
    const on = (id, date) => L.calRtOn(L.calRtOf(id).r, date);
    expect(on('wk-num', '2026-12-07')).toBe(true); // 週一
    expect(on('wk-num', '2026-12-08')).toBe(false);
    expect(on('mo-ins', '2027-02-28')).toBe(true);
    expect(on('mo-ins', '2028-02-28')).toBe(false);
    expect(on('mo-ins', '2028-02-29')).toBe(true);
    expect(on('mo-ins', '2026-12-31')).toBe(true);
    expect(on('bi-vat', '2027-01-15')).toBe(true);
    expect(on('bi-vat', '2027-02-15')).toBe(false);
    expect(on('h-fire', '2027-05-31')).toBe(true);
    expect(on('h-fire', '2027-06-30')).toBe(false);
    expect(on('y-cit', '2027-05-31')).toBe(true);
    expect(L.calRtNext(L.calRtOf('y-cit').r, '2026-12-07')).toBe('2027-05-31');
    expect(L.calRtNext(L.calRtOf('h-fire').r, '2026-12-07')).toBe('2027-05-31');
    expect(L.calRtNext(L.calRtOf('wk-cmp').r, '2026-12-07')).toBe('2026-12-11');
    expect(L.calRule(L.calRtOf('bi-vat').r)).toBe('單月（1、3、5、7、9、11 月）15 日');
    expect(L.calRule(L.calRtOf('q-due').r)).toBe('每季（1、4、7、10 月）20 日');
    expect(L.calRule(L.calRtOf('h-fire').r)).toBe('每半年（5、11 月）月底');
    expect(L.calRule(L.calRtOf('mo-ins').r)).toBe('每月 月底');
    expect(L.calRule(L.calRtOf('wk-cmp').r)).toBe('每週五');
    expect(L.calRule(L.calRtOf('y-whs').r)).toBe('每年 2/10');
  });

  test('誰看得到：老闆看老闆的（店裡沒有店長時連店長的也看），店長看店長的，員工沒有', () => {
    const st = fresh();
    const o = L.calRtFor(st, 'owner');
    const m = L.calRtFor(st, 'manager');
    expect(o.every((x) => x.who.includes('o'))).toBe(true);
    expect(m.every((x) => x.who.includes('m'))).toBe(true);
    // 跟店的申報方式有關的才列：用統一發票的店沒有「小規模營業人按季繳稅」，行號不用暫繳
    const mine = (s) => L.CAL_RT.filter((x) => !x.on || x.on(L.lawProf(s), s));
    expect(mine(st).map((x) => x.id)).not.toContain('q-vat');
    expect(mine(st).map((x) => x.id)).toContain('bi-vat');
    expect(o.length + m.length - mine(st).filter((x) => x.who === 'om').length).toBe(mine(st).length);
    expect(L.calRtFor(st, 'staff')).toEqual([]);
    const solo = L.create({ store: '一人店', ownerName: '店主', ownerPin: 'x' }, TS);
    expect(L.calRtFor(solo, 'owner').length).toBe(mine(solo).length);
    // 改成小規模營業人：不開統一發票，改按季繳、沒有營所稅結算
    solo.law = { ...(solo.law || {}), p: { ...L.lawProf(solo), inv: 'small' } };
    const ids = L.calRtFor(solo, 'owner').map((x) => x.id);
    expect(ids).toContain('q-vat');
    expect(ids).not.toContain('bi-vat');
    expect(ids).not.toContain('bi-blank');
  });
});

describe('每個角色看到的事', () => {
  test('店長：每天一筆班（幾個人、幾小時），到貨、客訴、問卷、自動發布、活動、固定事項都有', () => {
    const st = fresh();
    const d = D(st, 'u2');
    const M = L.cal(st, d, '2026-12');
    expect(M.days.length % 7).toBe(0);
    expect(L.dowOf(M.days[0].date)).toBe(0);
    expect(M.days.find((x) => x.today).date).toBe(DAY);
    const kinds = new Set(M.ev.map((x) => x.kind));
    ['shift', 'sv', 'pub', 'po', 'cmp', 'rt', 'mkt'].forEach((k) => expect(kinds.has(k)).toBe(true));
    const sh = M.ev.find((x) => x.kind === 'shift' && x.date === DAY);
    const list = st.shifts.filter((x) => x.date === DAY);
    expect(sh.ppl).toBe(new Set(list.map((x) => x.sid)).size);
    expect(sh.list.sort()).toEqual(list.map((x) => x.id).sort());
    expect(M.ev.filter((x) => x.kind === 'shift' && x.date === DAY).length).toBe(1);
    // 叫貨：同一天合成一筆
    const po = M.ev.filter((x) => x.kind === 'po');
    expect(new Set(po.map((x) => x.date)).size).toBe(po.length);
    // 問卷截止：預設下週一往前 5 天（週三）
    const sv = M.ev.find((x) => x.kind === 'sv');
    expect(sv.date).toBe(L.svDefDue(d.now, sv.mon));
    // 店長看不到只有老闆的固定事項
    expect(M.ev.filter((x) => x.kind === 'rt').every((x) => L.calRtOf(x.rt).who.includes('m'))).toBe(true);
    expect(JSON.stringify(M)).not.toMatch(bad);
  });

  test('員工：只有自己已發布的班、自己的請假、問卷；沒有到貨、活動、固定事項、別人的客訴', () => {
    const st = fresh();
    const d = D(st, 'u3');
    const M = L.cal(st, d, '2026-12');
    const kinds = new Set(M.ev.map((x) => x.kind));
    ['po', 'mkt', 'rt', 'bill', 'fix'].forEach((k) => expect(kinds.has(k)).toBe(false));
    const mine = st.shifts.filter((x) => x.sid === 'u3' && !x.draft && x.date.startsWith('2026-12'));
    expect(M.ev.filter((x) => x.kind === 'shift').map((x) => x.id.split('|')[2]).sort()).toEqual(mine.map((x) => x.id).sort());
    expect(M.ev.filter((x) => x.kind === 'leave').every((x) => x.mine)).toBe(true);
    expect(M.ev.filter((x) => x.kind === 'cmp').every((x) => x.mine)).toBe(true);
  });

  test('客訴交給員工：員工的行事曆有這筆期限；老闆看得到全部', () => {
    const st = fresh();
    L.act(st, 'cmpAdd', { ch: 'phone', cat: 'food', lvl: 'high', text: '湯太鹹了喝不下', to: 'u3' }, 'u2', TS);
    const c = st.cmp[st.cmp.length - 1];
    const due = L.fromAbs(c.dueAt);
    const e = L.calRange(st, D(st, 'u3'), due.date, due.date).find((x) => x.kind === 'cmp' && x.id.endsWith(c.id));
    expect(e).toBeTruthy();
    expect(e.t).toBe(due.t);
    expect(L.calRange(st, D(st, 'u1'), due.date, due.date).some((x) => x.id === e.id)).toBe(true);
    expect(L.calRange(st, D(st, 'u4'), due.date, due.date).some((x) => x.kind === 'cmp')).toBe(false);
  });

  test('加盟店：老闆有對帳單付款期限，店長以上有巡店改善期限', () => {
    const { states } = C.seed(TS);
    const st = states.s2;
    const own = L.cal(st, D(st, 'u1'), '2026-12').ev;
    const b = st.hq.bills[0];
    expect(own.find((x) => x.kind === 'bill')).toMatchObject({ date: b.due, title: expect.stringMatching(/11 月對帳單/) });
    const mgr = L.cal(st, D(st, 'u2'), '2026-12').ev;
    expect(mgr.some((x) => x.kind === 'bill')).toBe(false);
    const open = st.hq.audits.flatMap((a) => a.fixes.filter((f) => f.st === 'open'));
    expect(open.length).toBeGreaterThan(0);
    expect(mgr.filter((x) => x.kind === 'fix').length).toBe(open.filter((f) => f.due.startsWith('2026-12')).length);
    const sf = L.cal(st, D(st, 'u3'), '2026-12').ev;
    expect(sf.some((x) => x.kind === 'fix' || x.kind === 'bill')).toBe(false);
  });

  test('範例店：過去的固定事項都打勾了，只有廠商對帳沒勾（看得到「過了還沒打勾」）', () => {
    const st = fresh();
    const S = L.calSum(st, D(st, 'u2'));
    expect(S.late.length).toBeGreaterThan(0);
    expect(S.late.every((x) => x.rt === 'mo-sup')).toBe(true);
    const done = Object.entries(st.calDone);
    expect(done.length).toBeGreaterThan(5);
    done.forEach(([k, v]) => { const [id, date] = k.split('|'); expect(L.calRtOn(L.calRtOf(id).r, date)).toBe(true); expect(date <= DAY).toBe(true); expect(v.by).toMatch(/^u[12]$/); });
  });
});

describe('打勾', () => {
  test('店長打勾、改回；員工不能；店長不能勾只有老闆的事；日子不對不能勾', () => {
    const st = fresh();
    const date = '2026-12-31';
    expect(L.act(st, 'calDone', { id: 'mo-count', date }, 'u2', TS)).toMatch(/完成/);
    expect(L.calDoneOf(st, 'mo-count', date)).toMatchObject({ by: 'u2', date: DAY });
    expect(L.calRange(st, D(st, 'u2'), date, date).find((x) => x.rt === 'mo-count').done).toBe(true);
    expect(L.act(st, 'calDone', { id: 'mo-count', date }, 'u2', TS)).toMatch(/已經完成/);
    expect(L.act(st, 'calDone', { id: 'mo-count', date, undo: true }, 'u2', TS)).toMatch(/改回/);
    expect(L.calDoneOf(st, 'mo-count', date)).toBe(null);
    expect(() => L.act(st, 'calDone', { id: 'mo-count', date }, 'u3', TS)).toThrow(/角色/);
    expect(() => L.act(st, 'calDone', { id: 'mo-ins', date }, 'u2', TS)).toThrow(/老闆的/);
    expect(() => L.act(st, 'calDone', { id: 'mo-count', date: '2026-12-30' }, 'u2', TS)).toThrow(/這一天沒有/);
    expect(() => L.act(st, 'calDone', { id: 'y-cit', date: '2027-05-31' }, 'u1', TS)).toThrow(/一個月內/);
    expect(() => L.act(st, 'calDone', { id: 'nope', date }, 'u1', TS)).toThrow(/找不到/);
    expect(L.act(st, 'calDone', { id: 'mo-ins', date }, 'u1', TS)).toMatch(/完成/);
  });

  test('只留一年多的紀錄', () => {
    const st = fresh();
    st.calDone['mo-ins|2025-10-31'] = { by: 'u1', date: '2025-10-31', t: 600 };
    delete st.calDone['mo-ins|2026-11-30']; // 範例店已經勾了，先拿掉再勾一次
    L.act(st, 'calDone', { id: 'mo-ins', date: '2026-11-30' }, 'u1', TS);
    expect(st.calDone['mo-ins|2025-10-31']).toBeUndefined();
  });
});

describe('手機行事曆檔（.ics）', () => {
  const lines = (text) => text.split('\r\n');
  test('格式：CRLF、每行最多 75 個位元組、BEGIN/END 成對、時間換成 UTC', () => {
    const st = fresh();
    const r = L.ics(st, D(st, 'u3'));
    expect(r.text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(r.text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(r.text).not.toMatch(/[^\r]\n/);
    lines(r.text).forEach((l) => expect(Buffer.byteLength(l, 'utf8')).toBeLessThanOrEqual(75));
    expect(r.text.split('BEGIN:VEVENT').length - 1).toBe(r.text.split('END:VEVENT').length - 1);
    expect(r.name).toBe('my-shifts-20261207.ics');
    expect(r.rt).toBe(0);
    expect(r.text).not.toMatch(/RRULE/);
    // 員工自己接下來的班都在，時間是台灣時間 -8 小時
    const mine = st.shifts.filter((x) => x.sid === 'u3' && !x.draft && x.date >= DAY);
    expect(mine.length).toBeGreaterThan(0);
    const unfold = r.text.replace(/\r\n /g, '');
    mine.forEach((x) => {
      const t = L.fromAbs(L.absMin(x.date, x.s) - 480);
      const hh = String(Math.floor(t.t / 60)).padStart(2, '0');
      const mm = String(t.t % 60).padStart(2, '0');
      expect(unfold).toContain(`UID:shift-${x.id}@restaurant-os\r\nDTSTAMP:`);
      expect(unfold).toContain(`DTSTART:${t.date.replace(/-/g, '')}T${hh}${mm}00Z`);
    });
    expect(unfold).not.toMatch(/undefined|NaN/);
  });

  test('老闆：固定事項變成重複的行程（每週、每月、月底、單月、每年），UID 固定', () => {
    const st = fresh();
    const r = L.ics(st, D(st, 'u1'));
    const unfold = r.text.replace(/\r\n /g, '');
    expect(r.rt).toBe(L.calRtFor(st, 'owner').length);
    expect(r.name).toBe('calendar-20261207.ics');
    expect(unfold).toContain('UID:rt-wk-num@restaurant-os');
    expect(unfold).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO');
    expect(unfold).toContain('RRULE:FREQ=MONTHLY;BYMONTHDAY=-1');
    expect(unfold).toContain('RRULE:FREQ=YEARLY;BYMONTH=1,3,5,7,9,11;BYMONTHDAY=15');
    expect(unfold).toContain('RRULE:FREQ=YEARLY;BYMONTH=5;BYMONTHDAY=31');
    // 營業稅：下一次是 2027/1/15，全天
    expect(unfold).toMatch(/UID:rt-bi-vat@restaurant-os\r\nDTSTAMP:\d{8}T\d{6}Z\r\nDTSTART;VALUE=DATE:20270115\r\nDTEND;VALUE=DATE:20270116/);
    // 再產生一次，UID 一樣（手機重新匯入是更新，不是多一筆）
    const uids = (t) => t.match(/UID:[^\r]+/g);
    expect(uids(L.ics(st, D(st, 'u1')).text)).toEqual(uids(r.text));
  });

  test('逗號、分號、換行要跳脫；中文太長的行折到下一行', () => {
    const fold = L.icsFold(`SUMMARY:${'麵'.repeat(40)}`);
    const ls = fold.split('\r\n');
    expect(ls.length).toBe(2);
    expect(ls[1].startsWith(' ')).toBe(true);
    ls.forEach((l) => expect(Buffer.byteLength(l, 'utf8')).toBeLessThanOrEqual(75));
    expect(ls.join('').replace(/^SUMMARY:| /g, '')).toBe('麵'.repeat(40));
    const st = fresh();
    st.store.name = '麵店, 信義;本店';
    const t = L.ics(st, D(st, 'u3')).text;
    expect(t).toContain('麵店\\, 信義\\;本店');
  });
});

describe('數字說明', () => {
  test('每個角色這個月的每一件事、固定事項一覽、摘要都點得開，沒有錯字', () => {
    const { states } = C.seed(TS);
    [[fresh(), ['u1', 'u2', 'u3', 'u4']], [states.s2, ['u1', 'u2', 'u3']]].forEach(([st, ids]) => ids.forEach((sid) => {
      const d = D(st, sid);
      const M = L.cal(st, d, '2026-12');
      M.ev.forEach((e) => {
        const w = L.why(st, d, 'cal', e.id);
        expect(w).toBeTruthy();
        expect(w.calc.length).toBeGreaterThan(0);
        expect(w.why.length).toBeGreaterThan(0);
        expect(JSON.stringify(w)).not.toMatch(bad);
        w.from.forEach((r) => expect(L.why(st, d, r.k, r.a)).toBeTruthy());
      });
      L.calRtFor(st, d.me.role).forEach((x) => expect(L.why(st, d, 'cal', `rt||${x.id}`).calc.length).toBeGreaterThan(2));
      ['today', 'week', 'late', 'mon:2026-12', 'mon:2027-01'].forEach((a) => {
        const w = L.why(st, d, 'calSum', a);
        expect(w.title).toBeTruthy();
        expect(JSON.stringify(w)).not.toMatch(bad);
      });
    }));
  });

  test('員工點不開別人的事、老闆的固定事項', () => {
    const st = fresh();
    const d = D(st, 'u3');
    expect(L.why(st, d, 'cal', 'rt||mo-ins')).toBe(null);
    const other = st.shifts.find((x) => x.sid !== 'u3' && !x.draft);
    expect(L.why(st, d, 'cal', `shift|${other.date}|${other.id}`)).toBe(null);
  });

  test('時間往後撥：明天下午店長的事做完會打勾（範例店照時間跑）', () => {
    const st = fresh();
    L.demo.advance(st, TS, at('2026-12-11', 17 * 60));
    expect(L.calDoneOf(st, 'wk-cmp', '2026-12-11')).toMatchObject({ by: 'u2' });
    expect(L.calDoneOf(st, 'mo-wht', '2026-12-10')).toMatchObject({ by: 'u1' });
  });
});
