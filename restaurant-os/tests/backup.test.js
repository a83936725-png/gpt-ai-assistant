/* 自動備份：每天第一次存檔時一份（留 7 份）、還原和清除之前各一份；老闆看清單、輸入 PIN 換回某一份；
   備份檔還原前嚴格檢查形狀。兩種資料庫都跑。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore, RedisRestStore } from '../../mom-api/store.js';
import { fakeRedis } from '../../mom-app/tests/fake-redis.js';
import { OWNER_PIN, claimSample } from './pins.js';

const OS = loadEngine();
const L = OS.live;
const T0 = Date.parse('2026-12-03T10:00:00+08:00');
const DAY = 86400e3;
const http = axios.create({ validateStatus: () => true });
const close = (s) => new Promise((r) => { s.close(r); });
async function serve(router) {
  const app = express();
  app.use('/api', router);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}/api` };
}
const bearer = (t) => ({ headers: { Authorization: `Bearer ${t}` } });

function flows(label, makeStore) {
  describe(`自動備份（${label}）`, () => {
    let clock = T0;
    let srv; let base; let owner; let mgr; let kv;
    const post = (p, body, t) => http.post(`${base}/${p}`, body, t ? bearer(t) : undefined);
    const get = (p, t) => http.get(`${base}/${p}`, t ? bearer(t) : undefined);
    const note = (t, title) => post('action', { type: 'note', arg: { title, body: '' } }, t);
    const list = async () => (await get('backups', owner)).data.list;
    beforeAll(async () => {
      kv = makeStore(() => clock);
      ({ server: srv, base } = await serve(createRestaurantRouter({
        store: kv, env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) }, now: () => clock, OS,
      })));
      const r = await post('setup', { store: '測試店', name: '林老闆', pin: OWNER_PIN, sample: true });
      expect(r.status).toBe(201);
      owner = r.data.token;
      const st = r.data.state;
      const m = st.staff.find((s) => s.role === 'manager');
      const tok = await claimSample(post, r, { only: [m.name] });
      mgr = tok[m.name];
    }, 60000);
    afterAll(() => close(srv));

    test('每天第一次存檔留一份，同一天不再多留；只有老闆看得到清單', async () => {
      expect((await list()).filter((b) => b.why === 'daily')).toHaveLength(1); // 開通那一次
      expect((await note(owner, '公告一')).status).toBe(200);
      expect((await note(owner, '公告二')).status).toBe(200);
      expect((await list()).filter((b) => b.why === 'daily')).toHaveLength(1);
      clock += DAY;
      expect((await note(owner, '隔天的公告')).status).toBe(200);
      const l = await list();
      expect(l.filter((b) => b.why === 'daily')).toHaveLength(2);
      expect(l[0].at).toBe(clock);
      expect(l[0].size).toBeGreaterThan(1000);
      expect(l[0]).not.toHaveProperty('name');
      expect((await get('backups', mgr)).status).toBe(403);
      expect((await get('backups')).status).toBe(401);
    });

    test('每日備份只留 7 份（舊的會刪掉）', async () => {
      for (let i = 0; i < 8; i += 1) {
        clock += DAY;
        expect((await note(owner, `第 ${i} 天`)).status).toBe(200); // eslint-disable-line no-await-in-loop
      }
      const l = await list();
      const daily = l.filter((b) => b.why === 'daily');
      expect(daily).toHaveLength(7);
      expect(daily[0].at).toBeGreaterThan(daily[6].at);
    });

    test('從自動備份換回：要 PIN；換之前現在的也留一份；換錯了還能再換回來', async () => {
      const before = (await get('state', owner)).data.state;
      const old = (await list()).filter((b) => b.why === 'daily')[3];
      expect((await post('backups/restore', { key: old.key, pin: '000000' }, owner)).status).toBe(403);
      expect((await post('backups/restore', { key: 'ros:state', pin: OWNER_PIN }, owner)).status).toBe(404);
      expect((await post('backups/restore', { key: old.key, pin: OWNER_PIN }, mgr)).status).toBe(403);
      const r = await post('backups/restore', { key: old.key, pin: OWNER_PIN }, owner);
      expect(r.status).toBe(200);
      expect(r.data.tempPins).toEqual([]); // 人都還在，PIN 照舊
      expect(r.data.state.rev).toBeGreaterThan(before.rev);
      expect(r.data.state.notes.length).toBeLessThan(before.notes.length);
      const undo = (await list()).find((b) => b.why === 'undo');
      expect(undo).toBeTruthy();
      // 店長的登入不受影響（PIN、登入版本跟著現在的帳號）
      expect((await get('state', mgr)).status).toBe(200);
      const back = await post('backups/restore', { key: undo.key, pin: OWNER_PIN }, owner);
      expect(back.status).toBe(200);
      expect(back.data.state.notes.map((n) => n.id)).toEqual(before.notes.map((n) => n.id));
    });

    test('備份檔還原：形狀不對擋下來；還原之前現在的留一份', async () => {
      const cur = (await get('state', owner)).data.state;
      const bad1 = await post('restore', { state: { v: 1, staff: [] } }, owner);
      expect(bad1.status).toBe(400);
      expect(bad1.data.error).toContain('沒有還原');
      const broken = JSON.parse(JSON.stringify(cur));
      broken.shifts.push({ id: 'x', sid: 'u1', date: '不是日期', s: 600, e: 900 });
      const bad2 = await post('restore', { state: broken }, owner);
      expect(bad2.status).toBe(400);
      expect(bad2.data.error).toMatch(/shifts 第 \d+ 筆的 date 不對/);
      const n0 = (await list()).filter((b) => b.why === 'restore').length;
      const ok = await post('restore', { state: JSON.parse(JSON.stringify(cur)) }, owner);
      expect(ok.status).toBe(200);
      expect((await list()).filter((b) => b.why === 'restore').length).toBe(n0 + 1);
    });

    test('清除全部資料之前留一份；清除後清單還在資料庫裡（30 天內可以找負責系統的人救回來）', async () => {
      const cur = (await get('state', owner)).data.state;
      expect((await post('wipe', { pin: OWNER_PIN }, owner)).status).toBe(200);
      const raw = await kv.getJson('ros:baks:s1', clock);
      const w = raw.find((b) => b.why === 'wipe');
      expect(w).toBeTruthy();
      const snap = await kv.getJson(w.key, clock);
      expect(snap.rev).toBe(cur.rev);
      expect(snap.staff.find((s) => s.id === 'u1').pin).toMatch(/^scrypt/); // 跟資料庫裡一樣，含 PIN 雜湊
      expect((await http.get(`${base}/config`)).data.ready).toBe(false);
    });
  });
}

flows('記憶體', () => new MemoryStore());
flows('Redis REST', (now) => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis({ now }) }));

describe('嚴格檢查備份檔（L.checkBackup）', () => {
  test('系統自己的資料都過得了：開通、範例店、試用 4 週、員工看得到的版本', () => {
    const a = L.create({ store: 'x', ownerName: 'a', ownerPin: 'x', sample: true, samplePins: [] }, T0);
    expect(L.checkBackup(a)).toBe('');
    expect(L.checkBackup(L.create({ store: 'x', ownerName: 'a', ownerPin: 'x' }, T0))).toBe('');
    expect(L.checkBackup(JSON.parse(JSON.stringify(L.visible(a, 'u1', T0))))).toBe('');
  });
  test('少了東西、型別不對、沒有老闆、編號比人小：說出哪裡不對', () => {
    const a = L.create({ store: 'x', ownerName: 'a', ownerPin: 'x', sample: true, samplePins: [] }, T0);
    const c = () => JSON.parse(JSON.stringify(a));
    expect(L.checkBackup(null)).toBe('不是這個系統匯出的檔案');
    expect(L.checkBackup({ ...c(), v: 2 })).toBe('不是這個系統匯出的檔案');
    const x1 = c(); delete x1.att; expect(L.checkBackup(x1)).toBe('少了 att');
    const x2 = c(); x2.staff[0].wage = '很多'; expect(L.checkBackup(x2)).toMatch(/staff 第 1 筆的 wage 不對/);
    const x3 = c(); x3.staff.forEach((s) => { if (s.role === 'owner') s.active = false; }); expect(L.checkBackup(x3)).toBe('沒有老闆帳號');
    const x4 = c(); x4.seq.u = 1; expect(L.checkBackup(x4)).toBe('人員編號 seq.u 比現有的人小');
    const x5 = c(); x5.staff.push({ ...x5.staff[1] }); expect(L.checkBackup(x5)).toBe('人員有重複的 id');
    const x6 = c(); x6.sales['昨天'] = { rev: 1, orders: 1 }; expect(L.checkBackup(x6)).toMatch(/日結/);
  });
});
