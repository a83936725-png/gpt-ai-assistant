/* 餐廳營運中樞（正式營運版）的伺服器：開通、登入、各角色權限、PIN、猜 PIN 的防護、登出、還原、清除、同時寫入，兩種資料庫都跑。 */
import {
  afterAll, beforeAll, describe, expect, jest, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import {
  MemoryStore, RedisRestStore, redisRestEnv, databaseEnvNames, storeFromEnv,
} from '../../mom-api/store.js';
import { hashPassword } from '../../mom-api/auth.js';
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
    let srv; let base; let db; let clock = T0;
    const tok = {};
    const ids = {};
    const temp = {}; // 開通時拿到的臨時 PIN
    const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? auth(t) : undefined);
    const act = (who, type, arg = {}) => post('action', { type, arg }, tok[who]);
    beforeAll(async () => {
      db = makeStore(() => clock);
      ({ server: srv, base } = await serve(createRestaurantRouter({
        store: db, env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) }, now: () => clock, OS,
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

    test('開通：PIN 要 6–8 位數字（4、5 位數不收）；開通後不能再開通', async () => {
      expect((await post('setup', { store: '日日麵飯館', name: '林老闆', pin: '12' })).status).toBe(400);
      const four = await post('setup', { store: '日日麵飯館', name: '林老闆', pin: '1234' });
      expect(four.status).toBe(400);
      expect(four.data.error).toMatch(/6–8 位數字/);
      expect((await post('setup', { store: '日日麵飯館', name: '林老闆', pin: '12345' })).status).toBe(400);
      const r = await post('setup', {
        store: '日日麵飯館 信義店', name: '林老闆', pin: '567890', sample: true,
      });
      expect(r.status).toBe(201);
      expect(r.data.me).toBe('u1');
      expect(r.data.token).toBeTruthy();
      tok.owner = r.data.token;
      // 範例員工各拿到一組隨機的臨時 PIN，只在開通的回應裡出現這一次
      expect(r.data.tempPins).toHaveLength(8);
      r.data.tempPins.forEach((p) => { expect(p.pin).toMatch(/^\d{6}$/); temp[p.name] = p.pin; });
      expect(new Set(r.data.tempPins.map((p) => p.pin)).size).toBeGreaterThan(1);
      expect((await post('setup', { store: 'x', name: 'y', pin: '111111' })).status).toBe(409);
      const c = await api.get(`${base}/config`);
      expect(c.data.ready).toBe(true);
      expect(JSON.stringify(c.data)).not.toMatch(/scrypt|pin|wage/);
      // 沒登入就看得到的設定：不透露是不是範例店（範例員工還在用臨時 PIN）、誰是店長
      expect(c.data).not.toHaveProperty('sample');
      c.data.staff.forEach((s) => expect(Object.keys(s).sort()).toEqual(['id', 'name', 'title']));
      expect(c.data.staff[0].name).toBe('林老闆'); // 老闆、店長排前面
      c.data.staff.forEach((s) => { ids[s.name] = s.id; });
      expect(ids['陳怡君']).toBeTruthy();
    });

    test('登入：PIN 錯 → 401；範例 PIN 不是固定的 1234', async () => {
      expect((await post('login', { sid: ids['王小美'], pin: '000000' })).status).toBe(401);
      expect((await post('login', { sid: 'nobody', pin: '1234' })).status).toBe(401);
      if (temp['王小美'] !== '1234') expect((await post('login', { sid: ids['王小美'], pin: '1234' })).status).toBe(401);
    });

    test('臨時 PIN：伺服器只准改 PIN；改之前拿不到資料、什麼都不能做', async () => {
      const r = await post('login', { sid: ids['王小美'], pin: temp['王小美'] });
      expect(r.status).toBe(200);
      expect(r.data.pinTemp).toBe(true);
      expect(r.data.state).toBeUndefined();
      expect(r.data.who.name).toBe('王小美');
      const t = r.data.token;
      const s = await api.get(`${base}/state`, auth(t));
      expect(s.status).toBe(200);
      expect(s.data).toMatchObject({ me: ids['王小美'], pinTemp: true });
      expect(s.data.state).toBeUndefined();
      const blocked = await post('action', { type: 'clockIn' }, t);
      expect(blocked.status).toBe(403);
      expect(blocked.data.code).toBe('pin_temp');
      expect((await post('action', { type: 'task', arg: { id: 't1', done: true } }, t)).data.code).toBe('pin_temp');
      // 範例店長也一樣：用臨時 PIN 登入不能排班、不能看營收
      const m = await post('login', { sid: ids['陳怡君'], pin: temp['陳怡君'] });
      expect(m.data.state).toBeUndefined();
      const mt = await post('action', { type: 'autoSchedule', arg: { w: 1 } }, m.data.token);
      expect(mt.status).toBe(403);
      expect(mt.data.code).toBe('pin_temp');
      // 改 PIN：PIN 要 6–8 位數字；改完拿到新 token 和資料，舊的 token、臨時 PIN 都失效
      expect((await post('action', { type: 'setPin', arg: { pin: '12' } }, t)).status).toBe(400);
      expect((await post('action', { type: 'setPin', arg: { pin: '2468' } }, t)).status).toBe(400);
      const ch = await post('action', { type: 'setPin', arg: { pin: '246813' } }, t);
      expect(ch.status).toBe(200);
      expect(ch.data.token).toBeTruthy();
      expect(ch.data.pinTemp).toBe(false);
      expect(ch.data.state.staff.length).toBeGreaterThan(1);
      expect((await api.get(`${base}/state`, auth(t))).status).toBe(401);
      expect((await post('login', { sid: ids['王小美'], pin: temp['王小美'] })).status).toBe(401);
      tok.mei = ch.data.token;
      tok.mgr = (await post('action', { type: 'setPin', arg: { pin: '135792' } }, m.data.token)).data.token;
      const lee = await post('login', { sid: ids['李佳穎'], pin: temp['李佳穎'] });
      tok.lee = (await post('action', { type: 'setPin', arg: { pin: '808012' } }, lee.data.token)).data.token;
      expect(tok.mgr && tok.lee).toBeTruthy();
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
      expect((await act('mei', 'task', { id: 't1', done: true })).status).toBe(200);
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

    test('改 PIN：拿到新 token，舊的失效，新 PIN 才能登入', async () => {
      const r = await act('mei', 'setPin', { pin: '357913' });
      expect(r.status).toBe(200);
      expect(r.data.token).toBeTruthy();
      expect(r.data.pinTemp).toBe(false);
      expect((await api.get(`${base}/state`, auth(tok.mei))).status).toBe(401);
      expect((await api.get(`${base}/state`, auth(r.data.token))).status).toBe(200);
      expect((await post('login', { sid: ids['王小美'], pin: '357913' })).status).toBe(200);
      const back = await act('mei', 'setPin', { pin: '246813' });
      expect(back.status).toBe(401); // 舊 token 已失效
      const again = await post('action', { type: 'setPin', arg: { pin: '246813' } }, r.data.token);
      expect(again.status).toBe(200);
      tok.mei = again.data.token;
      expect((await post('login', { sid: ids['王小美'], pin: '246813' })).status).toBe(200);
    });

    test('PIN 雜湊只在伺服器算：送 pinHash 進來不會改到存的 PIN', async () => {
      const fake = await act('mei', 'setPin', { pinHash: 'x' });
      expect(fake.status).toBe(400);
      expect((await post('login', { sid: ids['王小美'], pin: '246813' })).status).toBe(200);
      // 店長改員工資料時夾帶 pinHash 也一樣
      const me = (await api.get(`${base}/state`, auth(tok.mgr))).data.state.staff.find((s) => s.id === ids['王小美']);
      const edit = await act('mgr', 'staffSave', {
        id: me.id, name: me.name, title: me.title, role: me.role, area: me.area, wage: me.wage, ft: me.ft, cap: me.cap, pinHash: 'scrypt5$AAAA$BBBB',
      });
      expect(edit.status).toBe(200);
      expect(edit.data.state.staff.find((s) => s.id === me.id).pinTemp).toBeFalsy();
      expect((await api.get(`${base}/state`, auth(tok.mei))).status).toBe(200); // 沒有被登出
      expect((await post('login', { sid: ids['王小美'], pin: '246813' })).status).toBe(200);
    });

    test('人員：店長不能新增店長；老闆可以；停用的人立刻登出', async () => {
      expect((await act('mgr', 'staffSave', {
        name: '新店長', title: '店長', role: 'manager', area: 'manager', wage: 250, ft: true, pin: '135792',
      })).status).toBe(400);
      const add = await act('mgr', 'staffSave', {
        name: '新同事', title: '外場兼職', role: 'staff', area: 'floor', wage: 196, ft: false, cap: 20, pin: '135792',
      });
      expect(add.status).toBe(200);
      const nu = add.data.state.staff.find((s) => s.name === '新同事');
      const li = await post('login', { sid: nu.id, pin: '135792' });
      expect(li.status).toBe(200);
      expect(li.data.pinTemp).toBe(true); // 店長給的 PIN 也是臨時的
      expect((await post('action', { type: 'clockIn' }, li.data.token)).status).toBe(403);
      expect((await act('mgr', 'staffRemove', { id: nu.id })).status).toBe(200);
      expect((await api.get(`${base}/state`, auth(li.data.token))).status).toBe(401);
      expect((await post('login', { sid: nu.id, pin: '135792' })).status).toBe(401);
      // 店長幫忙設的 PIN 也要 6–8 位數
      const short = await act('mgr', 'staffSave', {
        name: '短 PIN', title: '外場兼職', role: 'staff', area: 'floor', wage: 196, ft: false, cap: 20, pin: '2580',
      });
      expect(short.status).toBe(400);
      expect(short.data.error).toMatch(/6–8 位數字/);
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

    test('員工看不到成本：食材單價、盤點損耗金額、營收目標都是 0；別人的打卡只看得到「今天誰在班」', async () => {
      // 先放一筆有損耗金額的盤點、一個在途的叫貨單、李佳穎請假的原因
      const cur = await db.getJson('ros:state');
      cur.counts.push({
        id: 'cX', date: '2026-12-02', at: 1290, by: ids['張家豪'], vals: {}, usage: {}, lossCost: 1234,
      });
      await db.setJson('ros:state', cur);
      const ing = cur.ing[0];
      expect(ing.cost).toBeGreaterThan(0);
      expect((await act('mgr', 'order', { iid: ing.id, qty: 3 })).status).toBe(200);
      expect((await act('lee', 'leaveReq', { date: '2026-12-11', why: '家裡有事' })).status).toBe(200);
      const v = (await api.get(`${base}/state`, auth(tok.mei))).data.state;
      expect(v.ing.every((i) => i.cost === 0)).toBe(true);
      expect(v.counts.every((c) => c.lossCost === undefined)).toBe(true);
      expect(v.store.target).toBe(0);
      expect(v.pos.every((p) => p.cost === 0)).toBe(true);
      // 打卡：只有自己的；李佳穎在班只看得到名字（沒有幾點上班、有沒有遲到）
      expect(v.att.length).toBeGreaterThan(0);
      expect(v.att.every((a) => a.sid === ids['王小美'])).toBe(true);
      expect(v.duty).toEqual([ids['李佳穎']]);
      const lv = v.leaves.find((l) => l.sid === ids['李佳穎']);
      expect(lv.date).toBe('2026-12-11'); // 班表上看得到誰請假
      expect(lv.why).toBeUndefined(); // 看不到原因
      expect(v.leaves.find((l) => l.sid === ids['王小美']).why).toBe('期末考');
      expect(JSON.stringify(v)).not.toMatch(/1234|家裡有事/);
      // 店長和老闆照樣看得到
      const m = (await api.get(`${base}/state`, auth(tok.mgr))).data.state;
      expect(m.ing[0].cost).toBe(ing.cost);
      expect(m.store.target).toBeGreaterThan(0);
      expect(m.duty).toBeUndefined();
      expect(m.att.some((a) => a.sid === ids['李佳穎'])).toBe(true);
      expect(m.leaves.find((l) => l.sid === ids['李佳穎']).why).toBe('家裡有事');
    });

    test('員工盤點、驗收後，他看不到的金額在伺服器上還在（不會被 0 蓋掉）', async () => {
      const before = await db.getJson('ros:state');
      const po = before.pos.find((p) => p.st === 'sent');
      const ing = before.ing.find((i) => i.id === po.iid);
      expect((await act('mei', 'receive', { id: po.id })).status).toBe(200);
      expect((await act('mei', 'count', { vals: { [ing.id]: ing.stock } })).status).toBe(200);
      const after = await db.getJson('ros:state');
      expect(after.ing.find((i) => i.id === ing.id).cost).toBe(ing.cost);
      expect(after.ing.map((i) => i.cost)).toEqual(before.ing.map((i) => i.cost));
      expect(after.pos.find((p) => p.id === po.id)).toMatchObject({ st: 'arrived', cost: po.cost });
      expect(after.counts.find((c) => c.id === 'cX').lossCost).toBe(1234);
      expect(after.store.target).toBe(before.store.target);
      expect(after.staff.map((s) => s.wage)).toEqual(before.staff.map((s) => s.wage));
      expect(Object.values(after.sales).map((x) => x.rev)).toEqual(Object.values(before.sales).map((x) => x.rev));
      expect(typeof after.counts[after.counts.length - 1].lossCost).toBe('number'); // 員工盤點也照樣算損耗金額（只是他看不到）
    });

    test('知識中心：一直問查不到的問題，只有一個「補充 SOP」任務；每人一小時最多 20 題', async () => {
      const before = (await db.getJson('ros:state')).tasks.length;
      const rs = [];
      for (let i = 0; i < 21; i += 1) rs.push(await act('lee', 'ask', { q: `沒有答案的問題 ${i} qwe` })); // eslint-disable-line no-await-in-loop
      expect(rs.slice(0, 20).every((r) => r.status === 200)).toBe(true);
      expect(rs[20].status).toBe(400);
      expect(rs[20].data.error).toMatch(/這一小時已經問了 20 題/);
      const st = await db.getJson('ros:state');
      expect(st.tasks.length).toBe(before + 1);
      expect(st.tasks.find((t) => t.kind === 'sopq').qs).toHaveLength(20);
      const m = (await api.get(`${base}/state`, auth(tok.mgr))).data.state;
      expect(m.tasks.find((t) => t.kind === 'sopq').title).toMatch(/等 20 題/);
    });

    test('登出：這個 token 立刻失效，其他裝置不受影響；「登出所有裝置」後每個 token 都失效', async () => {
      const a = (await post('login', { sid: ids['王小美'], pin: '246813' })).data.token;
      const b = (await post('login', { sid: ids['王小美'], pin: '246813' })).data.token;
      expect((await api.get(`${base}/state`, auth(a))).status).toBe(200);
      expect((await post('logout', {}, a)).data).toEqual({ ok: true });
      expect((await api.get(`${base}/state`, auth(a))).status).toBe(401);
      expect((await post('action', { type: 'task', arg: { id: 't8', done: true } }, a)).status).toBe(401);
      expect((await api.get(`${base}/state`, auth(b))).status).toBe(200); // 另一台還登入著
      expect((await api.get(`${base}/state`, auth(tok.mei))).status).toBe(200);
      expect((await post('action', { type: 'logoutAll' }, b)).status).toBe(400); // 只能走 /logout，不會拿到新 token
      expect((await post('logout', { all: true }, b)).data).toEqual({ ok: true, all: true });
      expect((await api.get(`${base}/state`, auth(b))).status).toBe(401);
      expect((await api.get(`${base}/state`, auth(tok.mei))).status).toBe(401);
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect(own.log.some((l) => /王小美 登出所有裝置/.test(l.text))).toBe(true);
      const again = await post('login', { sid: ids['王小美'], pin: '246813' });
      expect(again.status).toBe(200);
      tok.mei = again.data.token;
      // 沒有 token、壞掉的 token 登出也不會出錯
      expect((await post('logout', {})).status).toBe(200);
      expect((await post('logout', {}, 'garbage.token')).status).toBe(200);
    });

    test('舊門市的 4 位數 PIN：還能登入，但所有裝置都要先改成 6–8 位數才能用', async () => {
      // 模擬以前還允許 4 位數時設的 PIN：直接把李佳穎存的雜湊換成 4 位數 PIN 的
      const cur = await db.getJson('ros:state');
      cur.staff.find((s) => s.id === ids['李佳穎']).pin = await hashPassword('2580');
      await db.setJson('ros:state', cur);
      const r = await post('login', { sid: ids['李佳穎'], pin: '2580' });
      expect(r.status).toBe(200);
      expect(r.data).toMatchObject({ pinTemp: true, short: true, who: { name: '李佳穎' } });
      expect(r.data.state).toBeUndefined();
      const old = await act('lee', 'task', { id: 't9', done: true }); // 這台本來就登入著，也一樣要先改
      expect(old.status).toBe(403);
      expect(old.data.code).toBe('pin_temp');
      expect(old.data.error).toMatch(/至少要 6 位數字/);
      expect((await api.get(`${base}/state`, auth(r.data.token))).data).toMatchObject({ pinTemp: true, short: true });
      expect((await post('action', { type: 'setPin', arg: { pin: '2581' } }, r.data.token)).status).toBe(400);
      const ch = await post('action', { type: 'setPin', arg: { pin: '808012' } }, r.data.token);
      expect(ch.status).toBe(200);
      expect(ch.data.pinTemp).toBe(false);
      expect(ch.data.state.staff.find((s) => s.id === ids['李佳穎']).pinShort).toBeUndefined();
      tok.lee = ch.data.token;
      expect((await act('lee', 'task', { id: 't9', done: true })).status).toBe(200);
      expect((await post('login', { sid: ids['李佳穎'], pin: '2580' })).status).toBe(401);
      expect((await post('login', { sid: ids['李佳穎'], pin: '808012' })).data.pinTemp).toBe(false);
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

    test('還原：格式不對的備份一律 400，原本的資料不動', async () => {
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      const { seq, ...noSeq } = own;
      const bad = [
        noSeq, // 少了 seq：以前會還原成功，之後每個動作都 500
        { ...own, seq: { ...seq, shift: 'x' } },
        { // 最小的 JSON：以前會把整家店換成空的
          v: 1, store: { name: '空店' }, staff: [{ id: 'u1', name: '林老闆', role: 'owner', active: true }], shifts: [], sales: {},
        },
        { ...own, att: null },
        { ...own, sales: { '2026-12-02': 'x' } },
        { ...own, staff: own.staff.map((x, i) => (i === 1 ? { ...x, role: 'boss' } : x)) },
        { ...own, staff: own.staff.concat([{ ...own.staff[1] }]) }, // 重複的 id
        { ...own, shifts: own.shifts.concat([{ id: 'sh999', sid: 'u2', date: '12/3', s: 600, e: 900 }]) },
        { ...own, seq: { ...seq, u: 1 } }, // 新增人員會撞到已有的 id
      ];
      const rs = await Promise.all(bad.map((state) => post('restore', { state }, tok.owner)));
      rs.forEach((r) => {
        expect(r.status).toBe(400);
        expect(r.data.error).toMatch(/備份檔/);
      });
      const after = await api.get(`${base}/state`, auth(tok.owner));
      expect(after.data.state.store.name).toBe(own.store.name);
      expect(after.data.state.rev).toBe(own.rev);
      expect((await act('mei', 'task', { id: 't6', done: true })).status).toBe(200); // 還是可以正常用
    });

    test('還原：只有老闆；PIN 沿用', async () => {
      const own = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      expect((await post('restore', { state: own }, tok.mgr)).status).toBe(403);
      expect((await post('restore', { state: { v: 1 } }, tok.owner)).status).toBe(400);
      const before = await db.getJson('ros:state');
      const changed = { ...own, store: { ...own.store, name: '日日麵飯館 還原測試' } };
      // 備份裡多一個現在沒有的人：拿到隨機臨時 PIN（只在這次回應裡），登入後要先改
      changed.staff = own.staff.concat([{
        ...own.staff.find((s) => s.id === ids['王小美']), id: 'u90', name: '備份新人', pinTemp: false,
      }]);
      changed.seq = { ...own.seq, u: 90 };
      const r = await post('restore', { state: changed }, tok.owner);
      expect(r.status).toBe(200);
      expect(r.data.state.store.name).toBe('日日麵飯館 還原測試');
      expect(r.data.tempPins).toEqual([expect.objectContaining({ id: 'u90', name: '備份新人', pin: expect.stringMatching(/^\d{6}$/) })]);
      expect((await post('login', { sid: 'u90', pin: '1234' })).status).toBe(r.data.tempPins[0].pin === '1234' ? 200 : 401);
      const nu = await post('login', { sid: 'u90', pin: r.data.tempPins[0].pin });
      expect(nu.status).toBe(200);
      expect(nu.data.pinTemp).toBe(true);
      expect((await post('action', { type: 'clockIn' }, nu.data.token)).data.code).toBe('pin_temp');
      expect((await post('login', { sid: ids['王小美'], pin: '246813' })).status).toBe(200);
      expect((await api.get(`${base}/state`, auth(tok.owner))).status).toBe(200);
      // 還原之前先把原本的整份資料（含 PIN 雜湊）存一份到 ros:bak:<時間>
      const baks = await db.getJson('ros:baks');
      expect(baks[0]).toMatchObject({ why: 'restore', at: clock, rev: before.rev });
      expect(baks[0].key).toMatch(new RegExp(`^ros:bak:${clock}`));
      expect(await db.getJson(baks[0].key)).toEqual(before);
      expect((await act('mei', 'task', { id: 't7', done: true })).status).toBe(200);
    });

    test('猜 PIN：錯 5 次停 1 分鐘，之後每錯一次加倍；停的時候 PIN 對也要等；登入成功就歸零', async () => {
      clock += 3600e3;
      const sid = ids['張家豪'];
      const wrong = () => post('login', { sid, pin: '9000001' });
      const msgs = [];
      for (let i = 0; i < 4; i += 1) {
        const r = await wrong(); // eslint-disable-line no-await-in-loop
        expect(r.status).toBe(401);
        msgs.push(r.data.error);
      }
      expect(msgs).toEqual(['PIN 不對', 'PIN 不對', 'PIN 不對（再錯 2 次要等 1 分鐘）', 'PIN 不對（再錯 1 次要等 1 分鐘）']);
      const fifth = await wrong();
      expect(fifth.status).toBe(401);
      expect(fifth.data.error).toBe('PIN 不對。錯太多次，請 1 分鐘後再試');
      // 停用中：PIN 對也不檢查，回 429 和還要等多久
      const locked = await post('login', { sid, pin: temp['張家豪'] });
      expect(locked.status).toBe(429);
      expect(locked.data).toMatchObject({ code: 'locked', retryAfter: 60, error: 'PIN 錯太多次，請 1 分鐘後再試' });
      expect(locked.headers['retry-after']).toBe('60');
      // 別人不受影響
      expect((await post('login', { sid: ids['陳怡君'], pin: '135792' })).status).toBe(200);
      clock += 30e3;
      expect((await post('login', { sid, pin: temp['張家豪'] })).data.error).toBe('PIN 錯太多次，請 30 秒後再試');
      clock += 31e3;
      const sixth = await wrong();
      expect(sixth.data.error).toBe('PIN 不對。錯太多次，請 2 分鐘後再試');
      clock += 61e3;
      expect((await post('login', { sid, pin: temp['張家豪'] })).status).toBe(429);
      clock += 60e3;
      const ok = await post('login', { sid, pin: temp['張家豪'] });
      expect(ok.status).toBe(200);
      // 歸零：再錯一次只是普通的 PIN 不對
      expect((await wrong()).data.error).toBe('PIN 不對');
    });

    test('猜 PIN：一直錯下去，停用時間加倍到最多 60 分鐘，並通知店長和老闆', async () => {
      clock += 3600e3;
      const sid = ids['張家豪'];
      const lockOf = async () => {
        const r = await post('login', { sid, pin: '9000002' });
        const m = /請 (\d+) 分鐘後/.exec(r.data.error || '');
        return m ? Number(m[1]) : 0;
      };
      const seen = [];
      for (let i = 0; i < 12; i += 1) {
        seen.push(await lockOf()); // eslint-disable-line no-await-in-loop
        clock += 61 * 60e3; // 每次都等到停用結束
      }
      // 上一個測試最後錯了 1 次，所以這裡第 4 次就是第 5 次錯
      expect(seen).toEqual([0, 0, 0, 1, 2, 4, 8, 16, 32, 60, 60, 60]);
      const st = (await api.get(`${base}/state`, auth(tok.owner))).data.state;
      const notes = st.msgs.filter((m) => /【安全】.*張家豪/.test(m.text));
      expect(notes.length).toBe(1); // 一小時最多一則，同一輪只通知一次
      expect(notes[0].text).toMatch(/16 分鐘/);
      // 不存在的人也照樣算錯誤次數，回應一樣
      const ghost = await post('login', { sid: 'nobody', pin: '123456' });
      expect(ghost.status).toBe(401);
      expect(ghost.data.error).toBe('PIN 不對');
    });

    test('清除：要老闆和正確 PIN；清除後舊 token 全部失效，可以重新開通', async () => {
      expect((await post('wipe', { pin: '567890' }, tok.mgr)).status).toBe(403);
      expect((await post('wipe', { pin: '000000' }, tok.owner)).status).toBe(403);
      const before = await db.getJson('ros:state');
      expect((await post('wipe', { pin: '567890' }, tok.owner)).status).toBe(200);
      // 清除之前先備份一份
      const baks = await db.getJson('ros:baks');
      expect(baks[0]).toMatchObject({ why: 'wipe', at: clock });
      expect(await db.getJson(baks[0].key)).toEqual(before);
      expect(baks[1].why).toBe('restore');
      expect((await api.get(`${base}/config`)).data.ready).toBe(false);
      expect((await api.get(`${base}/state`, auth(tok.owner))).status).toBe(401);
      clock += 1000;
      const r = await post('setup', { store: '新店', name: '新老闆', pin: '864213' });
      expect(r.status).toBe(201);
      expect((await api.get(`${base}/state`, auth(tok.owner))).status).toBe(401);
      expect((await api.get(`${base}/state`, auth(r.data.token))).status).toBe(200);
    });
  });
}

flows('Memory', () => new MemoryStore());
flows('Redis REST', (now) => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis({ now }) }));

describe('猜 PIN：不同網路分開算，一天的上限只擋新的網路', () => {
  let srv; let base; let clock = T0;
  const tok = {};
  const ids = {};
  const opt = (ip, t) => ({ headers: { 'x-real-ip': ip, ...(t ? { Authorization: `Bearer ${t}` } : {}) } });
  const login = (ip, sid, pin) => api.post(`${base}/login`, { sid, pin }, opt(ip));
  beforeAll(async () => {
    const db = new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis({ now: () => clock }) });
    ({ server: srv, base } = await serve(createRestaurantRouter({
      store: db,
      env: {
        NODE_ENV: 'test', VERCEL: '1', RESTAURANT_SETUP_KEY: 'open-sesame', RESTAURANT_AUTH_SECRET: 's'.repeat(40),
      },
      now: () => clock,
      OS,
      rules: { dayMax: 12, noteMin: 2 },
    })));
    const r = await api.post(`${base}/setup`, {
      key: 'open-sesame', store: '測試店', name: '林老闆', pin: '567890', sample: true,
    }, opt('1.1.1.1'));
    tok.owner = r.data.token;
    r.data.tempPins.forEach((p) => { ids[p.name] = p.id; });
    const mei = r.data.tempPins.find((p) => p.name === '王小美');
    const first = await login('1.1.1.1', mei.id, mei.pin); // 在店裡的網路登入過
    await api.post(`${base}/action`, { type: 'setPin', arg: { pin: '246813' } }, opt('1.1.1.1', first.data.token));
  });
  afterAll(() => close(srv));
  const wrongFrom = async (ip, times) => {
    const out = [];
    for (let i = 0; i < times; i += 1) out.push(await login(ip, ids['王小美'], '9999999')); // eslint-disable-line no-await-in-loop
    return out;
  };

  test('在別的網路一直猜，只停那個網路；本人在店裡照樣登入', async () => {
    const rs = await wrongFrom('2.2.2.2', 5);
    expect(rs.map((r) => r.status)).toEqual([401, 401, 401, 401, 401]);
    expect((await login('2.2.2.2', ids['王小美'], '246813')).status).toBe(429);
    expect((await login('1.1.1.1', ids['王小美'], '246813')).status).toBe(200);
    clock += 61e3;
    const sixth = (await wrongFrom('2.2.2.2', 1))[0];
    expect(sixth.data.error).toMatch(/2 分鐘/);
    const st = (await api.get(`${base}/state`, opt('1.1.1.1', tok.owner))).data.state;
    expect(st.msgs.some((m) => /【安全】.*王小美.*6 次.*2 分鐘/.test(m.text))).toBe(true);
  });

  test('一天錯到上限：接下來 24 小時新的網路不能登入，登入成功過的網路可以；通知店長和老闆', async () => {
    await wrongFrom('3.3.3.3', 4); // 每個網路都不到 5 次，不會被停，但一天的總數一直加
    const last = await wrongFrom('4.4.4.4', 2); // 第 12 次
    expect(last[1].status).toBe(401);
    const blocked = await login('5.5.5.5', ids['王小美'], '246813');
    expect(blocked.status).toBe(429);
    expect(blocked.data.code).toBe('locked');
    expect(blocked.data.error).toMatch(/今天 PIN 錯太多次.*24 小時內不能從新的網路登入/);
    expect(blocked.data.retryAfter).toBe(86400);
    expect((await login('1.1.1.1', ids['王小美'], '246813')).status).toBe(200);
    // 其他人不受影響
    expect((await login('5.5.5.5', 'u1', '567890')).status).toBe(200);
    const st = (await api.get(`${base}/state`, opt('1.1.1.1', tok.owner))).data.state;
    const day = st.msgs.filter((m) => /【安全】王小美 的 PIN 今天已經輸錯 12 次/.test(m.text));
    expect(day).toHaveLength(1);
    expect(st.log.some((l) => /【安全】王小美/.test(l.text))).toBe(true);
    clock += 86400e3 + 1000;
    expect((await login('5.5.5.5', ids['王小美'], '246813')).status).toBe(200);
  });
});

describe('店長重設 PIN 會解除停用；舊門市的公開範例 PIN 不能再用', () => {
  let srv; let base; let db; let owner; const clock = T0;
  const temp = {};
  const opt = (ip, t) => ({ headers: { 'x-real-ip': ip, ...(t ? { Authorization: `Bearer ${t}` } : {}) } });
  const login = (ip, sid, pin) => api.post(`${base}/login`, { sid, pin }, opt(ip));
  const reset = (p, pin) => api.post(`${base}/action`, {
    type: 'staffSave',
    arg: {
      id: p.id, name: p.name, title: p.title, role: 'staff', area: 'floor', wage: 210, ft: true, pin,
    },
  }, opt('1.1.1.1', owner));
  beforeAll(async () => {
    db = new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis({ now: () => clock }) });
    ({ server: srv, base } = await serve(createRestaurantRouter({
      store: db,
      env: {
        NODE_ENV: 'test', VERCEL: '1', RESTAURANT_SETUP_KEY: 'open-sesame', RESTAURANT_AUTH_SECRET: 'u'.repeat(40),
      },
      now: () => clock,
      OS,
    })));
    const r = await api.post(`${base}/setup`, {
      key: 'open-sesame', store: '測試店', name: '林老闆', pin: '567890', sample: true,
    }, opt('1.1.1.1'));
    owner = r.data.token;
    r.data.tempPins.forEach((p) => { temp[p.name] = p; });
  });
  afterAll(() => close(srv));

  test('有人在店裡共用的 Wi-Fi 一直猜到本人被停用：老闆幫他重設 PIN 後，同一個網路馬上能登入；之後再猜錯照樣從頭算', async () => {
    const mei = temp['王小美'];
    const wrong = await [...Array(6)].reduce(async (p) => [...(await p), (await login('9.9.9.9', mei.id, '000000')).status], Promise.resolve([]));
    expect(wrong.slice(0, 4)).toEqual([401, 401, 401, 401]);
    expect((await login('9.9.9.9', mei.id, mei.pin)).status).toBe(429);
    expect((await reset(mei, '135792')).status).toBe(200);
    const ok = await login('9.9.9.9', mei.id, '135792');
    expect(ok.status).toBe(200);
    expect(ok.data.pinTemp).toBe(true); // 店長設的 PIN 也是臨時 PIN，要先改成自己的
    const again = await [...Array(5)].reduce(async (p) => [...(await p), (await login('9.9.9.9', mei.id, '000000')).status], Promise.resolve([]));
    expect(again).toEqual([401, 401, 401, 401, 401]);
    expect((await login('9.9.9.9', mei.id, '135792')).status).toBe(429);
  });

  test('改版前開通的門市：還沒改過 PIN、還是公開範例 PIN 1234 的帳號，PIN 對也不能登入，要店長重設', async () => {
    const lee = temp['李佳穎'];
    const cur = await db.getJson('ros:state');
    const p = cur.staff.find((x) => x.id === lee.id);
    p.pin = await hashPassword('1234');
    p.pinTemp = true;
    await db.setJson('ros:state', cur);
    const r = await login('1.1.1.1', lee.id, '1234');
    expect(r.status).toBe(403);
    expect(r.data.code).toBe('pin_public');
    expect(r.data.error).toMatch(/重設 PIN/);
    expect(r.data.token).toBeUndefined();
    expect((await reset(lee, '864209')).status).toBe(200);
    expect((await login('1.1.1.1', lee.id, '864209')).status).toBe(200);
  });

  test('自己改過 PIN 的人不受影響：1234 只擋還沒改過的臨時 PIN', async () => {
    const cur = await db.getJson('ros:state');
    const p = cur.staff.find((x) => x.id === temp['張家豪'].id);
    p.pin = await hashPassword('1234');
    p.pinTemp = false;
    await db.setJson('ros:state', cur);
    const r = await login('1.1.1.1', temp['張家豪'].id, '1234');
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ pinTemp: true, short: true }); // 4 位數照樣要先改成 6–8 位數
  });
});

describe('正式主機沒有接資料庫', () => {
  test('回報 no_database（網頁停在「伺服器還沒接資料庫」畫面並提醒，不改用單機模式）', async () => {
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

describe('營業日：伺服器也照 4:00 換日', () => {
  test('週六 00:20 打烊日結（沒選日期）記在週五；週五晚上上班、週六 01:30 下班是同一筆', async () => {
    let clock = Date.parse('2026-12-04T18:00:00+08:00'); // 週五
    const { server, base } = await serve(createRestaurantRouter({
      store: new MemoryStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'b'.repeat(40) }, now: () => clock, OS,
    }));
    try {
      const tok = (await api.post(`${base}/setup`, { store: '夜貓店', name: '林老闆', pin: '567890' })).data.token;
      const act = (type, arg) => api.post(`${base}/action`, { type, arg }, auth(tok));
      expect((await act('clockIn')).status).toBe(200);
      clock = Date.parse('2026-12-05T00:20:00+08:00');
      const dc = await act('dayClose', { rev: 30000, orders: 150 });
      expect(dc.status).toBe(200);
      expect(dc.data.msg).toBe('已完成 12/4 日結');
      expect(Object.keys(dc.data.state.sales)).toEqual(['2026-12-04']);
      clock = Date.parse('2026-12-05T01:30:00+08:00');
      const out = await act('clockOut');
      expect(out.data.msg).toBe('下班打卡完成，今天 7.0 小時');
      expect(out.data.state.att).toEqual([expect.objectContaining({ date: '2026-12-04', in: 1080, out: 1530 })]);
    } finally { await close(server); }
  });
});

describe('資料太大：先自動精簡，還是太大就不存', () => {
  test('超過 stateSoft 自動精簡舊紀錄後照存；超過 stateMax 回 413、資料不動，並寫 console.warn', async () => {
    const db = new MemoryStore();
    const { server, base } = await serve(createRestaurantRouter({
      store: db, env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'z'.repeat(40) }, now: () => T0, OS, rules: { stateSoft: 200 * 1024, stateMax: 300 * 1024 },
    }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const tok = (await api.post(`${base}/setup`, { store: '測試店', name: '林老闆', pin: '567890' })).data.token;
      const note = (title) => api.post(`${base}/action`, { type: 'note', arg: { title, body: '內容' } }, auth(tok));
      // 通知塞到 200 則、每則 1 KB 多（約 270 KB）：可以精簡掉
      let cur = await db.getJson('ros:state');
      for (let i = 0; i < 300; i += 1) cur.msgs.push({ id: 5000 + i, date: '2026-12-01', t: 600, to: 'all', text: '舊通知'.repeat(150) });
      await db.setJson('ros:state', cur);
      const ok = await note('第一則公告');
      expect(ok.status).toBe(200);
      cur = await db.getJson('ros:state');
      expect(cur.msgs.length).toBeLessThanOrEqual(100);
      expect(cur.notes[0].title).toBe('第一則公告');
      expect(cur.log.some((l) => /自動精簡/.test(l.text))).toBe(true);
      expect(warn.mock.calls.some((c) => /自動精簡/.test(c.join(' ')))).toBe(true);
      // 精簡不掉的（SOP 文件）塞到 350 KB：不存
      cur.docs.push({ id: 'SOP-99', cat: 'SOP', title: '很長的文件', ver: 'v1.0', pages: 1, kw: [], steps: Array.from({ length: 3000 }, () => '步驟'.repeat(40)) });
      await db.setJson('ros:state', cur);
      const big = await note('第二則公告');
      expect(big.status).toBe(413);
      expect(big.data.code).toBe('state_too_big');
      expect(big.data.error).toMatch(/資料太大了.*上限 300 KB.*沒有存/);
      expect(warn.mock.calls.some((c) => /超過上限 300 KB，這次沒有存/.test(c.join(' ')))).toBe(true);
      const after = await db.getJson('ros:state');
      expect(after.notes.map((n) => n.title)).toEqual(['第一則公告']);
      expect(after.rev).toBe(cur.rev);
    } finally {
      warn.mockRestore();
      await close(server);
    }
  });
});

describe('還原／清除前的自動備份', () => {
  test('只留最近 10 份，舊的刪掉；備份失敗就不還原', async () => {
    const db = new MemoryStore();
    let clock = T0;
    const { server, base } = await serve(createRestaurantRouter({
      store: db, env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'b'.repeat(40) }, now: () => clock, OS,
    }));
    try {
      const s = await api.post(`${base}/setup`, { store: '備份測試店', name: '林老闆', pin: '567890' });
      const t = auth(s.data.token);
      const keys = [];
      for (let i = 0; i < 12; i += 1) {
        clock += 60e3;
        const own = (await api.get(`${base}/state`, t)).data.state;
        const r = await api.post(`${base}/restore`, { state: { ...own, store: { ...own.store, name: `第 ${i + 1} 次` } } }, t);
        expect(r.status).toBe(200);
        keys.push((await db.getJson('ros:baks'))[0].key);
      }
      const baks = await db.getJson('ros:baks');
      expect(baks).toHaveLength(10);
      expect(baks.map((b) => b.key)).toEqual(keys.slice(2).reverse());
      expect(await db.getJson(keys[0])).toBeNull();
      expect(await db.getJson(keys[1])).toBeNull();
      expect((await db.getJson(keys[11])).store.name).toBe('第 11 次');
      // 存不了備份：不還原、不清除
      const setJson = db.setJson.bind(db);
      db.setJson = async (key, ...rest) => { if (key.startsWith('ros:bak:')) throw new Error('disk full'); return setJson(key, ...rest); };
      const own = (await api.get(`${base}/state`, t)).data.state;
      expect((await api.post(`${base}/restore`, { state: { ...own, store: { ...own.store, name: '不該出現' } } }, t)).status).toBe(500);
      expect((await api.post(`${base}/wipe`, { pin: '567890' }, t)).status).toBe(500);
      expect((await api.get(`${base}/state`, t)).data.state.store.name).toBe('第 12 次');
    } finally { await close(server); }
  });
});

describe('正式主機開通要開通碼（RESTAURANT_SETUP_KEY）', () => {
  const prod = {
    NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'shop.vercel.app', VERCEL_DEPLOYMENT_ID: 'dpl_abcdefgh12345678', RESTAURANT_AUTH_SECRET: 'p'.repeat(40),
  };
  const redis = () => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis() });
  // 斷言失敗也要關掉伺服器，不然 jest 不會結束
  const withServer = async (env, fn) => {
    const { server, base } = await serve(createRestaurantRouter({ store: redis(), env, OS }));
    try { await fn(base); } finally { await close(server); }
  };

  test('沒設定開通碼：不能開通，提醒寫出要加哪個 Vercel 環境變數', () => withServer(prod, async (base) => {
    const c = await api.get(`${base}/config`);
    expect(c.status).toBe(200);
    expect(c.data).toMatchObject({
      ready: false, needKey: true, noKey: true, project: 'shop.vercel.app', env: 'production', deployment: '12345678',
    });
    const r = await api.post(`${base}/setup`, { store: '搶先開通', name: '路人', pin: '111111' });
    expect(r.status).toBe(403);
    expect(r.data.code).toBe('no_setup_key');
    expect(r.data.error).toMatch(/RESTAURANT_SETUP_KEY/);
    expect(r.data.error).toMatch(/shop\.vercel\.app/);
    expect((await api.get(`${base}/config`)).data.ready).toBe(false);
  }));

  test('有開通碼：要輸入對的才能開通；清除後重新開通也要', () => withServer({ ...prod, RESTAURANT_SETUP_KEY: 'open-sesame-2026' }, async (base) => {
    const c = await api.get(`${base}/config`);
    expect(c.data).toMatchObject({ ready: false, needKey: true });
    expect(c.data.noKey).toBeFalsy();
    expect(JSON.stringify(c.data)).not.toMatch(/open-sesame/);
    expect((await api.post(`${base}/setup`, { store: '店', name: '路人', pin: '111111' })).status).toBe(403);
    expect((await api.post(`${base}/setup`, {
      store: '店', name: '路人', pin: '111111', key: 'wrong',
    })).status).toBe(403);
    const ok = await api.post(`${base}/setup`, {
      store: '日日麵飯館', name: '林老闆', pin: '567890', key: 'open-sesame-2026',
    });
    expect(ok.status).toBe(201);
    expect((await api.post(`${base}/wipe`, { pin: '567890' }, auth(ok.data.token))).status).toBe(200);
    expect((await api.post(`${base}/setup`, { store: '搶先', name: '路人', pin: '111111' })).status).toBe(403);
    expect((await api.post(`${base}/setup`, {
      store: '日日麵飯館', name: '林老闆', pin: '567890', key: 'open-sesame-2026',
    })).status).toBe(201);
  }));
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
