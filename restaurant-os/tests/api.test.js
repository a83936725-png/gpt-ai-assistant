/* 餐廳營運中樞（正式營運版）的伺服器：開通、登入、各角色權限、PIN、還原、清除、同時寫入，兩種資料庫都跑。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import {
  MemoryStore, RedisRestStore, redisRestEnv, databaseEnvNames, storeFromEnv,
} from '../../mom-api/store.js';
import { fakeRedis } from '../../mom-app/tests/fake-redis.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const OS = loadEngine();
async function serve(router) {
  const app = express();
  app.use('/restaurant-os/api', router);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}/restaurant-os/api` };
}
const close = (s) => new Promise((r) => { s.close(r); });
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });
// 2026-12-03（四）10:00 台北
const T0 = Date.parse('2026-12-03T10:00:00+08:00');

function flows(label, makeStore) {
  describe(`正式營運版 API（${label}）`, () => {
    let srv; let base; let clock = T0;
    const tok = {};
    const ids = {};
    const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? auth(t) : undefined);
    const act = (who, type, arg = {}) => post('action', { type, arg }, tok[who]);
    beforeAll(async () => {
      ({ server: srv, base } = await serve(createRestaurantRouter({
        store: makeStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) }, now: () => clock, OS,
      })));
    });
    afterAll(() => close(srv));

    test('還沒開通：config 回報 ready false；沒登入不能讀資料', async () => {
      const c = await api.get(`${base}/config`);
      expect(c.status).toBe(200);
      expect(c.data).toMatchObject({ ok: true, ready: false, staff: [] });
      expect((await api.get(`${base}/state`)).status).toBe(401);
      expect((await post('action', { type: 'clockIn' })).status).toBe(401);
    });

    test('開通：PIN 要 4–8 位數字；開通後不能再開通', async () => {
      expect((await post('setup', { store: '日日麵飯館', name: '林老闆', pin: '12' })).status).toBe(400);
      const r = await post('setup', {
        store: '日日麵飯館 信義店', name: '林老闆', pin: '5678', sample: true,
      });
      expect(r.status).toBe(201);
      expect(r.data.me).toBe('u1');
      expect(r.data.token).toBeTruthy();
      tok.owner = r.data.token;
      expect((await post('setup', { store: 'x', name: 'y', pin: '1111' })).status).toBe(409);
      const c = await api.get(`${base}/config`);
      expect(c.data.ready).toBe(true);
      expect(c.data.sample).toBe(true);
      expect(JSON.stringify(c.data)).not.toMatch(/scrypt|pin|wage/);
      c.data.staff.forEach((s) => { ids[s.name] = s.id; });
      expect(ids['陳怡君']).toBeTruthy();
    });

    test('登入：PIN 錯 → 401；範例員工用 1234 登入、被要求改 PIN', async () => {
      expect((await post('login', { sid: ids['王小美'], pin: '0000' })).status).toBe(401);
      expect((await post('login', { sid: 'nobody', pin: '1234' })).status).toBe(401);
      const r = await post('login', { sid: ids['王小美'], pin: '1234' });
      expect(r.status).toBe(200);
      expect(r.data.pinTemp).toBe(true);
      tok.mei = r.data.token;
      tok.mgr = (await post('login', { sid: ids['陳怡君'], pin: '1234' })).data.token;
      tok.lee = (await post('login', { sid: ids['李佳穎'], pin: '1234' })).data.token;
    });

    test('員工看不到別人的時薪、PIN 和營收', async () => {
      const r = await api.get(`${base}/state`, auth(tok.mei));
      expect(r.status).toBe(200);
      const { staff } = r.data.state;
      expect(staff.every((s) => s.pin === undefined && s.tv === undefined)).toBe(true);
      expect(staff.filter((s) => s.id !== ids['王小美']).every((s) => s.wage === 0)).toBe(true);
      expect(staff.find((s) => s.id === ids['王小美']).wage).toBeGreaterThan(0);
      const own = await api.get(`${base}/state`, auth(tok.owner));
      expect(own.data.state.staff.find((s) => s.id === ids['李佳穎']).wage).toBeGreaterThan(0);
    });

    test('權限：員工不能排班、日結；店長可以排班並發布，員工看得到', async () => {
      expect((await act('mei', 'autoSchedule', { w: 1 })).status).toBe(400);
      expect((await act('mei', 'dayClose', { date: '2026-12-02', rev: 40000, orders: 200 })).status).toBe(400);
      const a = await act('mgr', 'autoSchedule', { w: 1 });
      expect(a.status).toBe(200);
      expect((await act('mgr', 'publish', { w: 1 })).status).toBe(200);
      const s = await api.get(`${base}/state`, auth(tok.mei));
      const mine = s.data.state.shifts.filter((x) => x.sid === ids['王小美'] && !x.draft);
      expect(mine.length).toBeGreaterThan(0);
    });

    test('打卡、任務、請假與核准，一路寫進同一份資料', async () => {
      const c = await act('mei', 'clockIn');
      expect(c.status).toBe(200);
      expect(c.data.msg).toMatch(/上班/);
      expect((await act('mei', 'clockIn')).status).toBe(400); // 已經在上班
      expect((await act('mei', 'task', { id: 't1', done: true, c: 4, f: -19 })).status).toBe(200);
      const lv = await act('mei', 'leaveReq', { date: '2026-12-10', why: '期末考' });
      expect(lv.status).toBe(200);
      const st = (await api.get(`${base}/state`, auth(tok.mgr))).data.state;
      const leave = st.leaves.find((l) => l.sid === ids['王小美']);
      expect(leave.st).toBe('pending');
      expect((await act('mgr', 'leaveDecide', { id: leave.id, ok: true })).status).toBe(200);
      const after = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect(after.leaves.find((l) => l.id === leave.id).st).toBe('ok');
      expect(after.att.some((x) => x.sid === ids['王小美'] && x.in != null)).toBe(true);
      expect(after.done['2026-12-03'].t1.by).toBe(ids['王小美']);
    });

    test('換班：伺服器也檢查代班同事接不接得了（時間重疊、請假、勞基法），接不了回 400、資料不動', async () => {
      const L = OS.live;
      const st = (await api.get(`${base}/state`, auth(tok.mgr))).data.state;
      const now = L.clock(clock);
      const me = ids['王小美'];
      const mates = st.staff.filter((x) => x.active && x.id !== me && x.area !== 'manager' && x.area !== 'owner');
      const pairs = st.shifts.filter((x) => x.sid === me && !x.draft && x.date > now.date)
        .flatMap((sh) => mates.map((m) => ({ sh, m, why: L.canTake(st, now, me, sh, m.id, { anyTime: true }) })));
      const bad = pairs.find((x) => x.why);
      const good = pairs.find((x) => !x.why && x.sh !== (bad && bad.sh));
      expect(bad && good).toBeTruthy();
      const r = await act('mei', 'swapReq', { shift: bad.sh.id, to: bad.m.id, why: '測試' });
      expect(r.status).toBe(400);
      expect(r.data.error).toBe(`${bad.m.name}不能接：${bad.why}`);
      const ok = await act('mei', 'swapReq', { shift: good.sh.id, to: good.m.id, why: '測試' });
      expect(ok.status).toBe(200);
      const after = (await api.get(`${base}/state`, auth(tok.mgr))).data.state;
      expect(after.swaps.map((w) => [w.shift, w.to, w.st])).toEqual([[good.sh.id, good.m.id, 'pending']]);
      // 店長退回，班表不變（後面的流程照原本的班）
      expect((await act('mgr', 'swapDecide', { id: after.swaps[0].id, ok: false })).status).toBe(200);
    });

    test('改 PIN：拿到新 token，舊的失效，新 PIN 才能登入', async () => {
      expect((await act('mei', 'setPin', { pin: '12' })).status).toBe(400);
      const r = await act('mei', 'setPin', { pin: '2468' });
      expect(r.status).toBe(200);
      expect(r.data.token).toBeTruthy();
      expect(r.data.pinTemp).toBe(false);
      expect((await api.get(`${base}/state`, auth(tok.mei))).status).toBe(401);
      expect((await api.get(`${base}/state`, auth(r.data.token))).status).toBe(200);
      expect((await post('login', { sid: ids['王小美'], pin: '1234' })).status).toBe(401);
      const again = await post('login', { sid: ids['王小美'], pin: '2468' });
      expect(again.status).toBe(200);
      tok.mei = again.data.token;
    });

    test('人員：店長不能新增店長；老闆可以；停用的人立刻登出', async () => {
      expect((await act('mgr', 'staffSave', {
        name: '新店長', title: '店長', role: 'manager', area: 'manager', wage: 250, ft: true, pin: '1357',
      })).status).toBe(400);
      const add = await act('mgr', 'staffSave', {
        name: '新同事', title: '外場兼職', role: 'staff', area: 'floor', wage: 196, ft: false, cap: 20, pin: '1357',
      });
      expect(add.status).toBe(200);
      const nu = add.data.state.staff.find((s) => s.name === '新同事');
      const li = await post('login', { sid: nu.id, pin: '1357' });
      expect(li.status).toBe(200);
      expect((await act('mgr', 'staffRemove', { id: nu.id })).status).toBe(200);
      expect((await api.get(`${base}/state`, auth(li.data.token))).status).toBe(401);
      expect((await post('login', { sid: nu.id, pin: '1357' })).status).toBe(401);
    });

    test('同時好幾個人按，誰的都不會被蓋掉', async () => {
      const rs = await Promise.all([
        act('mei', 'task', { id: 't2', done: true }),
        act('lee', 'task', { id: 't3', done: true }),
        act('mgr', 'task', { id: 't4', done: true }),
        act('owner', 'task', { id: 't5', done: true }),
        act('lee', 'clockIn'),
      ]);
      rs.forEach((r) => expect(r.status).toBe(200));
      const st = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect(Object.keys(st.done['2026-12-03']).sort()).toEqual(['t1', 't2', 't3', 't4', 't5']);
      expect(st.att.filter((x) => x.date === '2026-12-03').length).toBe(2);
    });

    test('日結只給店長和老闆；老闆看得到月報', async () => {
      const r = await act('mgr', 'dayClose', {
        date: '2026-12-02', rev: 48200, orders: 231, dine: 120, take: 70, deliv: 41,
      });
      expect(r.status).toBe(200);
      const mei = (await api.get(`${base}/state`, auth(tok.mei))).data.state;
      expect(mei.sales['2026-12-02'].rev).toBe(0); // 員工只看得到「已日結」，看不到金額
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect(own.sales['2026-12-02'].rev).toBe(48200);
    });

    test('照建議叫貨：只給店長和老闆；可以只挑幾項；補到標準量後就沒有建議', async () => {
      expect((await act('mei', 'orderAll')).status).toBe(400);
      const one = await act('mgr', 'orderAll', { ids: ['beef'] });
      expect(one.status).toBe(200);
      expect(one.data.msg).toMatch(/已送出 1 張叫貨單/);
      const all = await act('mgr', 'orderAll');
      expect(all.status).toBe(200);
      const st = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      st.ing.forEach((i) => {
        const inbound = st.pos.filter((p) => p.iid === i.id && p.st === 'sent').reduce((n, p) => n + p.qty, 0);
        expect(i.stock + inbound).toBeGreaterThanOrEqual(i.par);
      });
      expect(st.msgs.some((m) => /一次送出/.test(m.text))).toBe(true);
      const again = await act('mgr', 'orderAll');
      expect(again.status).toBe(400);
      expect(again.data.error).toMatch(/沒有建議叫貨/);
    });

    test('財務：店長登記支出；員工看不到支出；固定成本只有老闆能改、也只有老闆看得到', async () => {
      expect((await act('mei', 'expAdd', { cat: 'util', amt: 4200 })).status).toBe(400);
      const r = await act('mgr', 'expAdd', { cat: 'util', amt: 4200, note: '11 月瓦斯' });
      expect(r.status).toBe(200);
      expect((await act('mgr', 'finSet', { fixed: [{ name: '房租', amt: 150000 }] })).status).toBe(400);
      expect((await act('owner', 'finSet', { fixed: [{ name: '房租', amt: 150000 }], deliv: 32 })).status).toBe(200);
      const mei = (await api.get(`${base}/state`, auth(tok.mei))).data.state;
      expect(mei.exp).toEqual([]);
      expect(mei.fin.fixed).toEqual([]);
      const mgr = (await api.get(`${base}/state`, auth(tok.mgr))).data.state;
      expect(mgr.exp.map((e) => e.amt)).toEqual([4200]);
      expect(mgr.fin.fixed).toEqual([]);
      expect(mgr.fin.deliv).toBe(0.32);
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect(own.fin.fixed).toEqual([{ name: '房租', amt: 150000 }]);
      expect(own.msgs.some((m) => /【支出】.*瓦斯/.test(m.text))).toBe(true);
    });

    test('建議：店長、老闆可以採用或略過；員工不行，也看不到紀錄', async () => {
      expect((await act('mei', 'adviceMark', { id: 'short:2026-12-07', st: 'done' })).status).toBe(400);
      expect((await act('mgr', 'adviceMark', { id: 'short:2026-12-07', st: 'done', title: '下週缺人' })).status).toBe(200);
      expect((await act('owner', 'adviceMark', { id: 'dow:2026-12', st: 'skip', title: '週一客人少' })).status).toBe(200);
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect(own.adv['short:2026-12-07']).toMatchObject({ st: 'done', title: '下週缺人' });
      expect(own.adv['dow:2026-12'].st).toBe('skip');
      expect((await api.get(`${base}/state`, auth(tok.mei))).data.state.adv).toEqual({});
      expect((await act('owner', 'adviceMark', { id: 'dow:2026-12', st: 'undo' })).status).toBe(200);
      expect((await api.get(`${base}/state`, auth(tok.mgr))).data.state.adv['dow:2026-12']).toBeUndefined();
    });

    test('客訴：誰都可以登記；員工只看得到自己的、看不到顧客資料和補償金額；只有店長、老闆能結案，補償記到支出', async () => {
      expect((await act('mei', 'cmpAdd', { ch: 'floor', cat: 'slow', text: '慢' })).status).toBe(400);
      const r = await act('mei', 'cmpAdd', { ch: 'floor', cat: 'slow', text: '等了 30 分鐘還沒上餐', custName: '王先生', custTel: '0912-111-222' });
      expect(r.status).toBe(200);
      const mgr = (await api.get(`${base}/state`, auth(tok.mgr))).data.state;
      const c = mgr.cmp[mgr.cmp.length - 1];
      expect(c).toMatchObject({ cat: 'slow', st: 'open', by: ids['王小美'], cust: { name: '王先生', tel: '0912-111-222' } });
      expect((await act('lee', 'cmpNote', { id: c.id, text: '我來看看' })).status).toBe(400);
      expect((await act('mei', 'cmpNote', { id: c.id, text: '已先送上小菜' })).status).toBe(200);
      expect((await act('mei', 'cmpClose', { id: c.id, how: 'coupon', amt: 60, cause: 'staff' })).status).toBe(400);
      expect((await act('mgr', 'cmpClose', { id: c.id, how: 'coupon', amt: 60, cause: 'staff' })).status).toBe(200);
      const mei = (await api.get(`${base}/state`, auth(tok.mei))).data.state;
      expect(mei.cmp.map((x) => x.id)).toEqual([c.id]);
      expect(mei.cmp[0]).toMatchObject({ st: 'done', cust: null, sid: '', fix: { how: 'coupon', amt: 0 } });
      expect(mei.exp).toEqual([]);
      expect((await api.get(`${base}/state`, auth(tok.lee))).data.state.cmp).toEqual([]);
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect(own.exp.find((e) => e.cmp === c.id)).toMatchObject({ cat: 'comp', amt: 60 });
      expect(own.cmp.find((x) => x.id === c.id).notes.map((n) => n.text)).toEqual(['已先送上小菜']);
    });

    test('自動同步：版本沒變只回一行；有人改了就給整份新資料', async () => {
      const full = (await api.get(`${base}/state`, auth(tok.mei))).data;
      const rev = full.state.rev;
      const same = (await api.get(`${base}/state?rev=${rev}`, auth(tok.mei))).data;
      expect(same).toEqual({ same: true, rev });
      expect(JSON.stringify(same).length).toBeLessThan(40);
      expect((await api.get(`${base}/state?rev=${rev}`)).status).toBe(401); // 沒登入還是不行
      await act('mgr', 'cmpAdd', { ch: 'floor', cat: 'clean', text: '桌面沒擦乾淨' });
      const next = (await api.get(`${base}/state?rev=${rev}`, auth(tok.mei))).data;
      expect(next.same).toBeUndefined();
      expect(next.state.rev).toBe(rev + 1);
    });

    test('還原：只有老闆；PIN 沿用', async () => {
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect((await post('restore', { state: own }, tok.mgr)).status).toBe(403);
      expect((await post('restore', { state: { v: 1 } }, tok.owner)).status).toBe(400);
      const changed = { ...own, store: { ...own.store, name: '日日麵飯館 還原測試' } };
      const r = await post('restore', { state: changed }, tok.owner);
      expect(r.status).toBe(200);
      expect(r.data.state.store.name).toBe('日日麵飯館 還原測試');
      expect((await post('login', { sid: ids['王小美'], pin: '2468' })).status).toBe(200);
      expect((await api.get(`${base}/state`, auth(tok.owner))).status).toBe(200);
    });

    test('猜 PIN：同一個人 10 分鐘最多 10 次', async () => {
      clock += 3600e3;
      const tries = [];
      for (let i = 0; i < 11; i += 1) tries.push((await post('login', { sid: ids['張家豪'], pin: `90${i}0` })).status);
      expect(tries.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(tries[10]).toBe(429);
    });

    test('清除：要老闆和正確 PIN；清除後舊 token 全部失效，可以重新開通', async () => {
      expect((await post('wipe', { pin: '5678' }, tok.mgr)).status).toBe(403);
      expect((await post('wipe', { pin: '0000' }, tok.owner)).status).toBe(403);
      expect((await post('wipe', { pin: '5678' }, tok.owner)).status).toBe(200);
      expect((await api.get(`${base}/config`)).data.ready).toBe(false);
      expect((await api.get(`${base}/state`, auth(tok.owner))).status).toBe(401);
      clock += 1000;
      const r = await post('setup', { store: '新店', name: '新老闆', pin: '8642' });
      expect(r.status).toBe(201);
      expect((await api.get(`${base}/state`, auth(tok.owner))).status).toBe(401);
      expect((await api.get(`${base}/state`, auth(r.data.token))).status).toBe(200);
    });
  });
}

flows('Memory', () => new MemoryStore());
flows('Redis REST', () => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis() }));

describe('正式主機沒有接資料庫', () => {
  test('回報 no_database（網頁會改用單機模式並提醒）', async () => {
    const env = {
      NODE_ENV: 'test', VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'shop.vercel.app', VERCEL_DEPLOYMENT_ID: 'dpl_abcdefgh12345678', REDIS_URL: 'redis://secret',
    };
    const { server, base } = await serve(createRestaurantRouter({ store: new MemoryStore(), env, OS }));
    const r = await api.get(`${base}/config`);
    expect(r.status).toBe(503);
    expect(r.data).toEqual({
      ok: false, error: 'no_database', seen: ['REDIS_URL'], project: 'shop.vercel.app', env: 'production', deployment: '12345678',
    });
    expect(JSON.stringify(r.data)).not.toMatch(/secret/);
    await close(server);
  });
});

describe('資料庫設定的名稱', () => {
  test('標準名稱、Upstash 名稱、Vercel 自訂前綴都認得；標準名稱優先', () => {
    expect(redisRestEnv({ KV_REST_API_URL: 'https://a', KV_REST_API_TOKEN: 't' })).toEqual({ url: 'https://a', token: 't' });
    expect(redisRestEnv({ UPSTASH_REDIS_REST_URL: 'https://b', UPSTASH_REDIS_REST_TOKEN: 'u' })).toEqual({ url: 'https://b', token: 'u' });
    expect(redisRestEnv({ STORAGE_REST_API_URL: 'https://c', STORAGE_REST_API_TOKEN: 'v', STORAGE_REST_API_READ_ONLY_TOKEN: 'ro' })).toEqual({ url: 'https://c', token: 'v' });
    expect(redisRestEnv({ MY_REDIS_REST_URL: 'https://d', MY_REDIS_REST_TOKEN: 'w' })).toEqual({ url: 'https://d', token: 'w' });
    expect(redisRestEnv({ STORAGE_REST_API_URL: 'https://c', STORAGE_REST_API_TOKEN: 'v', KV_REST_API_URL: 'https://a', KV_REST_API_TOKEN: 't' }).url).toBe('https://a');
  });
  test('只有 REDIS_URL（不是 REST）或少了 token → 不算接上，只回報名稱', () => {
    const env = { REDIS_URL: 'redis://x', KV_REST_API_URL: 'https://a', SECRET: 's' };
    expect(redisRestEnv(env)).toBeNull();
    expect(storeFromEnv(env).kind).toBe('memory');
    expect(databaseEnvNames(env)).toEqual(['KV_REST_API_URL', 'REDIS_URL']);
  });
});
