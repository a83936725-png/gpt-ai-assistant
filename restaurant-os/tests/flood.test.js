/* 擋灌爆：查不到的問題併成一個「補充 SOP」任務、每人每小時上限；打卡、請假的上限；
   資料太大時先精簡、再大就不存；自動同步沒變時不讀整份資料。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';
import { OWNER_PIN } from './pins.js';

const OS = loadEngine();
const L = OS.live;
const T0 = Date.parse('2026-12-03T10:00:00+08:00'); // 週四早上 10 點（台北）
const MIN = 60e3;
const fresh = () => {
  const st = L.create({ store: '測試店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePins: [] }, T0);
  return st;
};
const ids = (st) => st.staff.filter((s) => s.active && s.role === 'staff').map((s) => s.id);
const mgrOf = (st) => st.staff.find((s) => s.active && s.role === 'manager').id;
const sopqs = (st) => st.tasks.filter((t) => t.kind === 'sopq' || /^補充 SOP/.test(t.title));

describe('知識中心：查不到的問題', () => {
  test('好幾題查不到 → 只有一個「補充 SOP」任務，30 分鐘內只通知店長一次', () => {
    const st = fresh();
    const [a, b] = ids(st);
    const msgs0 = st.msgs.length;
    L.act(st, 'ask', { q: '鸚鵡飛進來' }, a, T0);
    L.act(st, 'ask', { q: '颱風停班' }, a, T0 + MIN);
    L.act(st, 'ask', { q: '隕石掉在門口' }, b, T0 + 2 * MIN);
    expect(sopqs(st)).toHaveLength(1);
    const t = sopqs(st)[0];
    expect(t.qs).toHaveLength(3);
    expect(t.title).toBe('補充 SOP：「隕石掉在門口」等 3 題');
    expect(st.msgs.length - msgs0).toBe(1);
    // 31 分鐘後又一題：再通知一次，告訴店長目前幾題
    L.act(st, 'ask', { q: '螢火蟲在廁所' }, b, T0 + 33 * MIN);
    expect(st.msgs.length - msgs0).toBe(2);
    expect(st.msgs[0].text).toContain('目前有 4 題待補充');
  });

  test('一樣的問題（空白、標點不同）算同一題：記問了幾次、誰問的；同一個人 10 分鐘內重問不再記', () => {
    const st = fresh();
    const [a, b] = ids(st);
    L.act(st, 'ask', { q: '鸚鵡飛進來？' }, a, T0);
    const qa0 = st.qa.length;
    expect(L.act(st, 'ask', { q: '鸚鵡 飛進來' }, a, T0 + MIN)).toContain('剛剛問過');
    expect(st.qa.length).toBe(qa0);
    L.act(st, 'ask', { q: '鸚鵡，飛進來!' }, b, T0 + 2 * MIN);
    const t = sopqs(st)[0];
    expect(t.qs).toHaveLength(1);
    expect(t.qs[0]).toMatchObject({ n: 2, who: [a, b] });
  });

  test('每人每小時最多記 20 題；過一小時又可以', () => {
    const st = fresh();
    const [a] = ids(st);
    for (let i = 0; i < L.ASK_MAX; i += 1) L.act(st, 'ask', { q: `奇怪的問題第 ${i} 號` }, a, T0 + i * 1000);
    expect(() => L.act(st, 'ask', { q: '再一題' }, a, T0 + 30 * MIN)).toThrow(/這一小時已經問了 20 題/);
    expect(sopqs(st)).toHaveLength(1);
    expect(sopqs(st)[0].qs.length).toBe(L.ASK_MAX);
    expect(() => L.act(st, 'ask', { q: '再一題' }, a, T0 + 61 * MIN)).not.toThrow();
  });

  test('「補充 SOP」最多記 30 題（最新的在前）', () => {
    const st = fresh();
    const crew = ids(st);
    for (let i = 0; i < 40; i += 1) L.act(st, 'ask', { q: `沒有答案的問題 ${i}` }, crew[i % crew.length], T0 + i * 1000);
    const t = sopqs(st)[0];
    expect(t.qs).toHaveLength(L.SOPQ_MAX);
    expect(t.qs[0].q).toBe('沒有答案的問題 39');
  });

  test('改版前一題一個的「補充 SOP：「…」」任務：下次有人問時併進來', () => {
    const st = fresh();
    const [a] = ids(st);
    st.seq.task += 2;
    st.tasks.push({ id: `t${st.seq.task - 1}`, date: '2026-12-02', phase: 'mid', title: '補充 SOP：「舊問題一」', due: 900, area: 'manager', sop: '' });
    st.tasks.push({ id: `t${st.seq.task}`, date: '2026-12-02', phase: 'mid', title: '補充 SOP：「舊問題二」', due: 900, area: 'manager', sop: '' });
    L.act(st, 'ask', { q: '新的問題' }, a, T0);
    expect(sopqs(st)).toHaveLength(1);
    expect(sopqs(st)[0].qs.map((x) => x.q)).toEqual(['新的問題', '舊問題一', '舊問題二']);
  });

  test('寫成 SOP 後查得到的題目從清單拿掉；全部補齊任務就消失', () => {
    const st = fresh();
    const [a] = ids(st);
    const mgr = mgrOf(st);
    L.act(st, 'ask', { q: '颱風停班' }, a, T0);
    L.act(st, 'ask', { q: '隕石掉在門口' }, a, T0 + MIN);
    L.act(st, 'docSave', { title: '颱風停班', steps: '看人事行政總處有沒有宣布停班\n停班就不開店，群組通知大家', kw: '颱風,停班' }, mgr, T0 + 5 * MIN);
    expect(sopqs(st)[0].qs.map((x) => x.q)).toEqual(['隕石掉在門口']);
    expect(st.log[0].chain.join('')).toContain('1 題現在查得到了，還剩 1 題');
    L.act(st, 'docSave', { title: '隕石掉在門口', steps: '先確認沒有人受傷\n打 110', kw: '隕石,門口' }, mgr, T0 + 6 * MIN);
    expect(sopqs(st)).toHaveLength(0);
  });

  test('沒做完的「補充 SOP」隔天還在今天的任務裡，過 7 天也不會被清掉；員工看不到問了什麼', () => {
    const st = fresh();
    const [a] = ids(st);
    const mgr = mgrOf(st);
    L.act(st, 'ask', { q: '颱風停班' }, a, T0);
    const id = sopqs(st)[0].id;
    const T9 = T0 + 9 * 86400e3;
    L.prune(st, L.clock(T9));
    expect(st.tasks.some((t) => t.id === id)).toBe(true);
    expect(L.derive(st, mgr, T9).tasks.some((t) => t.id === id)).toBe(true);
    const v = L.visible(st, a, T9);
    const vt = v.tasks.find((t) => t.id === id);
    expect(vt.title).toBe('補充 SOP');
    expect(vt.qs).toBeUndefined();
    // 店長勾完：今天還看得到（打勾的那一行），隔天就不在今天的任務裡，7 天後照一般任務清掉
    L.act(st, 'task', { id, done: true }, mgr, T9);
    expect(L.derive(st, mgr, T9).tasks.find((t) => t.id === id).done).toBeTruthy();
    expect(L.sopq(st)).toBe(null);
    expect(L.derive(st, mgr, T9 + 86400e3).tasks.some((t) => t.id === id)).toBe(false);
    L.prune(st, L.clock(T9 + 8 * 86400e3));
    expect(st.tasks.some((t) => t.id === id)).toBe(false);
    // 之後再有人問：開新的「補充 SOP」
    L.act(st, 'ask', { q: '鸚鵡飛進來' }, a, T9 + 8 * 86400e3);
    expect(L.sopq(st).id).not.toBe(id);
  });
});

describe('打卡、請假的上限', () => {
  test('一天最多 6 次上班卡', () => {
    const st = fresh();
    const [a] = ids(st);
    let ts = T0;
    for (let i = 0; i < 6; i += 1) {
      L.act(st, 'clockIn', {}, a, ts);
      L.act(st, 'clockOut', {}, a, ts + 5 * MIN);
      ts += 10 * MIN;
    }
    expect(() => L.act(st, 'clockIn', {}, a, ts)).toThrow(/6 次上班卡/);
  });

  test('請假只能申請一年內；等核准的最多 20 筆', () => {
    const st = fresh();
    const [a] = ids(st);
    expect(() => L.act(st, 'leaveReq', { date: '2028-01-05', why: '出國' }, a, T0)).toThrow(/一年內/);
    for (let i = 0; i < 20; i += 1) L.act(st, 'leaveReq', { date: L.addDays('2026-12-10', i), why: '私事' }, a, T0);
    expect(() => L.act(st, 'leaveReq', { date: '2027-01-20', why: '私事' }, a, T0)).toThrow(/20 筆請假/);
  });
});

describe('資料太大時精簡（L.compact）', () => {
  test('只砍操作紀錄、通知、問答、寄信、公告、盤點、評論；打卡、班表、每月紀錄不動', () => {
    const st = fresh();
    const [a] = ids(st);
    L.act(st, 'clockIn', {}, a, T0);
    st.attArc = { [a]: { '2026-01': [[5, 540, 1020, 0]] } };
    const keep = JSON.stringify([st.att, st.shifts, st.sales, st.attArc || null, st.payArc || null, st.leaves]);
    for (let i = 0; i < 400; i += 1) { st.log.push({ id: -i, date: '2026-11-01', t: 0, who: '', text: 'x', chain: [] }); st.msgs.push({ id: -i, date: '2026-11-01', t: 0, to: 'all', text: 'x' }); }
    st.outbox = st.outbox || [];
    st.outbox.push({ id: 'w1', st: 'wait', to: 'u1' });
    for (let i = 0; i < 80; i += 1) st.outbox.push({ id: `o${i}`, st: 'sent', to: 'u1' });
    const rev = st.rev;
    const out = L.compact(st, L.clock(T0 + 60 * MIN));
    expect(st.log.length).toBeLessThanOrEqual(101); // 加上精簡本身的一筆
    expect(st.msgs.length).toBe(80);
    expect(st.outbox.length).toBeLessThanOrEqual(51);
    expect(st.outbox.some((x) => x.id === 'w1')).toBe(true); // 還沒寄的信不能丟
    expect(out.log).toBeGreaterThan(0);
    expect(st.log[0].text).toContain('自動精簡');
    expect(st.rev).toBe(rev + 1);
    expect(JSON.stringify([st.att, st.shifts, st.sales, st.attArc || null, st.payArc || null, st.leaves])).toBe(keep);
  });
});

const close = (s) => new Promise((r) => { s.close(r); });
async function serve(router) {
  const app = express();
  app.use('/api', router);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}/api` };
}
const http = axios.create({ validateStatus: () => true });

describe('伺服器：資料大小、自動同步', () => {
  let clock = T0;
  const mem = new MemoryStore();
  const reads = [];
  const get = mem.getJson.bind(mem);
  mem.getJson = (k, n) => { reads.push(k); return get(k, n); };
  const env = { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) };
  const servers = [];
  const make = async (rules) => { const s = await serve(createRestaurantRouter({ store: mem, env, now: () => clock, OS, rules })); servers.push(s.server); return s.base; };
  let base; let tok;
  const bearer = (t) => ({ headers: { Authorization: `Bearer ${t}` } });
  beforeAll(async () => {
    base = await make({});
    const r = await http.post(`${base}/setup`, { store: '測試店', name: '林老闆', pin: OWNER_PIN });
    expect(r.status).toBe(201);
    tok = r.data.token;
  }, 30000);
  afterAll(() => Promise.all(servers.map(close)));

  test('自動同步沒變：只比版本，不讀整家店；有變就給新的；2 分鐘後再完整檢查一次', async () => {
    const first = await http.get(`${base}/state?rev=0`, bearer(tok));
    expect(first.status).toBe(200);
    const rev = first.data.state.rev;
    reads.length = 0;
    const same = await http.get(`${base}/state?rev=${rev}`, bearer(tok));
    expect(same.data).toEqual({ same: true, rev });
    expect(reads).not.toContain('ros:state');
    // 有人改了資料：版本不同，拿到整份
    expect((await http.post(`${base}/action`, { type: 'note', arg: { title: '明天公休', body: '' } }, bearer(tok))).status).toBe(200);
    const changed = await http.get(`${base}/state?rev=${rev}`, bearer(tok));
    expect(changed.data.state.rev).toBeGreaterThan(rev);
    // 超過 2 分鐘：走完整檢查（時間到了要做的事才不會漏）
    clock += 121e3;
    reads.length = 0;
    const again = await http.get(`${base}/state?rev=${changed.data.state.rev}`, bearer(tok));
    expect(again.data.same).toBe(true);
    expect(reads).toContain('ros:state');
    // 沒帶 token、token 被改過：照樣 401
    expect((await http.get(`${base}/state?rev=${changed.data.state.rev}`)).status).toBe(401);
    expect((await http.get(`${base}/state?rev=${changed.data.state.rev}`, bearer(`${tok}x`))).status).toBe(401);
  });

  test('登出、停用：「沒變」不帶任何資料；版本一變或要整份資料就 401', async () => {
    const li = await http.post(`${base}/login`, { sid: 'u1', pin: OWNER_PIN });
    const t2 = li.data.token;
    const s = await http.get(`${base}/state?rev=0`, bearer(t2));
    const { rev } = s.data.state;
    expect((await http.post(`${base}/logout`, {}, bearer(t2))).status).toBe(200);
    expect((await http.get(`${base}/state?rev=${rev}`, bearer(t2))).data).toEqual({ same: true, rev });
    expect((await http.get(`${base}/state`, bearer(t2))).status).toBe(401);
    expect((await http.post(`${base}/action`, { type: 'note', arg: { title: '有變', body: '' } }, bearer(tok))).status).toBe(200);
    expect((await http.get(`${base}/state?rev=${rev}`, bearer(t2))).status).toBe(401);
  }, 30000);

  test('超過 stateSoft：自動精簡、一天通知老闆一次；超過 stateMax：不存、回 413', async () => {
    const soft = await make({ stateSoft: 1024 });
    const note = (st) => st.msgs.filter((m) => m.text.startsWith('【系統】這家店的資料已經'));
    const r1 = await http.post(`${soft}/action`, { type: 'note', arg: { title: '公告一', body: '' } }, bearer(tok));
    expect(r1.status).toBe(200);
    expect(note(r1.data.state)).toHaveLength(1);
    const r2 = await http.post(`${soft}/action`, { type: 'note', arg: { title: '公告二', body: '' } }, bearer(tok));
    expect(note(r2.data.state)).toHaveLength(1);
    const hard = await make({ stateSoft: 1024, stateMax: 2048 });
    const before = (await http.get(`${base}/state`, bearer(tok))).data.state;
    const r3 = await http.post(`${hard}/action`, { type: 'note', arg: { title: '公告三', body: '' } }, bearer(tok));
    expect(r3.status).toBe(413);
    expect(r3.data.code).toBe('state_too_big');
    expect(r3.data.error || r3.data.message || '').toMatch(/下載備份/);
    const after = (await http.get(`${base}/state`, bearer(tok))).data.state;
    expect(after.rev).toBe(before.rev);
    expect(after.notes.some((n) => n.title === '公告三')).toBe(false);
  });
});
