/* 加盟連鎖（正式版）的伺服器：單店升級、總部和門市分開登入、角色權限、對帳單／巡店／SOP 同步寫進對的門市、清除。兩種資料庫都跑。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore, RedisRestStore } from '../../mom-api/store.js';
import { fakeRedis } from '../../mom-app/tests/fake-redis.js';
import { claimSample, OWNER_PIN, STAFF_PIN } from './pins.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const OS = loadEngine();
const C = OS.live.chain;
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
const allOk = (bad = {}) => Object.fromEntries(C.AUDIT_ITEMS.map((x) => [x.id, bad[x.id] ? 'bad' : 'ok']));

function flows(label, makeStore) {
  describe(`加盟連鎖 API（${label}）`, () => {
    let srv; let base; let clock = T0;
    const tok = {};
    const ids = {};
    const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? auth(t) : undefined);
    const get = (t, q = '') => api.get(`${base}/state${q}`, auth(tok[t]));
    const act = (who, type, arg = {}) => post('action', { type, arg }, tok[who]);
    beforeAll(async () => {
      ({ server: srv, base } = await serve(createRestaurantRouter({
        store: makeStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) }, now: () => clock, OS,
      })));
      const r = await post('setup', {
        store: '日日麵飯館 信義店', name: '林老闆', pin: OWNER_PIN, sample: true,
      });
      tok.owner = r.data.token;
      await claimSample(post, r, { only: ['陳怡君', '王小美'] });
      (await api.get(`${base}/config`)).data.staff.forEach((s) => { ids[s.name] = s.id; });
      tok.mei = (await post('login', { sid: ids['王小美'], pin: STAFF_PIN })).data.token;
      tok.mgr = (await post('login', { sid: ids['陳怡君'], pin: STAFF_PIN })).data.token;
    });
    afterAll(() => close(srv));

    test('升級：只有老闆、要 PIN 和品牌名稱；升級後這家店的資料一筆都沒少', async () => {
      const before = (await get('owner')).data.state;
      expect((await post('upgrade', { brand: '日日麵飯館', pin: STAFF_PIN }, tok.mgr)).status).toBe(403);
      expect((await post('upgrade', { brand: '日日麵飯館', pin: '0000' }, tok.owner)).status).toBe(403);
      expect((await post('upgrade', { brand: '', pin: OWNER_PIN }, tok.owner)).status).toBe(400);
      const r = await post('upgrade', { brand: '日日麵飯館', short: '信義店', pin: OWNER_PIN }, tok.owner);
      expect(r.status).toBe(200);
      expect(r.data.me).toBe('hq');
      expect(r.data.hq.role).toBe('admin');
      expect(r.data.hq.me.name).toBe('林老闆');
      expect(r.data.chain).toMatchObject({ brand: '日日麵飯館', at: 'hq' });
      tok.hq = r.data.token;
      expect((await post('upgrade', { brand: 'x', pin: OWNER_PIN }, tok.owner)).status).toBe(409);
      // 原本的 token 還能用（＝第一家店）；資料都在，SOP 變成總部版本
      const after = await get('owner');
      expect(after.status).toBe(200);
      expect(after.data.chain).toMatchObject({ at: 's1', stores: [{ id: 's1', short: '信義店', type: 'direct' }] });
      const st = after.data.state;
      expect(st.staff.length).toBe(before.staff.length);
      expect(st.ing.length).toBe(before.ing.length);
      expect(st.docs.length).toBe(before.docs.length);
      expect(st.docs.every((d) => d.hq)).toBe(true);
      expect((await get('mei')).status).toBe(200);
    });

    test('登入名單：選總部或門市；不含 PIN；總部人員用同一組 PIN 登入', async () => {
      const c = (await api.get(`${base}/config`)).data;
      expect(c.ready).toBe(true);
      expect(c.chain.brand).toBe('日日麵飯館');
      expect(c.chain.hq).toEqual([{
        id: 'h1', name: '林老闆', title: '負責人', role: 'admin',
      }]);
      expect(c.chain.stores.map((s) => s.id)).toEqual(['s1']);
      expect(c.chain.stores[0].staff.length).toBeGreaterThan(3);
      expect(JSON.stringify(c)).not.toMatch(/scrypt|pin"|wage/);
      expect((await post('login', { at: 'hq', sid: 'h1', pin: '0000' })).status).toBe(401);
      const r = await post('login', { at: 'hq', sid: 'h1', pin: OWNER_PIN });
      expect(r.status).toBe(200);
      expect(r.data.hq.pages).toContain('hqTeam');
      expect(JSON.stringify(r.data)).not.toMatch(/scrypt/);
      // 門市員工不能登入總部；總部人員不能登入門市
      expect((await post('login', { at: 'hq', sid: ids['王小美'], pin: STAFF_PIN })).status).toBe(401);
      expect((await post('login', { at: 's1', sid: 'h1', pin: OWNER_PIN })).status).toBe(401);
      expect((await post('login', { at: 's1', sid: ids['王小美'], pin: STAFF_PIN })).status).toBe(200);
    });

    test('總部同步：版本沒變只回一行；總部不能做門市的操作，門市不能做總部的操作', async () => {
      const s = await get('hq');
      expect(s.data.hq.rev).toBeTruthy();
      const same = await get('hq', `?rev=${encodeURIComponent(s.data.hq.rev)}`);
      expect(same.data).toEqual({ same: true, rev: s.data.hq.rev });
      expect((await act('hq', 'clockIn')).status).toBe(400);
      expect((await act('owner', 'hqNote', { title: 'x' })).status).toBe(403);
      // 門市有變動 → 總部的版本跟著變
      expect((await act('mei', 'clockIn')).status).toBe(200);
      const next = await get('hq', `?rev=${encodeURIComponent(s.data.hq.rev)}`);
      expect(next.data.same).toBeUndefined();
      expect(next.data.hq.rev).not.toBe(s.data.hq.rev);
    });

    test('開加盟店：要給加盟主臨時 PIN；加盟主第一次登入要改；食材照第一家直營店', async () => {
      expect((await act('hq', 'hqOpenStore', { short: '板橋店', type: 'fr', owner: '黃志明' })).status).toBe(400);
      const r = await act('hq', 'hqOpenStore', {
        short: '板橋店', type: 'fr', owner: '黃志明', pin: '258000',
      });
      expect(r.status).toBe(200);
      expect(r.data.hq.meta.stores.map((s) => s.short)).toEqual(['信義店', '板橋店']);
      const c = (await api.get(`${base}/config`)).data;
      const s2 = c.chain.stores.find((s) => s.id === 's2');
      expect(s2.staff).toEqual([expect.objectContaining({ name: '黃志明', role: 'owner' })]);
      const lg = await post('login', { at: 's2', sid: s2.staff[0].id, pin: '258000' });
      expect(lg.status).toBe(200);
      expect(lg.data.pinTemp).toBe(true);
      expect(lg.data.chain).toMatchObject({ at: 's2', stores: [{ id: 's2', type: 'fr' }] });
      tok.fr = lg.data.token;
      const p = await act('fr', 'setPin', { pin: '135700' });
      expect(p.status).toBe(200);
      tok.fr = p.data.token;
      expect((await post('login', { at: 's2', sid: s2.staff[0].id, pin: '258000' })).status).toBe(401);
      const own = (await get('owner')).data.state;
      const fr = (await get('fr')).data.state;
      expect(fr.ing.map((i) => i.id)).toEqual(own.ing.map((i) => i.id));
      expect(fr.docs.filter((d) => d.hq).map((d) => d.id)).toEqual(own.docs.map((d) => d.id));
      expect(fr.fin.roy).toEqual({ pct: 0.05, mkt: 0.02 });
      // 門市的人只拿得到自己這家店
      expect(fr.store.name).toBe('日日麵飯館 板橋店');
      expect((await get('owner')).data.state.store.name).toBe('日日麵飯館 信義店');
      // 加盟主新增員工
      const add = await act('fr', 'staffSave', {
        name: '許雅雯', role: 'staff', title: '外場', wage: 190, pin: '432100',
      });
      expect(add.status).toBe(200);
      const sid = add.data.state.staff.find((x) => x.name === '許雅雯').id;
      const li = await post('login', { at: 's2', sid, pin: '432100' });
      expect(li.data.pinTemp).toBe(true);
      tok.frStaff = (await post('action', { type: 'setPin', arg: { pin: '432155' } }, li.data.token)).data.token;
      expect(tok.frStaff).toBeTruthy();
    });

    test('總部人員：督導只看負責的門市、看不到對帳；中央廚房只有採購和 SOP', async () => {
      expect((await act('hq', 'hqTeam', { name: '吳督導', role: 'sup', stores: ['s2'] })).status).toBe(400); // 沒給 PIN
      expect((await act('hq', 'hqTeam', {
        name: '吳督導', role: 'sup', stores: ['s2'], pin: '111100',
      })).status).toBe(200);
      expect((await act('hq', 'hqTeam', { name: '陳師傅', role: 'ck', pin: '222200' })).status).toBe(200);
      const team = (await api.get(`${base}/config`)).data.chain.hq;
      const sup = team.find((m) => m.role === 'sup');
      const ck = team.find((m) => m.role === 'ck');
      const s = await post('login', { at: 'hq', sid: sup.id, pin: '111100' });
      expect(s.data.pinTemp).toBe(true);
      tok.sup = s.data.token;
      expect(s.data.hq.pages).toEqual(['hq', 'hqStores', 'hqAudit', 'hqLib']);
      expect(s.data.hq.bills).toBeUndefined();
      expect(s.data.hq.meta.stores.map((x) => x.id)).toEqual(['s2']);
      expect(s.data.chain.stores.map((x) => x.id)).toEqual(['s2']);
      expect(s.data.hq.dash.tot.roy).toBeNull();
      // 還在用總部給的臨時 PIN：除了改 PIN 什麼都不能做
      const no = await act('sup', 'hqAudit', { store: 's2', res: allOk() });
      expect(no.status).toBe(403);
      expect(no.data.code).toBe('pin_temp');
      // 督導改自己的 PIN：拿到新 token
      const p = await act('sup', 'hqMyPin', { pin: '999900' });
      expect(p.status).toBe(200);
      expect(p.data.token).toBeTruthy();
      expect(p.data.pinTemp).toBe(false);
      expect((await get('sup')).status).toBe(401);
      tok.sup = p.data.token;
      expect((await act('sup', 'hqBill', { mon: '2026-11' })).status).toBe(400);
      expect((await act('sup', 'hqAudit', { store: 's1', res: allOk() })).status).toBe(400); // 不是他負責的
      const k = await post('login', { at: 'hq', sid: ck.id, pin: '222200' });
      expect(k.data.hq.pages).toEqual(['hqSupply', 'hqLib']);
      expect(k.data.hq.dash).toBeUndefined();
      expect(k.data.hq.supply).toBeTruthy();
      tok.ck = (await post('action', { type: 'hqMyPin', arg: { pin: '222255' } }, k.data.token)).data.token;
      expect(tok.ck).toBeTruthy();
    });

    test('巡店：督導評分 → 門市店長回報改善 → 督導確認結案', async () => {
      const r = await act('sup', 'hqAudit', { store: 's2', res: allOk({ b1: 1 }), notes: { b1: '冰箱溫度 9 度' } });
      expect(r.status).toBe(200);
      expect(r.data.msg).toMatch(/板橋店 巡店完成：\d+ 分/);
      // 加盟主看得到巡店結果，員工看不到
      const fr = (await get('fr')).data.state;
      expect(fr.hq.audits.length).toBe(1);
      expect((await get('frStaff')).data.state.hq.audits).toEqual([]);
      const aid = fr.hq.audits[0].id;
      expect((await act('frStaff', 'auditFix', { aid, item: 'b1', note: '已修' })).status).toBe(400);
      expect((await act('fr', 'auditFix', { aid, item: 'b1', note: '請廠商換壓縮機，量到 4 度' })).status).toBe(200);
      const ok = await act('sup', 'hqAuditOk', {
        store: 's2', aid, item: 'b1', ok: true,
      });
      expect(ok.status).toBe(200);
      expect((await get('fr')).data.state.hq.audits[0].fixes[0].st).toBe('ok');
    });

    test('SOP 同步：總部更新一次，兩家店都收到；員工按已讀，總部看得到人數', async () => {
      const lib = (await get('hq')).data.hq.lib.docs[0];
      const r = await act('hq', 'hqDoc', {
        id: lib.id, title: lib.title, cat: lib.cat, steps: `${lib.steps.join('\n')}\n新增：開店前量冰箱溫度`, chg: '開店前要量冰箱溫度',
      });
      expect(r.status).toBe(200);
      const d1 = (await get('mei')).data.state.docs.find((d) => d.id === lib.id);
      const d2 = (await get('frStaff')).data.state.docs.find((d) => d.id === lib.id);
      expect(d1.upd.chg).toBe('開店前要量冰箱溫度');
      expect(d2.ver).toBe(d1.ver);
      expect((await act('frStaff', 'docAck', { id: lib.id })).status).toBe(200);
      const acks = (await get('hq')).data.hq.lib.docs.find((d) => d.id === lib.id).acks;
      expect(acks.find((a) => a.id === 's2')).toMatchObject({ n: 1, of: 2 });
      // 門市不能改總部的 SOP
      expect((await act('fr', 'docSave', { id: lib.id, title: 'x', steps: 'y' })).status).toBe(400);
    });

    test('對帳單：月初開立 → 加盟主確認 → 總部分次登記收款；直營店不開', async () => {
      expect((await act('fr', 'dayClose', { date: '2026-12-03', rev: 42000, orders: 210 })).status).toBe(200);
      clock = Date.parse('2027-01-02T10:00:00+08:00');
      expect((await act('hq', 'hqBill', { mon: '2027-01' })).status).toBe(400); // 這個月還沒結束
      const r = await act('hq', 'hqBill', { mon: '2026-12' });
      expect(r.status).toBe(200);
      expect(r.data.msg).toBe('已開立 1 家的 12 月對帳單');
      const row = r.data.hq.bills.rows.find((x) => x.id === 's2');
      expect(row.bill.roy).toBe(2100);
      expect(row.bill.mktAmt).toBe(840);
      expect(r.data.hq.bills.rows.some((x) => x.id === 's1')).toBe(false);
      // 只有加盟主看得到對帳單
      const fr = (await get('fr')).data.state;
      expect(fr.hq.bills.length).toBe(1);
      expect((await get('frStaff')).data.state.hq.bills).toEqual([]);
      const b = fr.hq.bills[0];
      expect((await act('frStaff', 'billOk', { id: b.id })).status).toBe(400);
      expect((await act('fr', 'billOk', { id: b.id })).status).toBe(200);
      const half = Math.round(b.total / 2);
      const p1 = await act('hq', 'hqBillPaid', {
        store: 's2', id: b.id, amt: half, how: 'transfer',
      });
      expect(p1.status).toBe(200);
      expect(p1.data.msg).toMatch(/板橋店還差/);
      const p2 = await act('hq', 'hqBillPaid', {
        store: 's2', id: b.id, amt: b.total - half, how: 'cash',
      });
      expect(p2.data.msg).toBe('板橋店已收齊');
      expect((await get('fr')).data.state.hq.bills[0].st).toBe('paid');
    });

    test('總部管理重設加盟主 PIN、停用督導：舊的登入立刻失效', async () => {
      const r = await act('hq', 'hqOwnerPin', { store: 's2', pin: '864200' });
      expect(r.status).toBe(200);
      expect((await get('fr')).status).toBe(401);
      const team = (await get('hq')).data.hq.meta.team;
      const sup = team.find((m) => m.role === 'sup');
      expect((await act('hq', 'hqTeamOff', { id: sup.id })).status).toBe(200);
      expect((await get('sup')).status).toBe(401);
      expect((await act('hq', 'hqTeamOff', { id: 'h1' })).status).toBe(400); // 不能停用自己
    });

    test('還原和清除：加盟連鎖不能用單店備份；只有總部管理、要 PIN，清除後全部重來', async () => {
      const own = (await get('owner')).data.state;
      expect((await post('restore', { state: own }, tok.owner)).status).toBe(409);
      expect((await post('wipe', { pin: OWNER_PIN }, tok.owner)).status).toBe(403);
      expect((await post('wipe', { pin: '222255' }, tok.ck)).status).toBe(403);
      expect((await post('wipe', { pin: '0000' }, tok.hq)).status).toBe(403);
      expect((await post('wipe', { pin: OWNER_PIN }, tok.hq)).status).toBe(200);
      const c = (await api.get(`${base}/config`)).data;
      expect(c.ready).toBe(false);
      expect(c.chain).toBeUndefined();
      expect((await get('hq')).status).toBe(401);
      expect((await get('mei')).status).toBe(401);
      expect((await get('frStaff')).status).toBe(401);
      expect((await post('setup', { store: '新店', name: '新老闆', pin: '111100' })).status).toBe(201);
    });
  });
}

flows('Memory', () => new MemoryStore());
flows('Redis REST', () => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis() }));
