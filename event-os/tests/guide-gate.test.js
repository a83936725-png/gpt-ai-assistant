/* 營運總彙整（guide/ 的網頁，有成本和價格）要登入才看得到：通行證怎麼換、怎麼失效、和一般登入不能互換。 */
import path from 'path';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const auth = (tok, extra = {}) => ({ headers: { Authorization: `Bearer ${tok}`, ...extra } });
const cookieOf = (res) => [].concat(res.headers['set-cookie'] || []).find((c) => c.startsWith('eos_guide='));

describe('營運總彙整要登入才看得到', () => {
  let srv; let base; let owner; let part;
  beforeAll(async () => {
    const router = createEventRouter({ store: new MemoryStore(), env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'g'.repeat(40) }, EOS: loadCore() });
    const app = express();
    app.use('/event-os/api', router);
    app.use('/event-os/guide', router.guide);
    app.use('/event-os', express.static(path.join(process.cwd(), 'event-os')));
    srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    base = `http://127.0.0.1:${srv.address().port}/event-os`;
    await api.post(`${base}/api/setup`, { company: '活動企劃公司', name: '柏丞', pin: '2468' });
    owner = (await api.post(`${base}/api/login`, { sid: 'st-owner', pin: '2468' })).data.token;
    const st = await api.put(`${base}/api/rec/staff/st-part`, {
      rec: {
        id: 'st-part', name: '小美', role: 'part', active: true,
      },
    }, auth(owner));
    expect(st.status).toBeLessThan(300);
    await api.post(`${base}/api/staff-pin`, { id: 'st-part', pin: '1357' }, auth(owner));
    part = (await api.post(`${base}/api/login`, { sid: 'st-part', pin: '1357' })).data.token;
  });
  afterAll(() => new Promise((r) => { srv.close(r); }));

  const page = (p, cookie) => api.get(`${base}/guide/${p}`, cookie ? { headers: { Cookie: cookie.split(';')[0] } } : undefined);

  test.each(['', 'index.html', 'flow.html', 'resources.html', 'timeline.html', 'team.html', 'blueprint.html'])('沒登入：guide/%s 只看到「請先登入」', async (p) => {
    const r = await page(p);
    expect(r.status).toBe(401);
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(r.data).toContain('要先登入活動系統');
    expect(r.data).not.toMatch(/毛利|合作價/);
  });

  test('圖片和樣式不用登入（系統裡的公司藍圖也會用到）', async () => {
    expect((await page('wa.css')).status).toBe(200);
    expect((await page('img/s-dash.webp')).status).toBe(200);
  });

  test('用登入換通行證：HttpOnly、只用在 /event-os/guide、12 小時', async () => {
    expect((await api.post(`${base}/api/guide-pass`)).status).toBe(401);
    const r = await api.post(`${base}/api/guide-pass`, {}, auth(owner, { 'X-Forwarded-Proto': 'https' }));
    expect(r.status).toBe(200);
    const c = cookieOf(r);
    expect(c).toMatch(/; Path=\/event-os\/guide; Max-Age=43200; HttpOnly; SameSite=Lax; Secure$/);
    const g = await page('', c);
    expect(g.status).toBe(200);
    expect(g.headers['cache-control']).toBe('private, no-store');
    expect(g.data).toContain('營運總彙整');
    expect(g.data).toContain('毛利');
    expect((await page('blueprint.html', c)).status).toBe(200);
  });

  test('同事登入也看得到（只要登入）', async () => {
    const c = cookieOf(await api.post(`${base}/api/guide-pass`, {}, auth(part)));
    expect((await page('', c)).status).toBe(200);
  });

  test('通行證和登入不能互換：通行證叫不動 API，登入的 token 開不了總彙整', async () => {
    const c = cookieOf(await api.post(`${base}/api/guide-pass`, {}, auth(owner)));
    const pass = c.split(';')[0].split('=')[1];
    expect((await api.get(`${base}/api/data`, auth(pass))).status).toBe(401);
    expect((await page('', `eos_guide=${owner}`)).status).toBe(401);
    expect((await page('', 'eos_guide=亂打的')).status).toBe(401);
  });

  test('改 PIN 之後，舊的通行證就失效', async () => {
    const c = cookieOf(await api.post(`${base}/api/guide-pass`, {}, auth(part)));
    expect((await page('', c)).status).toBe(200);
    await api.post(`${base}/api/pin`, { old: '1357', pin: '8642' }, auth(part));
    expect((await page('', c)).status).toBe(401);
  });

  test('登出：清掉通行證（不用登入也能清）', async () => {
    const r = await api.post(`${base}/api/guide-pass/clear`);
    expect(r.status).toBe(200);
    expect(cookieOf(r)).toMatch(/^eos_guide=; Path=\/event-os\/guide; Max-Age=0; HttpOnly; SameSite=Lax$/);
  });
});
