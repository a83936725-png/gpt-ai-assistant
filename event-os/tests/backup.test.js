/* 自動備份：每天第一次有人打開系統時存一份（壓縮、太大就分段），留 30 天；還原、清除示範資料前也先存一份。
 * 只有負責人看得到清單、下載、還原。另外：加到手機主畫面的名稱和圖示（公司印章）。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { MemoryStore, RedisRestStore } from '../../mom-api/store.js';
import { fakeRedis } from '../../mom-app/tests/fake-redis.js';

const EOS = loadCore();
const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });
const close = (s) => new Promise((r) => { s.close(r); });
const DAY = 86400 * 1000;
// 最小的 PNG：檔頭＋IHDR（伺服器只看檔頭和寬高）
const png = (w, h, pad = 40) => {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12); ihdr[16] = 8; ihdr[17] = 2;
  return `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.alloc(pad, 7)]).toString('base64')}`;
};
// 真的畫出來的 512 圖示大約幾十 KB：用 60KB 的假內容，確定伺服器收得下
const icons = (n = 0) => ({ 180: png(180 + n, 180), 192: png(192, 192), 512: png(512, 512, 60000) });

function flows(label, makeStore) {
  describe(`自動備份與主畫面圖示（${label}）`, () => {
    let srv; let base;
    let clock = Date.parse('2026-12-20T09:00:00+08:00');
    const tok = {};
    beforeAll(async () => {
      const app = express();
      app.use('/event-os/api', createEventRouter({
        store: makeStore(), env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'b'.repeat(40) }, EOS, now: () => clock, bkPart: 3000,
      }));
      srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
      base = `http://127.0.0.1:${srv.address().port}/event-os/api`;
    });
    afterAll(() => close(srv));
    const get = (p, t) => api.get(`${base}/${p}`, t ? auth(t) : undefined);
    const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? auth(t) : undefined);
    const list = async () => (await get('backups', tok.owner)).data.backups;

    test('開通後第一次打開系統：自動存今天的備份；同一天再打開不會重複存', async () => {
      tok.owner = (await post('setup', {
        company: '原准苑商行', name: '柏丞', pin: '2468', demo: true,
      })).data.token;
      expect(await list()).toEqual([]);
      // 登入名單：每次順序一樣，開通的負責人最前面、範例同事最後
      const cfg = (await get('config')).data.staff;
      expect((await get('config')).data.staff).toEqual(cfg);
      expect(cfg[0].id).toBe('st-owner');
      const firstDemo = cfg.findIndex((x) => x.demo);
      expect(firstDemo).toBeGreaterThan(0);
      expect(cfg.slice(firstDemo).every((x) => x.demo)).toBe(true);
      expect((await get('data', tok.owner)).status).toBe(200);
      let l = await list();
      expect(l).toHaveLength(1);
      expect(l[0]).toMatchObject({ id: '2026-12-20', kind: 'auto' });
      expect(l[0].counts.events).toBe(18);
      clock += 3 * 3600 * 1000;
      await get('data', tok.owner);
      l = await list();
      expect(l).toHaveLength(1);
    });

    test('只有負責人看得到、下載得到備份', async () => {
      expect((await post('staff-pin', { id: 'st-admin', pin: '2222' }, tok.owner)).status).toBe(200);
      tok.admin = (await post('login', { sid: 'st-admin', pin: '2222' })).data.token;
      expect((await get('backups', tok.admin)).status).toBe(403);
      expect((await get('backups/2026-12-20', tok.admin)).status).toBe(403);
      expect((await post('backups', {}, tok.admin)).status).toBe(403);
      expect((await get('backups')).status).toBe(401);
      // 行政會計打開系統也會觸發每天的備份（同一天已經有了，不會多一份）
      await get('data', tok.admin);
      expect(await list()).toHaveLength(1);
    });

    test('下載某一份：分段存的內容解壓縮回來，和當時的資料一樣', async () => {
      const r = await get('backups/2026-12-20', tok.owner);
      expect(r.status).toBe(200);
      const now = (await get('backup', tok.owner)).data.data;
      expect(r.data.data.events.map((e) => e.id).sort()).toEqual(now.events.map((e) => e.id).sort());
      expect(r.data.data.settings.company).toBe(now.settings.company);
      expect(r.data.backup.id).toBe('2026-12-20');
      // 測試把一段調成 3000 字：壓縮後幾十 KB 的資料分成很多段存，上面讀回來一樣，表示分段存讀都對
      expect((await get('backups/2026-12-21', tok.owner)).status).toBe(404);
      expect((await get('backups/nope', tok.owner)).status).toBe(404);
    });

    test('現在備份一次（手動）、清除示範資料前自動存一份、還原前自動存一份', async () => {
      const m = await post('backups', {}, tok.owner);
      expect(m.status).toBe(201);
      expect(m.data.backup.kind).toBe('manual');
      expect(m.data.backup.id).toMatch(/^2026-12-20-manual-[a-f0-9]{6}$/);
      const before = (await get('backup', tok.owner)).data.data;
      expect((await post('demo', { action: 'clear' }, tok.owner)).status).toBe(200);
      let l = await list();
      const bd = l.find((x) => x.kind === 'before-demo');
      expect(bd.counts.events).toBe(18);
      expect((await get('data', tok.owner)).data.data.events).toHaveLength(0);
      // 清錯了：還原到清除前那一份
      const snap = (await get(`backups/${bd.id}`, tok.owner)).data.data;
      expect((await post('restore', { data: snap }, tok.owner)).status).toBe(200);
      const after = (await get('data', tok.owner)).data.data;
      expect(after.events.map((e) => e.id).sort()).toEqual(before.events.map((e) => e.id).sort());
      l = await list();
      const br = l.find((x) => x.kind === 'before-restore');
      expect(br.counts.events).toBe(0); // 還原前的狀態（已經清掉示範資料）也存下來了
      expect(l.map((x) => x.kind).sort()).toEqual(['auto', 'before-demo', 'before-restore', 'manual']);
    });

    test('隔天第一次打開：再存一份；超過 30 天的舊備份自動清掉、內容也刪掉', async () => {
      clock += DAY;
      await get('data', tok.owner);
      expect((await list()).filter((x) => x.kind === 'auto').map((x) => x.id)).toEqual(['2026-12-21', '2026-12-20']);
      clock += 31 * DAY;
      await get('data', tok.owner);
      const l = await list();
      expect(l.map((x) => x.id)).toEqual(['2027-01-21']);
      expect((await get('backups/2026-12-20', tok.owner)).status).toBe(404);
    });

    test('主畫面：還沒有圖示時 manifest 有公司名稱、沒有圖示；圖示網址 404', async () => {
      const mf = await get('manifest');
      expect(mf.status).toBe(200);
      expect(mf.headers['content-type']).toMatch(/application\/manifest\+json/);
      const j = typeof mf.data === 'string' ? JSON.parse(mf.data) : mf.data;
      expect(j).toMatchObject({
        name: '原准苑商行', short_name: '原准苑商行', start_url: '/event-os/', display: 'standalone', icons: [],
      });
      expect((await get('icon/180.png')).status).toBe(404);
      expect((await get('icon/181.png')).status).toBe(404);
      expect((await get('config')).data.icon).toBe(null);
    });

    test('負責人傳圖示：只收對的 PNG 尺寸；傳好後 manifest、config、圖示網址都拿得到', async () => {
      // 上面時間往後跳了 30 多天（登入過期），也清過示範資料又還原（行政會計的 PIN 要重設）：重新登入
      tok.owner = (await post('login', { sid: 'st-owner', pin: '2468' })).data.token;
      expect((await post('staff-pin', { id: 'st-admin', pin: '2222' }, tok.owner)).status).toBe(200);
      tok.admin = (await post('login', { sid: 'st-admin', pin: '2222' })).data.token;
      expect((await post('icon', { key: 'seal1:原', png: icons() }, tok.admin)).status).toBe(403);
      expect((await post('icon', { key: 'seal1:原', png: icons() })).status).toBe(401);
      expect((await post('icon', { key: 'seal1:原', png: icons(1) }, tok.owner)).status).toBe(400); // 180 寬度不對
      expect((await post('icon', { key: 'seal1:原', png: { ...icons(), 512: 'data:image/jpeg;base64,AAAA' } }, tok.owner)).status).toBe(400);
      expect((await post('icon', { key: '', png: icons() }, tok.owner)).status).toBe(400);
      const r = await post('icon', { key: 'seal1:原', png: icons() }, tok.owner);
      expect(r.status).toBe(200);
      const { v } = r.data.icon;
      expect((await get('config')).data.icon).toEqual({ key: 'seal1:原', v });
      const img = await api.get(`${base}/icon/512.png`, { responseType: 'arraybuffer' });
      expect(img.status).toBe(200);
      expect(img.headers['content-type']).toBe('image/png');
      expect(Buffer.from(img.data).readUInt32BE(16)).toBe(512);
      const mf = await get('manifest');
      const j = typeof mf.data === 'string' ? JSON.parse(mf.data) : mf.data;
      expect(j.icons.map((x) => `${x.sizes}/${x.purpose}`)).toEqual(['192x192/any', '512x512/any', '512x512/maskable']);
      expect(j.icons[0].src).toBe(`/event-os/api/icon/192.png?v=${v}`);
    });
  });
}

flows('記憶體資料庫', () => new MemoryStore());
flows('Redis REST', () => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis() }));

describe('前端：登入頁記住上次登入的人', () => {
  test('store 讀資料成功就記下 me.id；登入頁把範例同事排最後、選好上次的人', () => {
    const fs = require('fs'); // eslint-disable-line global-require
    const store = fs.readFileSync(require.resolve('../js/store.js'), 'utf8');
    const app = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
    expect(store).toMatch(/localStorage\.setItem\(LS_LAST, r\.me\.id\)/);
    expect(app).toMatch(/all\.filter\(\(s\) => !s\.demo\), \.\.\.all\.filter\(\(s\) => s\.demo\)/);
    expect(app).toMatch(/s\.id === last \? ' selected' : ''/);
  });
});
