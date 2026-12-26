/* 伺服器的 LINE 通知與每日排程：用假的 LINE（不會真的傳出去），檢查金鑰只在伺服器、綁定碼、webhook 簽章、
   班表和徵人傳到 LINE（徵人有「我可以／這次不行」按鈕，按了直接回覆）、封鎖就解除、送失敗的狀態、
   每天一次的排程（Vercel Cron）只有帶對密鑰才會跑，而且同一件事只做一次。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import crypto from 'crypto';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';
import { claimSample, OWNER_PIN, STAFF_PIN } from './pins.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const OS = loadEngine();
const L = OS.live;
const TOKEN = 'line_token_not_real';
const SECRET = 'line_secret_not_real';
const CRON = 'cron_secret_not_real_0123456789';
const T0 = Date.parse('2026-12-03T10:00:00+08:00'); // 週四 10:00
const close = (s) => new Promise((r) => { s.close(r); });
const sign = (raw) => crypto.createHmac('sha256', SECRET).update(raw).digest('base64');

// 假的 LINE：記下每次呼叫，照設定回應
function fakeLine() {
  const calls = [];
  const g = { status: 200, fail: false };
  const fetchImpl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, init, body });
    if (/\/bot\/info$/.test(url)) return { ok: true, status: 200, json: async () => ({ basicId: '@ros-test', displayName: '日日麵飯館 班表' }) };
    if (g.fail) throw new Error('network down');
    return { ok: g.status < 400, status: g.status, json: async () => ({}) };
  };
  const pushes = () => calls.filter((c) => c.url === 'https://api.line.me/v2/bot/message/push');
  const replies = () => calls.filter((c) => c.url === 'https://api.line.me/v2/bot/message/reply');
  return {
    calls, g, fetchImpl, pushes, replies,
  };
}

async function open(env, G, clock) {
  const app = express();
  app.use('/restaurant-os/api', createRestaurantRouter({
    store: new MemoryStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40), ...env }, now: () => clock.t, OS, fetchImpl: G.fetchImpl,
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/restaurant-os/api`;
  const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? { headers: { Authorization: `Bearer ${t}` } } : undefined);
  const get = (p, t, headers) => api.get(`${base}/${p}`, { headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(headers || {}) } });
  // LINE 送來的 webhook：原始內容簽章
  const hook = (events, sig) => {
    const raw = JSON.stringify({ destination: 'Ubot', events });
    return api.post(`${base}/line/webhook`, raw, { headers: { 'Content-Type': 'application/json', 'x-line-signature': sig === undefined ? sign(raw) : sig } });
  };
  const tok = {};
  const ids = {};
  const su = await post('setup', {
    store: '日日麵飯館 信義店', name: '林老闆', pin: OWNER_PIN, sample: true,
  });
  tok.owner = su.data.token;
  await claimSample(post, su, { only: ['陳怡君', '王小美', '林志豪', '張家豪'] });
  (await get('config')).data.staff.forEach((s) => { ids[s.name] = s.id; });
  tok.mgr = (await post('login', { sid: ids['陳怡君'], pin: STAFF_PIN })).data.token;
  tok.mei = (await post('login', { sid: ids['王小美'], pin: STAFF_PIN })).data.token;
  tok.hao = (await post('login', { sid: ids['林志豪'], pin: STAFF_PIN })).data.token;
  tok.kai = (await post('login', { sid: ids['張家豪'], pin: STAFF_PIN })).data.token;
  const act = (who, type, arg = {}) => post('action', { type, arg }, tok[who]);
  const state = async (who = 'mgr') => (await get('state', tok[who])).data.state;
  return {
    server, base, post, get, hook, tok, ids, act, state,
  };
}
const msgEv = (uid, text, rt = 'rt') => ({
  type: 'message', replyToken: rt, source: { type: 'user', userId: uid }, message: { type: 'text', id: '1', text },
});
const lastReply = (G) => { const r = G.replies(); return r.length ? r[r.length - 1].body.messages[0].text : ''; };

describe('LINE 通知（伺服器，Messaging API）', () => {
  const G = fakeLine();
  const clock = { t: T0 };
  let S;
  beforeAll(async () => { S = await open({ ROS_LINE_TOKEN: TOKEN, ROS_LINE_SECRET: SECRET }, G, clock); });
  afterAll(() => close(S.server));

  test('config 只說有沒有設定 LINE，不會給金鑰', async () => {
    const c = await S.get('config');
    expect(c.data.line).toBe(true);
    expect(JSON.stringify(c.data)).not.toContain(TOKEN);
    expect(JSON.stringify(c.data)).not.toContain(SECRET);
  });

  test('webhook：簽章不對、沒有簽章都擋下', async () => {
    expect((await S.hook([msgEv('Ux', 'hi')], 'bad')).status).toBe(401);
    expect((await S.hook([msgEv('Ux', 'hi')], '')).status).toBe(401);
    expect(G.replies().length).toBe(0);
  });

  test('加好友、亂傳字：回覆怎麼綁定', async () => {
    expect((await S.hook([{ type: 'follow', replyToken: 'f1', source: { type: 'user', userId: 'Unew' } }])).status).toBe(200);
    expect(lastReply(G)).toMatch(/^這裡是班表通知。要綁定/);
    const r = G.replies()[0];
    expect(r.body.replyToken).toBe('f1');
    expect(r.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    await S.hook([msgEv('Unew', '你好')]);
    expect(lastReply(G)).toMatch(/6 位數綁定碼/);
  });

  test('綁定碼：要登入；10 分鐘內有效、用過就失效；店長看得到誰綁了，但看不到 LINE 的 ID', async () => {
    expect((await S.post('line/code', {})).status).toBe(401);
    const r = await S.post('line/code', {}, S.tok.mei);
    expect(r.status).toBe(200);
    expect(r.data.code).toMatch(/^\d{6}$/);
    expect(r.data.exp).toBe(T0 + 600e3);
    expect(r.data.basicId).toBe('@ros-test');
    expect(r.data.add).toBe('https://line.me/R/ti/p/%40ros-test');
    await S.hook([msgEv('U-mei', r.data.code, 'b1')]);
    expect(lastReply(G)).toBe('綁定完成：王小美（日日麵飯館 信義店）。之後班表、徵人和確認提醒會傳到這裡。');
    // 同一個碼不能再用
    await S.hook([msgEv('U-other', r.data.code)]);
    expect(lastReply(G)).toMatch(/^綁定碼不對或已經過期/);
    // 過期
    const r2 = await S.post('line/code', {}, S.tok.hao);
    clock.t += 601e3;
    await S.hook([msgEv('U-hao', r2.data.code)]);
    expect(lastReply(G)).toMatch(/^綁定碼不對或已經過期/);
    const r3 = await S.post('line/code', {}, S.tok.hao);
    await S.hook([msgEv('U-hao', r3.data.code)]);
    expect(lastReply(G)).toMatch(/^綁定完成：林志豪/);
    const st = await S.state();
    expect(st.staff.find((x) => x.id === S.ids['王小美']).line).toBe(true);
    expect(st.staff.find((x) => x.id === S.ids['張家豪']).line).toBe(false);
    expect(JSON.stringify(st)).not.toContain('U-mei');
    expect(st.msgs.length).toBeGreaterThan(0);
  });

  test('發布班表：綁了 LINE 的人收到 LINE（文字訊息），狀態是已送出', async () => {
    expect((await S.act('mgr', 'autoSchedule', { w: 1 })).status).toBe(200);
    const n0 = G.pushes().length;
    const r = await S.act('mgr', 'publish', { w: 1 });
    expect(r.status).toBe(200);
    expect(r.data.msg).toMatch(/LINE 2 位/);
    const p = G.pushes().slice(n0);
    expect(p.map((x) => x.body.to).sort()).toEqual(['U-hao', 'U-mei']);
    p.forEach((x) => {
      expect(x.init.method).toBe('POST');
      expect(x.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
      expect(x.body.messages[0].type).toBe('text');
      expect(x.body.messages[0].text).toMatch(/班表\n.*你好/);
    });
    const st = await S.state();
    expect(st.outbox.filter((x) => x.ch === 'line').every((x) => x.st === 'sent')).toBe(true);
  });

  test('徵人：LINE 上有「我可以／這次不行」按鈕，按了直接回覆、先回先排', async () => {
    const n0 = G.pushes().length;
    const r = await S.act('mgr', 'callOpen', { date: '2026-12-12', k: '晚班' });
    expect(r.status).toBe(200);
    const p = G.pushes().slice(n0);
    expect(p.length).toBe(2);
    const m = p.find((x) => x.body.to === 'U-mei').body.messages[0];
    expect(m.type).toBe('template');
    expect(m.template.type).toBe('confirm');
    expect(Array.from(m.template.text).length).toBeLessThanOrEqual(240);
    expect(m.template.actions.map((a) => [a.label, a.data])).toEqual([['我可以', 'ros|s1|c1|1'], ['這次不行', 'ros|s1|c1|0']]);
    // 沒綁定的人按（例如轉傳）：擋下
    await S.hook([{ type: 'postback', replyToken: 'p0', source: { type: 'user', userId: 'U-stranger' }, postback: { data: 'ros|s1|c1|1' } }]);
    expect(lastReply(G)).toBe('這個 LINE 還沒綁定這家店的帳號');
    // 林志豪說不行、王小美接
    await S.hook([{ type: 'postback', replyToken: 'p1', source: { type: 'user', userId: 'U-hao' }, postback: { data: 'ros|s1|c1|0' } }]);
    expect(lastReply(G)).toBe('已回覆：這次不行');
    await S.hook([{ type: 'postback', replyToken: 'p2', source: { type: 'user', userId: 'U-mei' }, postback: { data: 'ros|s1|c1|1' } }]);
    expect(lastReply(G)).toMatch(/^已接下 12\/12（六） 17:00–21:30/);
    const st = await S.state();
    const c = st.calls.find((x) => x.id === 'c1');
    expect(c.st).toBe('done');
    expect(c.took).toBe(S.ids['王小美']);
    expect(st.shifts.some((x) => x.id === c.shift && x.sid === S.ids['王小美'])).toBe(true);
    // 再按一次
    await S.hook([{ type: 'postback', replyToken: 'p3', source: { type: 'user', userId: 'U-mei' }, postback: { data: 'ros|s1|c1|1' } }]);
    expect(lastReply(G)).toBe('你已經接了這個班');
    // 格式不對的 postback 不理
    const n1 = G.replies().length;
    await S.hook([{ type: 'postback', replyToken: 'p4', source: { type: 'user', userId: 'U-mei' }, postback: { data: 'ros|s1|x|1' } }]);
    expect(G.replies().length).toBe(n1);
  });

  test('送失敗：額度用完、連不上 LINE，各記下原因', async () => {
    G.g.status = 429;
    await S.act('mgr', 'ackRemind', { w: 1 });
    let st = await S.state();
    const fail = st.outbox.filter((x) => x.ch === 'line' && x.st === 'fail');
    expect(fail.length).toBeGreaterThan(0);
    expect(fail[0].err).toBe('LINE 本月訊息額度用完，或傳太快');
    G.g.status = 200;
    G.g.fail = true;
    expect((await S.act('mgr', 'ackRemind', { w: 1 })).status).toBe(200);
    st = await S.state();
    expect(st.outbox.some((x) => x.ch === 'line' && x.err === '連不上 LINE')).toBe(true);
    G.g.fail = false;
  });

  test('封鎖官方帳號：自動解除綁定', async () => {
    await S.hook([{ type: 'unfollow', source: { type: 'user', userId: 'U-hao' } }]);
    const st = await S.state();
    expect(st.staff.find((x) => x.id === S.ids['林志豪']).line).toBe(false);
    expect(st.staff.find((x) => x.id === S.ids['王小美']).line).toBe(true);
  });
});

describe('沒有設定 LINE 的伺服器', () => {
  const G = fakeLine();
  const clock = { t: T0 };
  let S;
  beforeAll(async () => { S = await open({}, G, clock); });
  afterAll(() => close(S.server));

  test('config.line 是 false；不能產生綁定碼；webhook 不存在；不會呼叫 LINE', async () => {
    expect((await S.get('config')).data.line).toBe(false);
    const r = await S.post('line/code', {}, S.tok.mei);
    expect(r.status).toBe(400);
    expect(r.data.error).toMatch(/還沒設定 LINE/);
    expect((await S.hook([msgEv('Ux', '123456')])).status).toBe(404);
    expect(G.calls.length).toBe(0);
  });
});

describe('每日排程（Vercel Cron）', () => {
  test('有設 CRON_SECRET：只有帶對的密鑰才會跑；時間到了提醒確認班表、徵人到時間結束，同一件事只做一次', async () => {
    const G = fakeLine();
    const clock = { t: T0 };
    const S = await open({ ROS_LINE_TOKEN: TOKEN, ROS_LINE_SECRET: SECRET, CRON_SECRET: CRON }, G, clock);
    try {
      const code = (await S.post('line/code', {}, S.tok.kai)).data.code;
      await S.hook([msgEv('U-kai', code)]);
      await S.act('mgr', 'autoSchedule', { w: 1 });
      await S.act('mgr', 'publish', { w: 1 });
      await S.act('mgr', 'callOpen', { date: '2026-12-12', k: '晚班' });
      expect((await S.get('cron')).status).toBe(401);
      expect((await S.get('cron', '', { 'User-Agent': 'vercel-cron/1.0' })).status).toBe(401);
      expect((await S.get('cron', 'wrong')).status).toBe(401);
      // 還沒到時間：沒事
      let r = await S.get('cron', CRON);
      expect(r.status).toBe(200);
      expect(r.data).toEqual({ ok: true, stores: 1, did: [] });
      // 第一個班（12/7）的前一天晚上 8 點：提醒還沒確認的人，綁了 LINE 的傳 LINE
      clock.t = Date.parse('2026-12-06T20:05:00+08:00');
      const n0 = G.pushes().length;
      r = await S.get('cron', CRON);
      expect(r.status).toBe(200);
      expect(r.data.did.length).toBe(1);
      expect(r.data.did[0].at).toBe('s1');
      expect(r.data.did[0].msg).toMatch(/^提醒 \d+ 位確認班表$/);
      const p = G.pushes().slice(n0);
      expect(p.map((x) => x.body.to)).toEqual(['U-kai']);
      expect(p[0].body.messages[0].text).toMatch(/還沒確認這週班表/);
      // 再跑一次：不會重複提醒
      r = await S.get('cron', CRON);
      expect(r.data.did).toEqual([]);
      // 徵人的班開始了還沒人接：結束
      clock.t = Date.parse('2026-12-12T20:05:00+08:00');
      r = await S.get('cron', CRON);
      expect(r.data.did[0].msg).toMatch(/1 次徵人沒有人接/);
      const st = await S.state();
      expect(st.calls.find((x) => x.id === 'c1').st).toBe('gone');
    } finally { await close(S.server); }
  });

  test('沒設密鑰：只接受 Vercel 排程的 User-Agent', async () => {
    const G = fakeLine();
    const clock = { t: T0 };
    const S = await open({}, G, clock);
    try {
      expect((await S.get('cron')).status).toBe(401);
      const r = await S.get('cron', '', { 'User-Agent': 'vercel-cron/1.0' });
      expect(r.status).toBe(200);
      expect(r.data).toEqual({ ok: true, stores: 1, did: [] });
    } finally { await close(S.server); }
  });
});
