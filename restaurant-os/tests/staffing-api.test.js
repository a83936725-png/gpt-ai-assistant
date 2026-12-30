/* 伺服器的排班寄信、每週自動發布：用假的寄信服務（不會真的寄出），檢查金鑰只在伺服器、信箱只有本人和店長看得到、
   發布時寄給有填信箱的人、寄失敗／沒設定的狀態、時間到了第一個同步的人觸發自動發布（只做一次）。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';
import { claimSample, OWNER_PIN, STAFF_PIN } from './pins.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const OS = loadEngine();
const L = OS.live;
const KEY = 're_test_key_not_real';
const FROM = '日日麵飯館 <schedule@example.com>';
const T0 = Date.parse('2026-12-03T10:00:00+08:00'); // 週四 10:00
const close = (s) => new Promise((r) => { s.close(r); });

// 假的 Resend：記下每次呼叫，照設定回應
function fakeMail() {
  const calls = [];
  const g = { status: 200, fail: false };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    if (g.fail) throw new Error('network down');
    return { ok: g.status < 400, status: g.status, json: async () => ({ data: [] }) };
  };
  return { calls, g, fetchImpl };
}

async function boot(env, G, clock) {
  const app = express();
  app.use('/restaurant-os/api', createRestaurantRouter({
    store: new MemoryStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40), ...env }, now: () => clock.t, OS, fetchImpl: G.fetchImpl,
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}/restaurant-os/api` };
}

async function open(env, G, clock) {
  const { server, base } = await boot(env, G, clock);
  const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? { headers: { Authorization: `Bearer ${t}` } } : undefined);
  const get = (p, t) => api.get(`${base}/${p}`, t ? { headers: { Authorization: `Bearer ${t}` } } : undefined);
  const tok = {};
  const ids = {};
  const su = await post('setup', {
    store: '日日麵飯館 信義店', name: '林老闆', pin: OWNER_PIN, sample: true,
  });
  tok.owner = su.data.token;
  await claimSample(post, su, { only: ['陳怡君', '王小美', '張家豪'] });
  (await get('config')).data.staff.forEach((s) => { ids[s.name] = s.id; });
  tok.mgr = (await post('login', { sid: ids['陳怡君'], pin: STAFF_PIN })).data.token;
  tok.mei = (await post('login', { sid: ids['王小美'], pin: STAFF_PIN })).data.token;
  tok.kai = (await post('login', { sid: ids['張家豪'], pin: STAFF_PIN })).data.token;
  const act = (who, type, arg = {}) => post('action', { type, arg }, tok[who]);
  return {
    server, base, post, get, tok, ids, act,
  };
}
const staffArg = (st, id, extra) => {
  const s = st.staff.find((x) => x.id === id);
  return {
    id, name: s.name, title: s.title, role: s.role, area: s.area, wage: s.wage, ft: s.ft, cap: s.cap, ...extra,
  };
};

describe('排班寄信（伺服器，Resend）', () => {
  const G = fakeMail();
  const clock = { t: T0 };
  let S;
  beforeAll(async () => { S = await open({ RESEND_API_KEY: KEY, MAIL_FROM: FROM }, G, clock); });
  afterAll(() => close(S.server));

  test('config 只說有沒有設定寄信，不會給金鑰', async () => {
    const c = await S.get('config');
    expect(c.data.mail).toBe(true);
    expect(JSON.stringify(c.data)).not.toContain(KEY);
  });

  test('信箱：本人可以改自己的、店長可以幫員工填；格式不對會擋；其他員工看不到', async () => {
    expect((await S.act('mei', 'setEmail', { email: 'mei@example' })).status).toBe(400);
    const r = await S.act('mei', 'setEmail', { email: ' Mei.Wang@Example.com ' });
    expect(r.status).toBe(200);
    expect(r.data.msg).toContain('信箱已更新');
    const st = (await S.get('state', S.tok.mgr)).data.state;
    expect(st.staff.find((x) => x.id === S.ids['王小美']).email).toBe('Mei.Wang@Example.com');
    const r2 = await S.act('mgr', 'staffSave', staffArg(st, S.ids['張家豪'], { email: 'kai@example.com' }));
    expect(r2.status).toBe(200);
    // 員工：看得到自己的信箱，看不到別人的
    const kai = (await S.get('state', S.tok.kai)).data.state;
    expect(kai.staff.find((x) => x.id === S.ids['張家豪']).email).toBe('kai@example.com');
    expect(kai.staff.find((x) => x.id === S.ids['王小美']).email).toBeUndefined();
    // 員工不能改別人的信箱
    const no = await S.act('kai', 'staffSave', staffArg(st, S.ids['王小美'], { email: 'x@example.com' }));
    expect(no.status).toBe(400);
    expect(no.data.error).toBe('你的角色不能做這件事');
  });

  test('發布下週班表 → 寄給有填信箱的人（一次批次），員工只看得到寄給自己的信', async () => {
    expect((await S.act('mgr', 'autoSchedule', { w: 1 })).status).toBe(200);
    const n0 = G.calls.length;
    const r = await S.act('mgr', 'publish', { w: 1 });
    expect(r.status).toBe(200);
    expect(r.data.msg).toMatch(/寄信給 2 位/);
    expect(G.calls.length).toBe(n0 + 1);
    const c = G.calls[G.calls.length - 1];
    expect(c.url).toBe('https://api.resend.com/emails/batch');
    expect(c.init.method).toBe('POST');
    expect(c.init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(c.init.headers['Idempotency-Key']).toMatch(/^ros-/);
    expect(c.body.map((m) => m.to[0]).sort()).toEqual(['Mei.Wang@Example.com', 'kai@example.com']);
    c.body.forEach((m) => {
      expect(m.from).toBe(FROM);
      expect(m.subject).toMatch(/日日麵飯館 信義店.*班表/);
      expect(m.text).toMatch(/你好/);
    });
    // 店長看得到全部的寄信紀錄，狀態是已寄出
    const st = (await S.get('state', S.tok.mgr)).data.state;
    expect(st.outbox.length).toBe(2);
    expect(st.outbox.every((x) => x.st === 'sent')).toBe(true);
    // 員工只看得到寄給自己的
    const kai = (await S.get('state', S.tok.kai)).data.state;
    expect(kai.outbox.length).toBe(1);
    expect(kai.outbox[0].to).toBe(S.ids['張家豪']);
    // 回應裡不會有金鑰
    expect(JSON.stringify(st)).not.toContain(KEY);
  });

  test('寄信服務拒絕或連不上 → 標成寄送失敗（附原因），不會擋住發布，也不會一直重寄', async () => {
    G.g.status = 422;
    const r = await S.act('mgr', 'publish', { w: 1 });
    expect(r.status).toBe(200);
    let st = (await S.get('state', S.tok.mgr)).data.state;
    const last = st.outbox.slice(0, 2);
    expect(last.every((x) => x.st === 'fail' && /寄件人或信箱格式/.test(x.err))).toBe(true);
    G.g.status = 200;
    G.g.fail = true;
    await S.act('mgr', 'publish', { w: 1 });
    st = (await S.get('state', S.tok.mgr)).data.state;
    expect(st.outbox.slice(0, 2).every((x) => x.st === 'fail' && x.err === '連不上寄信服務')).toBe(true);
    G.g.fail = false;
    const n = G.calls.length;
    await S.get('state', S.tok.mgr); // 同步不會重寄失敗的信
    expect(G.calls.length).toBe(n);
  });
});

describe('沒設定寄信', () => {
  const G = fakeMail();
  const clock = { t: T0 };
  let S;
  beforeAll(async () => { S = await open({}, G, clock); });
  afterAll(() => close(S.server));

  test('發布照常，信標成「伺服器還沒設定寄信」，不會連出去', async () => {
    expect((await S.get('config')).data.mail).toBe(false);
    await S.act('mei', 'setEmail', { email: 'mei@example.com' });
    await S.act('mgr', 'autoSchedule', { w: 1 });
    const r = await S.act('mgr', 'publish', { w: 1 });
    expect(r.status).toBe(200);
    expect(r.data.msg).toMatch(/寄信給 1 位/);
    const st = (await S.get('state', S.tok.mgr)).data.state;
    expect(st.outbox[0].st).toBe('nokey');
    expect(L.MAIL_ST.nokey).toBe('伺服器還沒設定寄信');
    expect(G.calls.length).toBe(0);
  });
});

describe('每週自動發布（伺服器）', () => {
  const G = fakeMail();
  const clock = { t: T0 };
  let S;
  beforeAll(async () => { S = await open({ RESEND_API_KEY: KEY, MAIL_FROM: FROM }, G, clock); });
  afterAll(() => close(S.server));

  test('只有店長能設定；時間格式要對', async () => {
    const no = await S.act('kai', 'schedCfg', {
      on: true, dow: 3, t: 660, make: true,
    });
    expect(no.status).toBe(400);
    expect(no.data.error).toBe('你的角色不能做這件事');
    expect((await S.act('mgr', 'schedCfg', {
      on: true, dow: 3, t: 665, make: true,
    })).status).toBe(400);
    const r = await S.act('mgr', 'schedCfg', {
      on: true, dow: 3, t: 11 * 60, make: true,
    });
    expect(r.status).toBe(200);
    expect(r.data.msg).toBe('每週四 11:00 自動發布下週班表');
    await S.act('mei', 'setEmail', { email: 'mei@example.com' });
  });

  test('時間還沒到 → 同步只回「沒變」；時間到了第一個同步的人觸發：AI 排班、發布、寄信，只做一次', async () => {
    const s0 = (await S.get('state', S.tok.kai)).data;
    const rev = s0.state.rev;
    const nextMon = L.addDays(L.monday('2026-12-03'), 7);
    expect(s0.state.pub[nextMon]).toBeFalsy();
    clock.t = T0 + 30 * 60e3; // 10:30
    expect((await S.get(`state?rev=${rev}`, S.tok.kai)).data).toEqual({ same: true, rev });
    clock.t = T0 + 65 * 60e3; // 11:05
    const r = (await S.get(`state?rev=${rev}`, S.tok.kai)).data;
    expect(r.same).toBeUndefined();
    expect(r.state.pub[nextMon]).toBe(true);
    expect(r.state.shifts.filter((x) => x.date >= nextMon).length).toBeGreaterThan(0);
    expect(r.state.shifts.filter((x) => x.date >= nextMon).every((x) => !x.draft)).toBe(true);
    expect(G.calls.length).toBe(1);
    expect(G.calls[0].body.map((m) => m.to[0])).toEqual(['mei@example.com']);
    const st = (await S.get('state', S.tok.mgr)).data.state;
    expect(st.log.some((x) => x.who === '系統' && x.text === '每週自動發布：寄出班表')).toBe(true);
    // 再同步一次：不會再發布、再寄
    const r2 = (await S.get(`state?rev=${r.state.rev}`, S.tok.mgr)).data;
    expect(r2).toEqual({ same: true, rev: r.state.rev });
    expect(G.calls.length).toBe(1);
  });

  test('下週已經發布過 → 時間到了只記錄、不重寄', async () => {
    clock.t = T0 + 7 * 86400e3; // 下週四 10:00：店長先手動排好並發布
    await S.act('mgr', 'autoSchedule', { w: 1 });
    expect((await S.act('mgr', 'publish', { w: 1 })).status).toBe(200);
    const n = G.calls.length;
    clock.t = T0 + 7 * 86400e3 + 65 * 60e3; // 11:05
    const st = (await S.get('state', S.tok.mgr)).data.state;
    expect(st.log[0].text).toBe('每週自動發布：下週班表已經發布過');
    expect(G.calls.length).toBe(n);
  });

  test('員工的操作（POST /action）也會觸發', async () => {
    clock.t = T0 + 14 * 86400e3 + 65 * 60e3; // 再下週四 11:05
    const n = G.calls.length;
    const r = await S.act('mei', 'setEmail', { email: 'mei@example.com' });
    expect(r.status).toBe(200);
    const mon = L.addDays(L.monday('2026-12-17'), 7);
    expect(r.data.state.pub[mon]).toBe(true);
    expect(G.calls.length).toBe(n + 1);
    expect(L.schedDue((await S.get('state', S.tok.mgr)).data.state, clock.t)).toBe(false);
  });
});
