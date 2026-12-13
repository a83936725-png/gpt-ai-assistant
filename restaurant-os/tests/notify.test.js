/* 通知升級：員工確認班表（前一天提醒一次、班被改要重新確認）、臨時缺人問備用名單（先回先排、全部說不行、取消、
   開始了自動結束）、LINE 綁定／解除、通知管道（有 LINE 只傳 LINE）、每日排程要做的事。全部只跑規則，不連網路。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import vm from 'vm';

const dir = path.join(process.cwd(), 'restaurant-os', 'js');
const ctx = vm.createContext({ console });
['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
const { OS } = ctx;
const L = OS.live;
const DAY = '2026-12-03'; // 週四
const at = (h, m = 0, d = DAY) => Date.parse(`${d}T00:00:00+08:00`) + (h * 60 + m) * 60000;
const NEXT = L.addDays(L.monday(DAY), 7); // 12/7（一）
const plain = (o) => JSON.parse(JSON.stringify(o));
const act = (st, type, arg, me, ts) => L.act(st, type, arg, me, ts);
const msg = (r) => (r && r.msg) || r;
const fails = (fn) => { try { fn(); } catch (e) { return e.message; } return ''; };
// 範例店：排好並發布下週班表（週四 09:00）
const published = () => {
  const st = L.create({
    store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'x',
  }, at(8));
  act(st, 'autoSchedule', { w: 1 }, 'u2', at(9));
  act(st, 'publish', { w: 1 }, 'u2', at(9, 5));
  return st;
};
const inbox = (st, sid) => st.msgs.filter((m) => m.to === sid).map((m) => m.text);

describe('員工確認班表', () => {
  test('發布後：有班的員工都在「還沒確認」，按確認收到之後移到已確認', () => {
    const st = published();
    const now = L.clock(at(9, 10));
    const k = L.ackOf(st, now, NEXT);
    expect(k.pub).toBe(true);
    expect(k.list.length).toBeGreaterThan(3);
    expect(k.list.every((x) => L.staffOf(st, x.sid).role === 'staff' && x.n > 0)).toBe(true);
    expect(k.left.length).toBe(k.list.length);
    expect(msg(act(st, 'ackWeek', { w: 1 }, 'u5', at(9, 20)))).toBe('已確認收到 12/7–12/13 的班表');
    const k2 = L.ackOf(st, now, NEXT);
    expect(k2.done.map((x) => x.sid)).toEqual(['u5']);
    expect(k2.left.some((x) => x.sid === 'u5')).toBe(false);
    expect(st.ack[NEXT].u5).toEqual({ date: DAY, t: 9 * 60 + 20 });
  });

  test('還沒發布的週不能確認；這週沒有班（老闆）也不能確認', () => {
    const st = published();
    expect(fails(() => act(st, 'ackWeek', { w: 0 }, 'u5', at(10)))).toBe('這週班表還沒發布');
    expect(fails(() => act(st, 'ackWeek', { w: 1 }, 'u1', at(10)))).toBe('這週沒有排你的班');
  });

  test('店長改了班的時間：那個人要重新確認，提醒也重來', () => {
    const st = published();
    act(st, 'ackWeek', { w: 1 }, 'u5', at(10));
    const sh = st.shifts.find((x) => x.sid === 'u5' && x.date >= NEXT);
    act(st, 'editShift', { id: sh.id, s: sh.s, e: sh.e - 30 }, 'u2', at(10, 5));
    expect(st.ack[NEXT].u5).toBeUndefined();
    expect(L.ackOf(st, L.clock(at(10, 6)), NEXT).left.some((x) => x.sid === 'u5')).toBe(true);
  });

  test('自動提醒：第一個班的前一天 18:00 之後提醒一次（不會每天提醒），已確認的不提醒', () => {
    const st = published();
    act(st, 'ackWeek', { w: 1 }, 'u5', at(10));
    expect(L.tickDue(st, at(17, 59, '2026-12-06'))).toBe(false);
    expect(L.ackTick(st, at(17, 59, '2026-12-06'))).toBe('');
    const k = L.ackOf(st, L.clock(at(18, 0, '2026-12-06')), NEXT);
    const due = k.left.filter((x) => x.next.date === NEXT).map((x) => x.sid);
    expect(due.length).toBeGreaterThan(0);
    expect(L.tickDue(st, at(18, 0, '2026-12-06'))).toBe(true);
    const r = L.ackTick(st, at(18, 0, '2026-12-06'));
    expect(r).toBe(`提醒 ${due.length} 位確認班表`);
    expect(Object.keys(st.ackRem[NEXT]).sort()).toEqual(due.sort());
    expect(st.ackRem[NEXT].u5).toBeUndefined();
    due.forEach((sid) => expect(inbox(st, sid).some((t) => /還沒確認這週班表/.test(t))).toBe(true));
    // 同一週不再提醒同一個人
    expect(L.ackTick(st, at(20, 0, '2026-12-06'))).toBe('');
    expect(L.ackTick(st, at(9, 0, '2026-12-07'))).toBe('');
    expect(st.log.filter((l) => l.text === '提醒還沒確認班表的人').length).toBe(1);
  });

  test('店長按提醒：只提醒還沒確認、班還沒開始的人；員工不能按', () => {
    const st = published();
    act(st, 'ackWeek', { w: 1 }, 'u5', at(10));
    const left = L.ackOf(st, L.clock(at(10, 1)), NEXT).left.length;
    expect(msg(act(st, 'ackRemind', { w: 1 }, 'u2', at(10, 1)))).toBe(`已提醒 ${left} 位`);
    expect(fails(() => act(st, 'ackRemind', { w: 1 }, 'u5', at(10, 2)))).toBe('你的角色不能做這件事');
    // 全部確認之後
    L.ackOf(st, L.clock(at(10, 3)), NEXT).left.forEach((x) => act(st, 'ackWeek', { w: 1 }, x.sid, at(10, 3)));
    expect(fails(() => act(st, 'ackRemind', { w: 1 }, 'u2', at(10, 4)))).toBe('大家都確認了');
  });

  test('員工的畫面資料只有自己的確認紀錄', () => {
    const st = published();
    act(st, 'ackWeek', { w: 1 }, 'u5', at(10));
    act(st, 'ackWeek', { w: 1 }, 'u6', at(10));
    act(st, 'ackRemind', { w: 1 }, 'u2', at(10, 1));
    const v = plain(L.visible(st, 'u5'));
    expect(Object.keys(v.ack[NEXT])).toEqual(['u5']);
    expect(Object.keys(v.ackRem[NEXT] || {}).every((x) => x === 'u5')).toBe(true);
    const m = plain(L.visible(st, 'u2'));
    expect(Object.keys(m.ack[NEXT]).sort()).toEqual(['u5', 'u6']);
  });
});

describe('臨時缺人：問備用名單，先回先排', () => {
  const D = '2026-12-12'; // 下週六（範例店排完之後，這天還有 2 位以上能加班）
  const DL = L.dayLabel(D);
  const open = (st) => act(st, 'callOpen', { date: D, k: '晚班' }, 'u2', at(11));
  test('問最多 6 位能接的人，每個人都收到通知；同一個班不能重複問', () => {
    const st = published();
    expect(msg(open(st))).toMatch(/^已問 \d 位，先回的人排進去$/);
    const c = st.calls[0];
    expect(c).toMatchObject({
      id: 'c1', date: D, s: 1020, e: 1290, st: 'open', by: 'u2', no: [],
    });
    expect(c.ask.length).toBeGreaterThan(0);
    expect(c.ask.length).toBeLessThanOrEqual(L.CALL_MAX);
    const ok = L.backups(st, L.clock(at(11)), 'u2', {
      id: '', sid: '', date: D, s: 1020, e: 1290,
    }).ok.map((b) => b.sid);
    c.ask.forEach((b) => {
      expect(ok).toContain(b.sid);
      expect(inbox(st, b.sid).some((t) => t.startsWith(`【徵人】${DL} 17:00–21:30 缺人`))).toBe(true);
    });
    expect(fails(() => open(st))).toBe('這個班已經在問了');
  });

  test('說不行的記下來；全部說不行，通知店長另外找人', () => {
    const st = published();
    open(st);
    const c = st.calls[0];
    c.ask.forEach((b, i) => {
      expect(msg(act(st, 'callReply', { id: 'c1', ok: false }, b.sid, at(12, i)))).toBe('已回覆：這次不行');
    });
    expect(c.no.length).toBe(c.ask.length);
    expect(c.st).toBe('open');
    expect(inbox(st, 'u2').some((t) => /都不行，請另外找人/.test(t))).toBe(true);
  });

  test('先回「我可以」的人排進去，其他人通知已經有人接了；之後再回就擋下', () => {
    const st = published();
    open(st);
    const c = st.calls[0];
    if (c.ask.length < 2) throw new Error('範例要有 2 位以上能接');
    const [a, b] = c.ask.map((x) => x.sid);
    const n0 = st.shifts.length;
    expect(msg(act(st, 'callReply', { id: 'c1', ok: true }, b, at(12)))).toBe(`已接下 ${DL} 17:00–21:30，謝謝你`);
    expect(st.shifts.length).toBe(n0 + 1);
    const sh = st.shifts.find((x) => x.id === c.shift);
    expect(sh).toMatchObject({ sid: b, date: D, s: 1020, e: 1290 });
    expect(sh.draft).toBeUndefined(); // 下週已發布：直接是正式的班
    expect(c).toMatchObject({ st: 'done', took: b, tookAt: { date: DAY, t: 720 } });
    expect(inbox(st, 'u2').some((t) => t.includes(`接了 ${DL} 17:00–21:30`))).toBe(true);
    expect(inbox(st, a).some((t) => /已經有人接了，謝謝你/.test(t))).toBe(true);
    expect(fails(() => act(st, 'callReply', { id: 'c1', ok: true }, a, at(12, 1)))).toBe('已經有人接了，謝謝你');
    expect(fails(() => act(st, 'callReply', { id: 'c1', ok: true }, b, at(12, 1)))).toBe('你已經接了這個班');
  });

  test('沒被問到的人不能回；不存在的徵人會擋下', () => {
    const st = published();
    open(st);
    const asked = st.calls[0].ask.map((x) => x.sid);
    const out = st.staff.find((s) => s.role === 'staff' && !asked.includes(s.id));
    if (out) expect(fails(() => act(st, 'callReply', { id: 'c1', ok: true }, out.id, at(12)))).toBe('這次沒有問到你');
    expect(fails(() => act(st, 'callReply', { id: 'c9', ok: true }, asked[0], at(12)))).toBe('找不到這次徵人');
  });

  test('從一個班問：有人接就把那個班改給他，原本的人收到通知', () => {
    const st = published();
    const sh = st.shifts.find((x) => x.date === D && x.s === 1020 && L.staffOf(st, x.sid).role === 'staff');
    const from = sh.sid;
    const r = msg(act(st, 'callOpen', { shift: sh.id }, 'u2', at(11)));
    expect(r).toContain(`先回的人接${L.staffOf(st, from).name}的班`);
    const c = st.calls[0];
    expect(c).toMatchObject({ shift: sh.id, from, why: `${L.staffOf(st, from).name}臨時不能來` });
    expect(c.ask.some((x) => x.sid === from)).toBe(false);
    const n0 = st.shifts.length;
    const who = c.ask[0].sid;
    act(st, 'callReply', { id: c.id, ok: true }, who, at(12));
    expect(st.shifts.length).toBe(n0);
    expect(sh.sid).toBe(who);
    expect(inbox(st, from).some((t) => t.includes(`由 ${L.staffOf(st, who).name} 接手`))).toBe(true);
  });

  test('店長取消：通知被問的人不用來，之後回覆會擋下；員工不能取消', () => {
    const st = published();
    open(st);
    const c = st.calls[0];
    expect(fails(() => act(st, 'callOff', { id: 'c1' }, c.ask[0].sid, at(11, 5)))).toBe('你的角色不能做這件事');
    expect(msg(act(st, 'callOff', { id: 'c1' }, 'u2', at(11, 5)))).toBe('已取消徵人');
    expect(c.st).toBe('off');
    c.ask.forEach((b) => expect(inbox(st, b.sid).some((t) => /不用來了/.test(t))).toBe(true));
    expect(fails(() => act(st, 'callReply', { id: 'c1', ok: true }, c.ask[0].sid, at(11, 6)))).toBe('店長已經取消了，不用來');
    expect(fails(() => act(st, 'callOff', { id: 'c1' }, 'u2', at(11, 7)))).toBe('這次徵人已經結束了');
  });

  test('班開始了還沒人接：自動結束、通知店長；已經開始的班不能再問', () => {
    const st = published();
    open(st);
    expect(L.callTick(st, at(16, 59, D))).toBe('');
    expect(st.calls[0].st).toBe('open');
    expect(L.callTick(st, at(17, 0, D))).toBe('1 次徵人沒有人接');
    expect(st.calls[0].st).toBe('gone');
    expect(inbox(st, 'u2').some((t) => /到開始都沒有人接/.test(t))).toBe(true);
    expect(L.callTick(st, at(17, 5, D))).toBe('');
    expect(fails(() => act(st, 'callOpen', { date: D, k: '早班' }, 'u2', at(10, 0, D)))).toBe('已經開始的班不能找人');
  });

  test('員工的畫面資料：只看得到問自己的徵人，看不到別人怎麼回、誰接了', () => {
    const st = published();
    open(st);
    const c = st.calls[0];
    if (c.ask.length < 2) throw new Error('範例要有 2 位以上能接');
    const [a, b] = c.ask.map((x) => x.sid);
    act(st, 'callReply', { id: 'c1', ok: false }, a, at(12));
    act(st, 'callReply', { id: 'c1', ok: true }, b, at(12, 1));
    const va = plain(L.visible(st, a)).calls[0];
    expect(va.ask.map((x) => x.sid)).toEqual([a]);
    expect(va.no).toEqual([a]);
    expect(va.took).toBe('?');
    const vb = plain(L.visible(st, b)).calls[0];
    expect(vb.took).toBe(b);
    expect(vb.no).toEqual([]);
    const out = st.staff.find((s) => s.role === 'staff' && !c.ask.some((x) => x.sid === s.id));
    if (out) expect(plain(L.visible(st, out.id)).calls).toEqual([]);
    expect(plain(L.visible(st, 'u2')).calls[0].ask.length).toBe(c.ask.length);
  });

  test('核准請假並問備用名單：空出來的班直接開徵人', () => {
    const st = published();
    const sh = st.shifts.find((x) => x.date === D && x.s === 1020 && L.staffOf(st, x.sid).role === 'staff');
    act(st, 'leaveReq', { date: D, why: '家裡有事' }, sh.sid, at(10));
    const lv = st.leaves[st.leaves.length - 1];
    const r = msg(act(st, 'leaveDecide', { id: lv.id, ok: true, call: true }, 'u2', at(10, 5)));
    expect(r).toMatch(/^已核准，問了 \d+ 位，先回的人代班$/);
    expect(st.shifts.some((x) => x.id === sh.id)).toBe(false);
    const c = st.calls.find((x) => x.date === D && x.s === sh.s && x.e === sh.e);
    expect(c.why).toBe(`${L.staffOf(st, sh.sid).name}請假`);
    expect(c.ask.some((x) => x.sid === sh.sid)).toBe(false);
  });
});

describe('LINE 綁定與通知管道', () => {
  test('綁定：同一個 LINE 帳號只綁一個人；員工看到的只有「有沒有綁」，看不到 LINE 的 ID', () => {
    const st = published();
    const rev = st.rev;
    L.lineBind(st, 'u5', 'Uabc', at(10));
    expect(st.staff.find((s) => s.id === 'u5').line).toEqual({ id: 'Uabc', date: DAY });
    expect(st.rev).toBe(rev + 1);
    expect(inbox(st, 'u5').some((t) => /LINE】綁定完成/.test(t))).toBe(true);
    L.lineBind(st, 'u6', 'Uabc', at(10, 1));
    expect(st.staff.find((s) => s.id === 'u5').line).toBe(null);
    expect(st.staff.find((s) => s.id === 'u6').line.id).toBe('Uabc');
    const v = plain(L.visible(st, 'u5'));
    expect(v.staff.find((s) => s.id === 'u6').line).toBe(true);
    expect(v.staff.find((s) => s.id === 'u5').line).toBe(false);
    expect(JSON.stringify(v)).not.toContain('Uabc');
    expect(JSON.stringify(plain(L.visible(st, 'u2')))).not.toContain('Uabc');
    expect(fails(() => L.lineBind(st, 'u99', 'Uzzz', at(10)))).toBe('找不到這個人');
  });

  test('封鎖官方帳號就解除；自己可以解除，店長可以幫別人解除', () => {
    const st = published();
    L.lineBind(st, 'u5', 'U5', at(10));
    L.lineBind(st, 'u6', 'U6', at(10));
    L.lineBind(st, 'u7', 'U7', at(10));
    expect(L.lineUnbind(st, 'U5', at(11))).toBe(1);
    expect(L.lineUnbind(st, 'U5', at(11))).toBe(0);
    expect(st.staff.find((s) => s.id === 'u5').line).toBe(null);
    expect(msg(act(st, 'lineOff', {}, 'u6', at(11)))).toBe('已解除 LINE 通知');
    // 員工傳別人的 sid 只會解除自己的
    expect(fails(() => act(st, 'lineOff', { sid: 'u7' }, 'u6', at(11)))).toBe('還沒有綁定 LINE');
    expect(st.staff.find((s) => s.id === 'u7').line).not.toBe(null);
    act(st, 'lineOff', { sid: 'u7' }, 'u2', at(11));
    expect(st.staff.find((s) => s.id === 'u7').line).toBe(null);
  });

  test('模擬綁定只有試用版可以用', () => {
    const st = published();
    expect(fails(() => act(st, 'lineDemo', {}, 'u5', at(10)))).toBe('正式版要用綁定碼綁定');
    st.demo = true;
    expect(msg(act(st, 'lineDemo', {}, 'u5', at(10)))).toBe('已綁定（試用版：不會真的傳到 LINE）');
    expect(st.staff.find((s) => s.id === 'u5').line.id).toBe('demo-u5');
  });

  test('通知管道：兩個都有就都送；急的事（徵人、提醒）有 LINE 就只傳 LINE；都沒有就只有系統內通知', () => {
    const st = published();
    const now = L.clock(at(10));
    const u5 = st.staff.find((s) => s.id === 'u5');
    const u6 = st.staff.find((s) => s.id === 'u6');
    u5.email = 'kai@example.com';
    u6.email = 'jy@example.com';
    L.lineBind(st, 'u5', 'U5', at(10));
    expect(plain(L.send(st, now, 'u5', '主旨', '內容'))).toEqual({ mail: true, line: true });
    expect(plain(L.send(st, now, 'u5', '主旨', '內容', { one: true, call: 'c3' }))).toEqual({ mail: false, line: true });
    expect(st.outbox[0]).toMatchObject({ ch: 'line', to: 'u5', call: 'c3', text: '主旨\n內容', st: 'wait' });
    expect(plain(L.send(st, now, 'u6', '主旨', '內容', { one: true }))).toEqual({ mail: true, line: false });
    expect(plain(L.send(st, now, 'u7', '主旨', '內容', { one: true }))).toEqual({ mail: false, line: false });
    expect(L.sentText({ mail: 3, line: 2 })).toBe('寄信給 3 位、LINE 2 位');
    expect(L.sentText({ mail: 0, line: 0 })).toBe('');
  });

  test('發布班表：有信箱寄信、有 LINE 傳 LINE；通知紀錄按管道分開數', () => {
    const st = L.create({
      store: '日日麵飯館 信義店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'x',
    }, at(8));
    st.staff.find((s) => s.id === 'u5').email = 'kai@example.com';
    st.staff.find((s) => s.id === 'u6').email = 'jy@example.com';
    L.lineBind(st, 'u6', 'U6', at(8));
    L.lineBind(st, 'u7', 'U7', at(8));
    act(st, 'autoSchedule', { w: 1 }, 'u2', at(9));
    expect(msg(act(st, 'publish', { w: 1 }, 'u2', at(9, 5)))).toBe('下週班表已發布，寄信給 2 位、LINE 2 位');
    const b = L.mailBatches(st)[0];
    expect(plain(b.c)).toEqual({ mail: { wait: 2 }, line: { wait: 2 } });
    const line = st.outbox.find((x) => x.ch === 'line' && x.to === 'u7');
    expect(line.text).toMatch(/12\/7–12\/13 你有 \d+ 個班/);
    expect(line.text).toContain('請登入營運中樞按「確認收到」');
    expect(L.stName({ ch: 'line', st: 'noaddr' })).toBe('沒有綁定 LINE');
    expect(L.stName({ ch: 'mail', st: 'noaddr' })).toBe('沒有信箱');
  });
});

describe('每日排程與試用資料', () => {
  test('L.tick 一次做完：自動發布、確認提醒、過期徵人；沒事時回空字串', () => {
    const st = published();
    act(st, 'callOpen', { date: '2026-12-12', k: '晚班' }, 'u2', at(11));
    expect(L.tickDue(st, at(12))).toBe(false);
    expect(L.tick(st, at(12))).toBe('');
    const r = L.tick(st, at(17, 0, '2026-12-12'));
    expect(r).toMatch(/^提醒 \d+ 位確認班表；1 次徵人沒有人接$/);
    expect(L.tick(st, at(17, 1, '2026-12-12'))).toBe('');
    expect(L.tickDue(st, at(17, 1, '2026-12-12'))).toBe(false);
    expect(L.CRON_H).toBe(20);
  });

  test('試用資料：有綁 LINE 的人、徵人故事、下週的確認進度，通知都標成試用不送出', () => {
    const st = L.demo.seed(L.demo.at('2026-12-06', 12 * 60 + 15));
    expect(st.staff.filter((s) => s.line).map((s) => s.id).sort()).toEqual(['u2', 'u4', 'u7', 'u8']);
    expect(st.calls.length).toBeGreaterThan(0);
    expect(st.calls.every((c) => c.ask.length > 0 && c.ask.length <= L.CALL_MAX)).toBe(true);
    expect(st.calls.some((c) => c.st === 'open')).toBe(true);
    const now = L.clock(L.demo.at('2026-12-06', 12 * 60 + 15));
    const k = L.ackOf(st, now, L.addDays(L.monday(now.date), 7));
    expect(k.pub).toBe(true);
    expect(k.done.length).toBeGreaterThan(0);
    expect(k.left.length).toBeGreaterThan(0);
    expect(st.outbox.every((x) => x.st === 'demo')).toBe(true);
    expect(st.outbox.some((x) => x.ch === 'line')).toBe(true);
  });
});
