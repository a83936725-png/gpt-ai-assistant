/* 不讓資料被灌爆：知識中心查不到的問題併成一個「補充 SOP」任務、每人每小時最多問 20 題；請假、打卡的上限；資料快滿時自動精簡。 */
import { describe, expect, test } from '@jest/globals';
import { loadEngine } from '../../restaurant-api/index.js';

const OS = loadEngine();
const L = OS.live;
// 2026-12-03（四）10:00 台北
const T0 = Date.parse('2026-12-03T10:00:00+08:00');
const MIN = 60e3;

function store() {
  const st = L.create({
    store: '測試店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePin: 'y',
  }, T0);
  st.staff.forEach((s) => { s.pinTemp = false; });
  return st;
}
const idOf = (st, name) => st.staff.find((s) => s.name === name).id;
const sopTasks = (st) => st.tasks.filter((t) => /補充 SOP/.test(t.title));
const unknown = (i) => `第 ${i} 個沒人寫過的問題 xyz${i}`;

describe('知識中心：查不到的問題併成一個「補充 SOP」任務', () => {
  test('問 10 個不同的、查不到的問題：只有 1 個任務，裡面列 10 題；店長的通知 30 分鐘最多一則', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    const msgs = st.msgs.length;
    for (let i = 0; i < 10; i += 1) L.act(st, 'ask', { q: unknown(i) }, mei, T0 + i * MIN);
    const ts = sopTasks(st);
    expect(ts).toHaveLength(1);
    expect(ts[0].kind).toBe('sopq');
    expect(ts[0].area).toBe('manager');
    expect(ts[0].qs).toHaveLength(10);
    expect(ts[0].qs[0].q).toBe(unknown(9)); // 最新的在前
    expect(ts[0].title).toBe(`補充 SOP：「${unknown(9)}」等 10 題`);
    const notes = st.msgs.slice(0, st.msgs.length - msgs).filter((m) => /知識中心/.test(m.text));
    expect(notes).toHaveLength(1);
    // 過了 30 分鐘的新問題才會再通知
    L.act(st, 'ask', { q: unknown(10) }, mei, T0 + 45 * MIN);
    expect(st.msgs[0].text).toMatch(/目前有 11 題待補充/);
  });

  test('同一題換個標點、空白、大小寫算同一題：記次數和誰問的，不會多一題', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    const lee = idOf(st, '李佳穎');
    L.act(st, 'ask', { q: 'WiFi 密碼是多少？' }, mei, T0);
    L.act(st, 'ask', { q: 'wifi密碼是多少' }, lee, T0 + MIN);
    L.act(st, 'ask', { q: '  WIFI 密碼 是多少!! ' }, lee, T0 + 20 * MIN);
    const [t] = sopTasks(st);
    expect(t.qs).toHaveLength(1);
    expect(t.qs[0]).toMatchObject({ q: 'WiFi 密碼是多少？', n: 3, who: [mei, lee] });
    expect(L.qKey('「湯 太鹹」怎麼辦？')).toBe(L.qKey('湯太鹹怎麼辦'));
  });

  test('同一個人 10 分鐘內重複問一樣的：不再記一次', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    L.act(st, 'ask', { q: unknown(1) }, mei, T0);
    const qa = st.qa.length;
    expect(L.act(st, 'ask', { q: unknown(1) }, mei, T0 + 2 * MIN)).toMatch(/剛剛問過/);
    expect(st.qa.length).toBe(qa);
    expect(sopTasks(st)[0].qs[0].n).toBe(1);
  });

  test('每人每小時最多 20 題，第 21 題擋下並說明；一小時後可以再問；別人不受影響', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    for (let i = 0; i < 20; i += 1) L.act(st, 'ask', { q: unknown(i) }, mei, T0 + i * MIN);
    expect(() => L.act(st, 'ask', { q: unknown(99) }, mei, T0 + 30 * MIN)).toThrow(/這一小時已經問了 20 題/);
    expect(L.act(st, 'ask', { q: unknown(100) }, idOf(st, '李佳穎'), T0 + 30 * MIN)).toMatch(/轉給店長/);
    expect(L.act(st, 'ask', { q: unknown(101) }, mei, T0 + 61 * MIN)).toMatch(/轉給店長/);
    // 查得到答案的也算在 20 題裡（一樣會寫一筆紀錄）
    expect(sopTasks(st)).toHaveLength(1);
  });

  test('最多記 30 題（最新的留下）；店長勾完成後，下一題開新的任務', () => {
    const st = store();
    const people = L.crew(st).map((s) => s.id);
    for (let i = 0; i < 40; i += 1) L.act(st, 'ask', { q: unknown(i) }, people[i % people.length], T0 + i * MIN);
    const [t] = sopTasks(st);
    expect(t.qs).toHaveLength(L.SOPQ_MAX);
    expect(t.qs[0].q).toBe(unknown(39));
    const mgr = idOf(st, '陳怡君');
    L.act(st, 'task', { id: t.id, done: true }, mgr, T0 + 50 * MIN);
    expect(L.sopq(st)).toBeNull();
    L.act(st, 'ask', { q: unknown(77) }, people[0], T0 + 70 * MIN);
    const open = L.sopq(st);
    expect(open.id).not.toBe(t.id);
    expect(open.qs).toHaveLength(1);
  });

  test('還沒做完的任務隔天還在今天的任務裡，不會在第 8 天被清掉', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    L.act(st, 'ask', { q: unknown(1) }, mei, T0);
    const t = L.sopq(st);
    const later = T0 + 9 * 86400e3;
    L.prune(st, L.clock(later)); // 每個動作之後都會整理舊資料
    expect(st.tasks.some((x) => x.id === t.id)).toBe(true);
    const D = L.derive(st, idOf(st, '陳怡君'), later);
    expect(D.tasks.some((x) => x.id === t.id && !x.done)).toBe(true);
    // 員工拿到的資料裡看不到別人問了什麼
    const v = L.visible(st, idOf(st, '李佳穎'), later);
    const vt = v.tasks.find((x) => x.id === t.id);
    expect(vt.qs).toBeUndefined();
    expect(vt.title).toBe('補充 SOP');
  });

  test('寫好 SOP：查得到的問題自動拿掉；全部都有答案了，任務就消失', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    const mgr = idOf(st, '陳怡君');
    L.act(st, 'ask', { q: '冷氣遙控器放哪裡 qqq' }, mei, T0);
    L.act(st, 'ask', { q: '頂樓鐵門 zzz 怎麼開' }, mei, T0 + MIN);
    expect(L.sopq(st).qs).toHaveLength(2);
    L.act(st, 'docSave', { title: '冷氣遙控器', steps: '放在櫃台第二個抽屜', kw: 'qqq' }, mgr, T0 + 10 * MIN);
    expect(L.sopq(st).qs.map((x) => x.q)).toEqual(['頂樓鐵門 zzz 怎麼開']);
    expect(L.sopq(st).title).toBe('補充 SOP：「頂樓鐵門 zzz 怎麼開」');
    expect(st.log[0].chain.join('')).toMatch(/1 題現在查得到了，還剩 1 題/);
    L.act(st, 'docSave', { title: '頂樓鐵門', steps: '鑰匙在店長櫃\n往上推再拉開', kw: 'zzz' }, mgr, T0 + 20 * MIN);
    expect(L.sopq(st)).toBeNull();
    expect(sopTasks(st)).toHaveLength(0);
    expect(st.log[0].chain.join('')).toMatch(/全部補齊/);
  });

  test('舊版一題一個的「補充 SOP」任務：下一次有人問時併進來', () => {
    const st = store();
    const date = L.clock(T0).date;
    ['舊問題一', '舊問題二'].forEach((q, i) => st.tasks.push({
      id: `t${900 + i}`, date, phase: 'mid', title: `補充 SOP：「${q}」`, due: 720, area: 'manager', sop: '',
    }));
    L.act(st, 'ask', { q: unknown(1) }, idOf(st, '王小美'), T0);
    const ts = sopTasks(st);
    expect(ts).toHaveLength(1);
    expect(ts[0].qs.map((x) => x.q).sort()).toEqual([unknown(1), '舊問題一', '舊問題二'].sort());
  });
});

describe('請假、打卡的上限', () => {
  test('請假只能申請 90 天內；同時最多 10 筆等核准', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    const today = L.clock(T0).date;
    expect(() => L.act(st, 'leaveReq', { date: L.addDays(today, 91) }, mei, T0)).toThrow(/90 天/);
    for (let i = 1; i <= 10; i += 1) L.act(st, 'leaveReq', { date: L.addDays(today, i) }, mei, T0);
    expect(() => L.act(st, 'leaveReq', { date: L.addDays(today, 11) }, mei, T0)).toThrow(/10 筆請假在等核准/);
    expect(L.act(st, 'leaveReq', { date: L.addDays(today, 11) }, idOf(st, '李佳穎'), T0)).toMatch(/已送出/);
  });

  test('一天最多打 6 次上班卡', () => {
    const st = store();
    const mei = idOf(st, '王小美');
    for (let i = 0; i < 6; i += 1) {
      L.act(st, 'clockIn', {}, mei, T0 + i * 20 * MIN);
      L.act(st, 'clockOut', {}, mei, T0 + i * 20 * MIN + 5 * MIN);
    }
    expect(() => L.act(st, 'clockIn', {}, mei, T0 + 130 * MIN)).toThrow(/6 次上班卡/);
  });
});

describe('資料快滿時自動精簡（L.compact）', () => {
  test('砍短操作紀錄、通知、問答、舊的叫貨單；打卡、班表、日結不動', () => {
    const st = store();
    const now = L.clock(T0);
    for (let i = 0; i < 400; i += 1) st.log.push({ id: 1000 + i, date: now.date, t: 600, who: '', text: `x${i}`, chain: [] });
    for (let i = 0; i < 300; i += 1) st.msgs.push({ id: 1000 + i, date: now.date, t: 600, to: 'all', text: `m${i}` });
    st.pos.push({ id: 'PO-OLD', iid: st.ing[0].id, qty: 1, cost: 1, sup: '', date: L.addDays(now.date, -70), at: 600, eta: 700, st: 'arrived' });
    st.pos.push({ id: 'PO-SENT', iid: st.ing[0].id, qty: 1, cost: 1, sup: '', date: L.addDays(now.date, -70), at: 600, eta: 700, st: 'sent' });
    const keep = { att: st.att.length, shifts: st.shifts.length, sales: Object.keys(st.sales).length };
    const out = L.compact(st, now);
    expect(st.log.length).toBeLessThanOrEqual(151); // 150 筆＋精簡這件事本身
    expect(st.msgs).toHaveLength(100);
    expect(out.msgs).toBeGreaterThan(0);
    expect(st.pos.some((p) => p.id === 'PO-OLD')).toBe(false);
    expect(st.pos.some((p) => p.id === 'PO-SENT')).toBe(true); // 還沒驗收的留著
    expect({ att: st.att.length, shifts: st.shifts.length, sales: Object.keys(st.sales).length }).toEqual(keep);
    expect(st.log[0].text).toMatch(/自動精簡/);
    expect(L.checkBackup(JSON.parse(JSON.stringify(st)))).toBe('');
  });
});
