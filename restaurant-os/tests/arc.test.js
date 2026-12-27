/* 每月紀錄分開存：14 個月以前的出勤、請假、工資清冊、進貨、溫度紀錄從那家店的主資料搬到另外的地方（每月一欄），
   主資料不會越存越大；要下載、看更早的薪資單、下載備份時讀回來（GET /arc，員工只拿到自己的）。
   從備份還原、清除資料後救回都找得到；超過 5 年的刪掉。兩種資料庫都跑。 */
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
const http = axios.create({ validateStatus: () => true, maxBodyLength: Infinity, maxContentLength: Infinity });
const close = (s) => new Promise((r) => { s.close(r); });
async function serve(router) {
  const app = express();
  app.use('/api', router);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}/api` };
}
const bearer = (t) => ({ headers: { Authorization: `Bearer ${t}` } });
const size = (x) => Buffer.byteLength(JSON.stringify(x));
const ymAdd = (ym, n) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };

// 一家開了 5 年多的店：在職加上離職的 20 個人，每人每月 22 天班、偶爾請假，每月關帳、進貨 60 筆（有同一天一樣的兩張）、每天溫度 3 次
function fill(st, from, n) {
  const sids = st.staff.map((s) => s.id).concat(Array.from({ length: 20 - st.staff.length }, (_, i) => `gone${i}`));
  ['attArc', 'lvArc', 'payArc', 'posArc', 'hygArc'].forEach((k) => { st[k] = st[k] || {}; });
  for (let i = 0; i < n; i += 1) {
    const ym = ymAdd(from, i);
    sids.forEach((sid, j) => {
      (st.attArc[sid] = st.attArc[sid] || {})[ym] = Array.from({ length: 22 }, (_, d) => [String(d + 1).padStart(2, '0'), 540 + j, 1020 + j, 0]);
      (st.lvArc[sid] = st.lvArc[sid] || {})[ym] = [['05', 'sick', 4, 'ok']];
    });
    st.payArc[ym] = {
      at: `${ymAdd(ym, 1)}-05`, t: 600, by: 'u1', er2: 0, rows: sids.map((sid) => ({ sid, gross: 30000, ded: 2000, net: 28000, base: 30000 })),
    };
    st.posArc[ym] = Array.from({ length: 60 }, (_, d) => [String((d % 28) + 1).padStart(2, '0'), 'g1', '高麗菜', 'kg', 10, 10, 350, '菜商', 'got']);
    st.hygArc[ym] = Object.fromEntries(Array.from({ length: 28 }, (_, d) => [String(d + 1).padStart(2, '0'), [6, ['09:00', 'u2', 3, -18], ['14:00', 'u2', 4, -18], ['20:00', 'u3', 3, -19]]]));
  }
}

function flows(label, makeStore) {
  describe(`每月紀錄分開存（${label}）`, () => {
    let clock = T0;
    let srv; let base; let owner; let staff; let staffId; let kv;
    const post = (p, body, t) => http.post(`${base}/${p}`, body, t ? bearer(t) : undefined);
    const get = (p, t) => http.get(`${base}/${p}`, t ? bearer(t) : undefined);
    const note = (t, title) => post('action', { type: 'note', arg: { title, body: '' } }, t);
    const raw = () => kv.getJson('ros:state', clock);
    const put = (st) => kv.setJson('ros:state', st);
    beforeAll(async () => {
      kv = makeStore(() => clock);
      ({ server: srv, base } = await serve(createRestaurantRouter({
        store: kv, env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) }, now: () => clock, OS,
      })));
      const r = await post('setup', { store: '測試店', name: '林老闆', pin: OWNER_PIN, sample: true });
      expect(r.status).toBe(201);
      owner = r.data.token;
      const emp = r.data.state.staff.find((s) => s.role === 'staff');
      staffId = emp.id;
      staff = (await claimSample(post, r, { only: [emp.name] }))[emp.name];
    }, 60000);
    afterAll(() => close(srv));

    test('5 年的每月紀錄：存檔時 14 個月以前的搬出去，主資料小很多；超過 5 年的刪掉', async () => {
      const st = await raw();
      fill(st, '2021-06', 66); // 2021-06 ～ 2026-11
      // 這位員工 2022 年 7 月才來：之前的月份沒有他的紀錄
      Object.keys(st.payArc).filter((ym) => ym < '2022-07').forEach((ym) => {
        delete st.attArc[staffId][ym]; delete st.lvArc[staffId][ym];
        st.payArc[ym].rows = st.payArc[ym].rows.filter((x) => x.sid !== staffId);
      });
      const before = size(st);
      expect(before).toBeGreaterThan(900 * 1024); // 20 個人、5 年約 1 MB：每次同步、存檔都要整份讀寫
      await put(st);
      expect((await note(owner, '觸發存檔')).status).toBe(200);
      const after = await raw();
      expect(size(after)).toBeLessThan(before * 0.3);
      const hot = L.arcHotFrom(L.clock(clock).date);
      const keep = L.arcKeepFrom(L.clock(clock).date);
      expect(hot).toBe('2025-10');
      expect(keep).toBe('2021-12');
      expect(L.arcMonths(after).every((ym) => ym >= hot)).toBe(true);
      expect(L.arcMonths(after)).toContain('2026-11');
      const cold = Object.keys(after.arcCold).sort();
      expect(cold[0]).toBe('2021-12'); // 2021-06 ～ 2021-11 超過 5 年，刪掉
      expect(cold[cold.length - 1]).toBe('2025-09');
      expect(cold).toHaveLength(46);
      expect(after.arcNs).toMatch(/^[A-Za-z0-9_-]{16}$/);
      const one = await kv.hgetJson(`ros:arc:${after.arcNs}`, '2024-03', clock);
      expect(one.attArc[staffId]).toHaveLength(22);
      expect(one.posArc).toHaveLength(60);
      expect(one.payArc.rows).toHaveLength(20);
      expect(await kv.hgetJson(`ros:arc:${after.arcNs}`, '2021-11', clock)).toBeNull();
      const ix = await kv.hgetAllJson(`ros:arcix:${after.arcNs}`, clock);
      expect(Object.keys(ix).sort()).toEqual(cold);
      expect(ix['2024-03'].n).toBeGreaterThan(5000);
      expect(ix['2024-03'].s).toContain(staffId);
      expect(ix['2022-03'].s).not.toContain(staffId);
    });

    test('畫面拿到有哪些舊月份，拿不到放在哪裡；同步不會把舊月份帶回來', async () => {
      const s = (await get('state', owner)).data.state;
      expect(Object.keys(s.arcCold)).toHaveLength(46);
      expect(s).not.toHaveProperty('arcNs');
      expect(s.attArc[staffId]).not.toHaveProperty('2024-03');
      expect(s.arcCold['2024-03']).toEqual({ n: expect.any(Number) }); // 店長以上：不給每個月有誰
      const e = (await get('state', staff)).data.state;
      expect(e).not.toHaveProperty('arcNs');
      expect(Object.keys(e.arcCold).sort()[0]).toBe('2022-07'); // 員工：只有自己有紀錄的月份（他 2022 年 7 月才來）
      expect(Object.keys(e.arcCold)).toHaveLength(39);
      expect(e.arcCold['2024-03']).toBe(1);
    });

    test('GET /arc：老闆拿到全部；員工只拿到自己的出勤、請假、薪資單，拿不到進貨', async () => {
      const r = await get('arc?m=2024-01,2024-02,2024-03', owner);
      expect(r.status).toBe(200);
      expect(r.data.yms).toEqual(['2024-01', '2024-02', '2024-03']);
      const m = r.data.months['2024-02'];
      expect(Object.keys(m.attArc).length).toBeGreaterThan(3);
      expect(m.posArc).toHaveLength(60);
      expect(m.payArc.rows.length).toBeGreaterThan(3);
      const e = await get('arc?m=2024-03,2024-01,2024-02', staff);
      expect(e.status).toBe(200);
      const em = e.data.months['2024-02'];
      expect(Object.keys(em.attArc)).toEqual([staffId]);
      expect(Object.keys(em.lvArc)).toEqual([staffId]);
      expect(em.payArc.rows.map((x) => x.sid)).toEqual([staffId]);
      expect(em).not.toHaveProperty('posArc');
      expect(em.payArc).not.toHaveProperty('by');
      // 合併回去之後，原本的下載、薪資單照常算
      const s = (await get('state', staff)).data.state;
      L.arcPut(s, '2024-02', em);
      expect(L.attRows(s, staffId, '2024-02-01', '2024-02-29').length).toBe(23); // 22 天班＋1 天假
      expect(s.payArc['2024-02'].rows[0].net).toBe(28000);
    });

    test('GET /arc：月份不對 400、沒登入 401、一次最多 12 個月；沒有的月份不回', async () => {
      expect((await get('arc?m=2024-1', owner)).status).toBe(400);
      expect((await get('arc?m=', owner)).status).toBe(400);
      expect((await get('arc?m=2024-01')).status).toBe(401);
      const thirteen = Array.from({ length: 13 }, (_, i) => ymAdd('2023-01', i)).join(',');
      expect((await get(`arc?m=${thirteen}`, owner)).status).toBe(400);
      const twelve = Array.from({ length: 12 }, (_, i) => ymAdd('2023-01', i)).join(',');
      expect((await get(`arc?m=${twelve}`, owner)).data.yms).toHaveLength(12);
      const r = await get('arc?m=2021-01,2021-12,2024-03', owner); // 2021-01 超過 5 年、沒有
      expect(r.data.yms).toEqual(['2021-12', '2024-03']);
      const none = await get('arc?m=2026-01,2026-02', owner); // 還在主資料裡的月份
      expect(none.data).toEqual({ yms: [], months: {} });
    });

    test('同一個月又出現在主資料（例如補關帳）：合併進去、不重複', async () => {
      const st = await raw();
      const had = (await kv.hgetJson(`ros:arc:${st.arcNs}`, '2024-03', clock)).attArc[staffId];
      st.attArc[staffId]['2024-03'] = [had[0], ['31', 600, 900, 0]]; // 一筆已經搬出去的、一筆新的
      st.payArc['2024-03'] = { at: '2026-12-01', t: 900, by: 'u1', er2: 0, rows: [{ sid: staffId, gross: 31000, ded: 2000, net: 29000 }] };
      await put(st);
      expect((await note(owner, '又一次存檔')).status).toBe(200);
      const after = await raw();
      expect(after.attArc[staffId]).not.toHaveProperty('2024-03');
      const one = await kv.hgetJson(`ros:arc:${after.arcNs}`, '2024-03', clock);
      expect(one.attArc[staffId]).toHaveLength(23);
      expect(one.payArc.rows[0].net).toBe(29000); // 比較新關帳的那份
    });

    test('搬的時候資料庫出錯：這次先留在主資料、照常存檔，下次再搬', async () => {
      const st = await raw();
      st.posArc['2024-04'] = [['02', 'g9', '新食材', 'kg', 1, 1, 10, '', 'got']];
      await put(st);
      const orig = kv.hsetManyJson;
      kv.hsetManyJson = async () => { throw new Error('資料庫忙線'); };
      try {
        expect((await note(owner, '出錯時')).status).toBe(200);
      } finally { kv.hsetManyJson = orig; }
      expect((await raw()).posArc['2024-04']).toHaveLength(1);
      expect((await note(owner, '恢復後')).status).toBe(200);
      const after = await raw();
      expect(after.posArc).not.toHaveProperty('2024-04');
      const one = await kv.hgetJson(`ros:arc:${after.arcNs}`, '2024-04', clock);
      expect(one.posArc).toHaveLength(61);
    });

    test('過了一個月：滿 5 年的那個月刪掉，又一個月搬出去', async () => {
      clock += 31 * DAY; // 2027-01-03
      expect((await note(owner, '一月')).status).toBe(200);
      const after = await raw();
      expect(after.arcCold).not.toHaveProperty('2021-12');
      expect(after.arcCold).toHaveProperty('2025-10');
      expect(await kv.hgetJson(`ros:arc:${after.arcNs}`, '2021-12', clock)).toBeNull();
      expect(await kv.hgetJson(`ros:arcix:${after.arcNs}`, '2021-12', clock)).toBeNull();
    });

    test('下載的備份檔（含全部舊月份，超過 1 MB）還原：舊月份換成檔案裡的，原本的 30 天後才刪；可以換回來', async () => {
      // 跟畫面一樣：先把舊月份全部讀回來合併，再下載
      const s = (await get('state', owner)).data.state;
      const cold = Object.keys(s.arcCold).sort();
      for (let i = 0; i < cold.length; i += 12) {
        const j = (await get(`arc?m=${cold.slice(i, i + 12).join(',')}`, owner)).data; // eslint-disable-line no-await-in-loop
        Object.entries(j.months).forEach(([ym, pk]) => L.arcPut(s, ym, pk));
      }
      expect(L.arcMonths(s)[0]).toBe(cold[0]);
      expect(size(s)).toBeGreaterThan(900 * 1024); // 20 個人 5 年約 1 MB
      // 進貨比較多的店：檔案超過 1 MB（以前還原上限 1 MB，這種檔案還原不了）
      s.posArc['2023-01'] = s.posArc['2023-01'].concat(Array.from({ length: 3000 }, (_, i) => [String((i % 28) + 1).padStart(2, '0'), 'g2', '洋蔥', 'kg', 5, 5, 120, '菜商', 'got']));
      expect(size(s)).toBeGreaterThan(1024 * 1024);
      const oldNs = (await raw()).arcNs;
      s.notes = s.notes.filter((n) => n.title !== '一月'); // 跟現在不一樣，才看得出換了
      const r = await post('restore', { state: s }, owner);
      expect(r.status).toBe(200);
      const after = await raw();
      expect(after.arcNs).not.toBe(oldNs);
      expect(Object.keys(after.arcCold).sort()).toEqual(cold);
      expect(size(after)).toBeLessThan(400 * 1024);
      expect((await kv.hgetJson(`ros:arc:${after.arcNs}`, '2023-01', clock)).posArc).toHaveLength(3060);
      expect((await kv.hgetJson(`ros:arc:${after.arcNs}`, '2024-03', clock)).attArc[staffId]).toHaveLength(23);
      const gone = await kv.hgetAllJson('ros:arcgone', clock);
      expect(gone[oldNs]).toBe(clock + 30 * DAY);
      expect(await kv.hgetJson(`ros:arc:${oldNs}`, '2024-03', clock)).toBeTruthy(); // 還沒刪
      // 從自動備份換回還原之前的：原本那份舊月份又用得到，不會被刪
      const list = (await get('backups', owner)).data.list;
      const pre = list.find((b) => b.why === 'restore');
      const back = await post('backups/restore', { key: pre.key, pin: OWNER_PIN }, owner);
      expect(back.status).toBe(200);
      expect((await raw()).arcNs).toBe(oldNs);
      expect(Object.keys((await raw()).arcCold).sort()).toEqual(cold);
      expect((await kv.hgetAllJson('ros:arcgone', clock))[oldNs]).toBeUndefined();
    });

    test('清除資料：舊月份 30 天內還在（可以救回），30 天後排程刪掉', async () => {
      const ns = (await raw()).arcNs;
      expect((await post('wipe', { pin: OWNER_PIN }, owner)).status).toBe(200);
      const cron = () => http.get(`${base}/cron`, { headers: { 'user-agent': 'vercel-cron/1.0' } });
      expect((await cron()).status).toBe(200);
      expect(await kv.hgetJson(`ros:arc:${ns}`, '2024-03', clock)).toBeTruthy();
      clock += 31 * DAY;
      const c = await cron();
      expect(c.status).toBe(200);
      expect(c.data.did.some((x) => x.at === 'arc')).toBe(true);
      expect(await kv.hgetJson(`ros:arc:${ns}`, '2024-03', clock)).toBeNull();
      expect(await kv.hgetAllJson(`ros:arcix:${ns}`, clock)).toEqual({});
      expect(await kv.hgetAllJson('ros:arcgone', clock)).toEqual({});
    });
  });
}

flows('記憶體', () => new MemoryStore());
flows('Redis REST', (now) => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis({ now }) }));

describe('月份工具（瀏覽器和伺服器共用）', () => {
  test('arcPick／arcDrop／arcPut：拿出來、拿掉、放回去，重複放不會多', () => {
    const st = {
      attArc: { a: { '2024-01': [['01', 540, 1020, 0]], '2025-12': [['02', 1, 2, 0]] } }, lvArc: {}, payArc: { '2024-01': { at: '2024-02-05', t: 1, rows: [] } }, posArc: {}, hygArc: { '2024-01': { '01': [2] } },
    };
    expect(L.arcMonths(st)).toEqual(['2024-01', '2025-12']);
    const pk = L.arcPick(st, ['2024-01']);
    L.arcDrop(st, ['2024-01']);
    expect(L.arcMonths(st)).toEqual(['2025-12']);
    expect(st.attArc.a).not.toHaveProperty('2024-01');
    L.arcPut(st, '2024-01', pk['2024-01']);
    L.arcPut(st, '2024-01', pk['2024-01']);
    expect(st.attArc.a['2024-01']).toHaveLength(1);
    expect(st.hygArc['2024-01']['01']).toEqual([2]);
  });
  test('合併：工資清冊留比較晚關帳的；同一天溫度留筆數多的', () => {
    const a = { payArc: { at: '2024-02-05', t: 600, rows: [1] }, hygArc: { '01': [3, ['09:00', 'u', 3, -18]] } };
    L.arcMergePk(a, { payArc: { at: '2024-02-05', t: 540, rows: [2] }, hygArc: { '01': [3], '02': [1] } });
    expect(a.payArc.rows).toEqual([1]);
    expect(a.hygArc['01']).toHaveLength(2);
    expect(a.hygArc['02']).toEqual([1]);
    L.arcMergePk(a, { payArc: { at: '2024-03-01', t: 10, rows: [3] } });
    expect(a.payArc.rows).toEqual([3]);
  });
  test('試用（瀏覽器裡）不搬：L.prune 照舊留 5 年', () => {
    expect(L.ARC_HOT).toBe(14);
    expect(L.REC_YEARS).toBe(5);
  });
});
