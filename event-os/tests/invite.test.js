/* 邀請連結：負責人（或行政會計）產生連結，新同事自己註冊、設定 PIN，註冊完就登入。
 * 角色在產生連結時決定；邀請負責人只有負責人能做，註冊時可以一起填公司名稱、統一編號、電話、地址。
 * 連結 7 天內有效、只能用一次、可以取消；登入用的 token 和邀請用的 token 不能互換。 */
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

describe('統一編號的檢查碼', () => {
  test('8 位數字、檢查碼對才算', () => {
    expect(EOS.taxIdOk('22099131')).toBe(true);
    expect(EOS.taxIdOk('10458575')).toBe(true); // 第 7 位是 7 的特別規則
    expect(EOS.taxIdOk('12345678')).toBe(false);
    expect(EOS.taxIdOk('2209913')).toBe(false);
    expect(EOS.taxIdOk('2209913a')).toBe(false);
    expect(EOS.taxIdOk('')).toBe(false);
  });
});

function flows(label, makeStore) {
  describe(`邀請連結（${label}）`, () => {
    let srv; let base;
    let clock = Date.parse('2026-12-18T10:00:00+08:00');
    const tok = {};
    beforeAll(async () => {
      const app = express();
      app.use('/event-os/api', createEventRouter({
        store: makeStore(), env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'i'.repeat(40) }, EOS, now: () => clock,
      }));
      srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
      base = `http://127.0.0.1:${srv.address().port}/event-os/api`;
      tok.owner = (await api.post(`${base}/setup`, { company: '活動企劃公司', name: '柏丞', pin: '2468' })).data.token;
      // 一位行政會計、一位執行場控
      const add = async (id, name, role, pin) => {
        await api.put(`${base}/rec/staff/${id}`, {
          rec: {
            name, role, phone: '0911', active: true, skills: [], avail: [], priv: {},
          },
        }, auth(tok.owner));
        await api.post(`${base}/staff-pin`, { id, pin }, auth(tok.owner));
        return (await api.post(`${base}/login`, { sid: id, pin })).data.token;
      };
      tok.admin = await add('st-adm', '小芳', 'admin', '1111');
      tok.exec = await add('st-exe', '阿豪', 'exec', '2222');
    });
    afterAll(() => close(srv));
    const get = (p, t) => api.get(`${base}/${p}`, t ? auth(t) : undefined);
    const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? auth(t) : undefined);
    const me = {
      name: '王老闆', phone: '0912-345-678', email: 'boss@example.com', line: 'boss01', nick: 'Boss', pin: '8642',
    };

    test('沒登入、執行場控不能產生；行政會計不能邀請負責人；角色要選對', async () => {
      expect((await post('invite', { role: 'pm' })).status).toBe(401);
      expect((await post('invite', { role: 'pm' }, tok.exec)).status).toBe(403);
      expect((await get('invites', tok.exec)).status).toBe(403);
      expect((await post('invite', { role: 'owner' }, tok.admin)).status).toBe(403);
      expect((await post('invite', { role: 'boss' }, tok.owner)).status).toBe(400);
      expect((await post('invite', {}, tok.owner)).status).toBe(400);
    });

    test('連結壞掉、被改過、拿登入的 token 來用都打不開', async () => {
      expect((await post('join/load', {})).status).toBe(404);
      expect((await post('join/load', { t: 'abc.def' })).status).toBe(404);
      expect((await post('join/load', { t: tok.owner })).status).toBe(404);
      const t = (await post('invite', { role: 'pm' }, tok.owner)).data.token;
      const [body, sig] = t.split('.');
      expect((await post('join/load', { t: `${body}x.${sig}` })).status).toBe(404);
      // 邀請的 token 也不能拿來當登入用
      expect((await get('data', t)).status).toBe(401);
    });

    test('負責人邀請老闆：打開看到公司名稱、角色、目前的公司資料', async () => {
      const r = await post('invite', { role: 'owner', name: '王老闆' }, tok.owner);
      expect(r.status).toBe(200);
      expect(r.data.invite).toMatchObject({ role: 'owner', name: '王老闆', by: 'st-owner' });
      expect(r.data.invite.k).toBeUndefined(); // 鑰匙不會傳出去
      expect(r.data.invite.exp - clock).toBe(7 * DAY);
      tok.bossInvite = r.data.token;
      tok.bossId = r.data.invite.id;
      const l = await post('join/load', { t: tok.bossInvite });
      expect(l.status).toBe(200);
      expect(l.data).toMatchObject({
        company: '活動企劃公司', role: 'owner', roleName: '負責人', name: '王老闆', co: { company: '活動企劃公司', taxId: '' },
      });
      // 還沒註冊的邀請清單：負責人看得到；行政會計看不到負責人的邀請
      expect((await get('invites', tok.owner)).data.invites.map((v) => v.id)).toContain(tok.bossId);
      expect((await get('invites', tok.admin)).data.invites.map((v) => v.id)).not.toContain(tok.bossId);
      expect(JSON.stringify((await get('invites', tok.owner)).data)).not.toMatch(/"k":/);
      // 行政會計不能取消或再拿負責人的邀請連結
      expect((await post('invite', { mode: 'off', id: tok.bossId }, tok.admin)).status).toBe(403);
      expect((await post('invite', { mode: 'link', id: tok.bossId }, tok.admin)).status).toBe(403);
    });

    test('註冊要填的資料：名字、手機、PIN、公司名稱、統編格式', async () => {
      const t = tok.bossInvite;
      expect((await post('join', { ...me, t, name: '' })).status).toBe(400);
      expect((await post('join', { ...me, t, phone: '12' })).status).toBe(400);
      expect((await post('join', { ...me, t, email: 'nope' })).status).toBe(400);
      expect((await post('join', { ...me, t, pin: '12' })).status).toBe(400);
      expect((await post('join', { ...me, t, co: { company: '' } })).status).toBe(400);
      expect((await post('join', { ...me, t, co: { company: 'A', taxId: '1234' } })).status).toBe(400);
      // 和現有同事同名
      expect((await post('join', { ...me, t, name: '柏丞', co: { company: 'A' } })).status).toBe(409);
      // 都沒成功：邀請還能用
      expect((await post('join/load', { t })).status).toBe(200);
    });

    test('老闆註冊：建立帳號、直接登入、是負責人；公司資料和統編一起更新', async () => {
      const r = await post('join', {
        ...me, t: tok.bossInvite, co: {
          company: '好日子活動企劃有限公司', taxId: '22099131', phone: '02-2345-6789', address: '台北市信義區松仁路 1 號',
        },
      });
      expect(r.status).toBe(201);
      tok.boss = r.data.token;
      const d = await get('data', tok.boss);
      expect(d.status).toBe(200);
      expect(d.data.me).toMatchObject({ id: r.data.me, role: 'owner', name: '王老闆' });
      const s = d.data.data.staff.find((x) => x.id === r.data.me);
      expect(s).toMatchObject({
        name: '王老闆', nick: 'Boss', role: 'owner', title: '負責人', dept: '經營管理', phone: '0912-345-678', email: 'boss@example.com', line: 'boss01', active: true, hireDate: '2026-12-18', invitedBy: 'st-owner',
      });
      expect(d.data.data.settings).toMatchObject({
        company: '好日子活動企劃有限公司', taxId: '22099131', phone: '02-2345-6789', address: '台北市信義區松仁路 1 號',
      });
      expect(d.data.data.settings.perms).toBeDefined(); // 原本的設定都還在
      const c = (await get('config')).data;
      expect(c.company).toBe('好日子活動企劃有限公司');
      expect(c.staff.map((x) => x.name)).toEqual(expect.arrayContaining(['柏丞', '王老闆']));
      // 之後用名字＋PIN 登入
      const l = await post('login', { sid: r.data.me, pin: '8642' });
      expect(l.status).toBe(200);
      expect((await post('login', { sid: r.data.me, pin: '0000' })).status).toBe(401);
      // 新的負責人有全部權限：可以再邀請別人、看得到設定
      expect((await post('invite', { role: 'owner' }, tok.boss)).status).toBe(200);
      expect((await get('backup', tok.boss)).status).toBe(200);
    });

    test('同一個連結只能用一次；用過的不在清單上', async () => {
      const again = await post('join', { ...me, name: '別人', t: tok.bossInvite });
      expect(again.status).toBe(410);
      expect(again.data.error).toMatch(/用過/);
      expect((await post('join/load', { t: tok.bossInvite })).status).toBe(410);
      expect((await get('invites', tok.owner)).data.invites.map((v) => v.id)).not.toContain(tok.bossId);
      expect((await post('invite', { mode: 'link', id: tok.bossId }, tok.owner)).status).toBe(410);
    });

    test('一般同事的邀請：角色照邀請的，不能順便改公司資料', async () => {
      const r = await post('invite', { role: 'pm' }, tok.admin);
      expect(r.status).toBe(200);
      const l = await post('join/load', { t: r.data.token });
      expect(l.data).toMatchObject({ role: 'pm', roleName: '企劃PM', co: null });
      const j = await post('join', {
        t: r.data.token, name: '小安', phone: '0922333444', pin: '5555', role: 'owner', co: { company: '亂改的公司', taxId: '12345678' },
      });
      expect(j.status).toBe(201);
      const d = await get('data', j.data.token);
      expect(d.data.me.role).toBe('pm');
      expect(d.data.data.settings.company).toBe('好日子活動企劃有限公司');
      expect((await get('config')).data.company).toBe('好日子活動企劃有限公司');
      expect(d.data.data.staff.find((x) => x.id === j.data.me).title).toBe('');
    });

    test('再拿一次連結：同一個邀請、到期日不變；取消之後就打不開', async () => {
      const r = await post('invite', { role: 'design', name: '小美' }, tok.owner);
      const { id } = r.data.invite;
      const again = await post('invite', { mode: 'link', id }, tok.owner);
      expect(again.status).toBe(200);
      expect(again.data.invite.exp).toBe(r.data.invite.exp);
      expect((await post('join/load', { t: again.data.token })).data.name).toBe('小美');
      expect((await post('invite', { mode: 'off', id }, tok.exec)).status).toBe(403);
      expect((await post('invite', { mode: 'off', id }, tok.owner)).status).toBe(200);
      expect((await post('join/load', { t: r.data.token })).status).toBe(404);
      expect((await post('join/load', { t: again.data.token })).status).toBe(404);
      expect((await post('invite', { mode: 'off', id }, tok.owner)).status).toBe(404);
    });

    test('超過 7 天就不能用', async () => {
      const r = await post('invite', { role: 'part' }, tok.owner);
      expect((await post('join/load', { t: r.data.token })).status).toBe(200);
      clock += 7 * DAY + 1000;
      const l = await post('join/load', { t: r.data.token });
      expect(l.status).toBe(410);
      expect(l.data.error).toMatch(/過期/);
      expect((await post('join', {
        t: r.data.token, name: '晚到的', phone: '0933444555', pin: '1234',
      })).status).toBe(410);
      expect((await get('invites', tok.owner)).data.invites.find((v) => v.id === r.data.invite.id)).toBeUndefined();
    });
  });
}

flows('Memory', () => new MemoryStore());
flows('Redis REST', () => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis() }));
