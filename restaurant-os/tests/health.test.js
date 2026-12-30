/* GET /health：監控（.github/workflows/monitor.yml）每小時打一次。不用登入、只讀一個小鍵：
   資料庫連得上 200，連不上 503；不能讀整家店（店開久了主資料有幾百 KB，每小時讀一次會吃掉資料庫流量）。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore, RedisRestStore } from '../../mom-api/store.js';
import { fakeRedis } from '../../mom-app/tests/fake-redis.js';
import { OWNER_PIN } from './pins.js';

const OS = loadEngine();
const http = axios.create({ validateStatus: () => true });
const close = (s) => new Promise((r) => { s.close(r); });
async function serve(store) {
  const app = express();
  app.use('/api', createRestaurantRouter({
    store, env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'h'.repeat(40) }, OS,
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}/api` };
}

describe('GET /health', () => {
  const servers = [];
  afterAll(() => Promise.all(servers.map(close)));
  const up = async (store) => { const s = await serve(store); servers.push(s.server); return s.base; };

  test('資料庫連得上：200，不用登入、不快取', async () => {
    const base = await up(new MemoryStore());
    const r = await http.get(`${base}/health`);
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ ok: true, persistent: false });
    expect(r.headers['cache-control']).toBe('no-store');
  });

  test('Redis：門市開通、資料很多也只送 1 個指令、0 位元組', async () => {
    const calls = [];
    const fr = fakeRedis();
    const spy = { ...fr, post: async (url, args) => { calls.push(args); return fr.post(url, args); } };
    const kv = new RedisRestStore({ url: 'https://kv.example', token: 't', http: spy });
    const base = await up(kv);
    const s = await http.post(`${base}/setup`, { store: '測試店', name: '林老闆', pin: OWNER_PIN, sample: true });
    expect(s.status).toBe(201);
    calls.length = 0;
    const r = await http.get(`${base}/health`);
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ ok: true, persistent: true });
    expect(calls).toEqual([['GET', 'mom:x:ros:ping']]);
  });

  test('資料庫連不上：503，不洩漏錯誤內容', async () => {
    const kv = new MemoryStore();
    kv.getJson = async () => { throw new Error('ECONNREFUSED redis.internal:6379'); };
    const base = await up(kv);
    const r = await http.get(`${base}/health`);
    expect(r.status).toBe(503);
    expect(r.data).toEqual({ ok: false, error: 'db' });
    expect(JSON.stringify(r.data)).not.toMatch(/ECONNREFUSED|redis/);
  });
});
