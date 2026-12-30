/* 伺服器的 Google 評論同步：用假的 Google（不會真的連出去），檢查金鑰只在伺服器、權限、錯誤訊息、限流、不能自己送評論。 */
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
const KEY = 'test-places-key-not-real';
const T0 = Date.parse('2026-12-03T10:00:00+08:00');
const close = (s) => new Promise((r) => { s.close(r); });

// 假的 Places API：記下每次呼叫，照設定回應
function fakeGoogle() {
  const calls = [];
  const g = { status: 200, body: null, fail: false };
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (g.fail) throw new Error('network down');
    const body = g.body || (url.includes('searchText') ? {
      places: [{
        id: 'ChIJfakeplace0001', displayName: { text: '日日麵飯館 信義店' }, formattedAddress: '台北市信義區', rating: 4.3, userRatingCount: 212,
      }],
    } : {
      displayName: { text: '日日麵飯館 信義店' },
      rating: 4.3,
      userRatingCount: 213,
      googleMapsUri: 'https://maps.google.com/?cid=1',
      reviews: [
        {
          name: 'places/ChIJfakeplace0001/reviews/a1', rating: 1, text: { text: '吃完回家拉肚子，大家小心' }, authorAttribution: { displayName: '黃小姐' }, publishTime: '2026-12-03T01:00:00Z', googleMapsUri: 'https://www.google.com/maps/reviews/data=a1',
        },
        {
          name: 'places/ChIJfakeplace0001/reviews/a2', rating: 5, originalText: { text: '牛肉麵很好吃' }, authorAttribution: { displayName: 'Kevin' }, publishTime: '2026-12-02T05:00:00Z',
        },
        { name: '', rating: 5, publishTime: '2026-12-02T05:00:00Z' },
      ],
    });
    return { ok: g.status < 400, status: g.status, json: async () => body };
  };
  return { calls, g, fetchImpl };
}

async function boot(env, G) {
  const app = express();
  app.use('/restaurant-os/api', createRestaurantRouter({
    store: new MemoryStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40), ...env }, now: () => T0, OS, fetchImpl: G.fetchImpl,
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}/restaurant-os/api` };
}

describe('Google 評論同步（伺服器）', () => {
  const G = fakeGoogle();
  let srv; let base;
  const tok = {};
  const ids = {};
  const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? { headers: { Authorization: `Bearer ${t}` } } : undefined);
  const act = (who, type, arg = {}) => post('action', { type, arg }, tok[who]);
  beforeAll(async () => {
    ({ server: srv, base } = await boot({ GOOGLE_PLACES_API_KEY: KEY }, G));
    const su = await post('setup', {
      store: '日日麵飯館 信義店', name: '林老闆', pin: OWNER_PIN, sample: true,
    });
    tok.owner = su.data.token;
    await claimSample(post, su, { only: ['陳怡君', '王小美', '張家豪'] });
    (await api.get(`${base}/config`)).data.staff.forEach((s) => { ids[s.name] = s.id; });
    tok.mgr = (await post('login', { sid: ids['陳怡君'], pin: STAFF_PIN })).data.token;
    tok.mei = (await post('login', { sid: ids['王小美'], pin: STAFF_PIN })).data.token;
    tok.kai = (await post('login', { sid: ids['張家豪'], pin: STAFF_PIN })).data.token;
  });
  afterAll(() => close(srv));

  test('config 只說有沒有設定金鑰，不會給金鑰', async () => {
    const c = await api.get(`${base}/config`);
    expect(c.data.google).toBe(true);
    expect(JSON.stringify(c.data)).not.toContain(KEY);
  });
  test('還沒連結店家 → 400；不能從 /action 自己送評論', async () => {
    const r = await post('reviews/sync', {}, tok.mgr);
    expect(r.status).toBe(400);
    expect(r.data.error).toMatch(/還沒連結 Google 店家/);
    const f = await act('mgr', 'revImport', { items: [{ gid: 'x', stars: 1, ts: T0 }] });
    expect(f.status).toBe(403);
    expect(G.calls.length).toBe(0);
  });
  test('用店名找 Place ID：只有店長以上；送給 Google 的是金鑰標頭和欄位遮罩', async () => {
    expect((await post('reviews/find', { q: '日日麵飯館' }, tok.mei)).status).toBe(403);
    expect((await post('reviews/find', { q: 'x' }, tok.mgr)).status).toBe(400);
    const r = await post('reviews/find', { q: '日日麵飯館 信義' }, tok.mgr);
    expect(r.status).toBe(200);
    expect(r.data.places[0]).toMatchObject({ id: 'ChIJfakeplace0001', name: '日日麵飯館 信義店', count: 212 });
    const c = G.calls[G.calls.length - 1];
    expect(c.url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(c.init.method).toBe('POST');
    expect(c.init.headers['X-Goog-Api-Key']).toBe(KEY);
    expect(c.init.headers['X-Goog-FieldMask']).toMatch(/places\.id/);
    expect(JSON.parse(c.init.body).textQuery).toBe('日日麵飯館 信義');
    expect(JSON.stringify(r.data)).not.toContain(KEY);
  });
  test('設定店家和客服同事後同步：評論進來、交給客服同事、高風險通知；回應裡沒有金鑰', async () => {
    expect((await act('mgr', 'revSet', { place: 'ChIJfakeplace0001', name: '日日麵飯館 信義店', cs: [ids['王小美'], ids['李佳穎']] })).status).toBe(200);
    expect((await post('reviews/sync', {}, tok.kai)).status).toBe(403);
    const r = await post('reviews/sync', {}, tok.mei);
    expect(r.status).toBe(200);
    expect(r.data.msg).toMatch(/新的評論 2 則/);
    const c = G.calls[G.calls.length - 1];
    expect(c.url).toBe('https://places.googleapis.com/v1/places/ChIJfakeplace0001?languageCode=zh-TW');
    expect(c.init.headers['X-Goog-FieldMask']).toBe('displayName,rating,userRatingCount,googleMapsUri,reviews');
    expect(JSON.stringify(r.data)).not.toContain(KEY);
    const list = r.data.state.revs.list;
    expect(list.length).toBe(1); // 王小美只看得到交給自己的（高風險那則）
    expect(list[0]).toMatchObject({ stars: 1, lvl: 'high', to: ids['王小美'], author: '黃小姐' });
    const m = await api.get(`${base}/state`, { headers: { Authorization: `Bearer ${tok.mgr}` } });
    const all = m.data.state.revs;
    expect(all.list.length).toBe(2);
    expect(all.meta).toMatchObject({ rating: 4.3, count: 213, name: '日日麵飯館 信義店' });
    expect(all.sync).toMatchObject({ src: 'google', n: 2 });
    expect(all.list.find((x) => x.stars === 5).text).toBe('牛肉麵很好吃');
    expect(m.data.state.msgs.some((x) => /公關風險高/.test(x.text))).toBe(true);
  });
  test('再同步一次不會重複', async () => {
    const r = await post('reviews/sync', {}, tok.mgr);
    expect(r.data.msg).toBe('沒有新的評論');
  });
  test('Google 的錯誤翻成看得懂的話；連不上也不會當掉', async () => {
    G.g.status = 403;
    expect((await post('reviews/sync', {}, tok.mgr)).data.error).toMatch(/Places API \(New\)/);
    G.g.status = 404;
    expect((await post('reviews/sync', {}, tok.mgr)).data.error).toMatch(/找不到這家店/);
    G.g.status = 200;
    G.g.fail = true;
    const r = await post('reviews/sync', {}, tok.mgr);
    expect(r.status).toBe(502);
    expect(r.data.error).toMatch(/連不上 Google/);
    G.g.fail = false;
  });
  test('一家店 10 分鐘最多同步 6 次（上面已經 5 次）', async () => {
    expect((await post('reviews/sync', {}, tok.mgr)).status).toBe(200);
    const r = await post('reviews/sync', {}, tok.mgr);
    expect(r.status).toBe(429);
  });
});

describe('沒有設定金鑰', () => {
  const G = fakeGoogle();
  let srv; let base;
  beforeAll(async () => { ({ server: srv, base } = await boot({}, G)); });
  afterAll(() => close(srv));
  test('config google=false；同步回報要設定金鑰，不會連到 Google', async () => {
    expect((await api.get(`${base}/config`)).data.google).toBe(false);
    const t = (await api.post(`${base}/setup`, { store: '測試店', name: '老闆', pin: OWNER_PIN })).data.token;
    const r = await api.post(`${base}/reviews/sync`, {}, { headers: { Authorization: `Bearer ${t}` } });
    expect(r.status).toBe(400);
    expect(r.data.error).toMatch(/GOOGLE_PLACES_API_KEY/);
    expect(G.calls.length).toBe(0);
  });
});
