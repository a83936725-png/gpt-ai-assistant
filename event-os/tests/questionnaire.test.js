/* 問卷連結：客人不用登入就能填一場活動的需求單。只看得到、改得到那一場的題目；換新或停用連結，舊的立刻失效。 */
import path from 'path';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });

describe('問卷連結', () => {
  let srv; let base; let owner; let part; let token;
  const store = new MemoryStore();
  beforeAll(async () => {
    const router = createEventRouter({ store, env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'q'.repeat(40) }, EOS: loadCore() });
    const app = express();
    app.use('/event-os/api', router);
    app.use('/event-os', express.static(path.join(process.cwd(), 'event-os')));
    srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    base = `http://127.0.0.1:${srv.address().port}/event-os`;
    await api.post(`${base}/api/setup`, { company: '小日子活動企劃', name: '柏丞', pin: '2468' });
    owner = (await api.post(`${base}/api/login`, { sid: 'st-owner', pin: '2468' })).data.token;
    await api.put(`${base}/api/rec/staff/st-part`, { rec: { id: 'st-part', name: '小美', role: 'part', active: true } }, auth(owner));
    await api.post(`${base}/api/staff-pin`, { id: 'st-part', pin: '1357' }, auth(owner));
    part = (await api.post(`${base}/api/login`, { sid: 'st-part', pin: '1357' })).data.token;
    const ev = {
      id: 'ev-q', title: '王小寶抓周', type: '抓周', date: '2027-03-06', status: 'quoted', form: { contact: '王小姐', source: 'IG' },
      formDef: [
        { k: 'contact', label: '聯絡人', t: 'text' }, { k: 'source', label: '從哪裡知道我們', t: 'select', opts: ['IG', '朋友介紹'] },
        { k: 'babyBirth', label: '寶寶生日', t: 'date' }, { k: 'colors', label: '主色系', t: 'select', opts: ['粉色', '藍色'] },
        { k: 'items', label: '抓周物品', t: 'multi', opts: ['筆', '書', '算盤'] }, { k: 'parking', label: '需要停車', t: 'yesno' }, { k: 'guests', label: '人數', t: 'number' },
        { k: 'special', label: '特殊需求', t: 'textarea' },
      ],
      fin: { quote: [{ name: '場地', qty: 1, price: 6000 }], costs: [] },
    };
    expect((await api.put(`${base}/api/rec/events/ev-q`, { rec: ev }, auth(owner))).status).toBe(200);
  });
  afterAll(() => new Promise((r) => { srv.close(r); }));
  const load = (t) => api.post(`${base}/api/q/load`, { t });
  const save = (t, answers) => api.post(`${base}/api/q/save`, { t, answers });

  test('只有能改活動的人能產生連結；工讀生不行、沒登入不行', async () => {
    expect((await api.post(`${base}/api/qlink`, { id: 'ev-q' })).status).toBe(401);
    expect((await api.post(`${base}/api/qlink`, { id: 'ev-q' }, auth(part))).status).toBe(403);
    expect((await api.post(`${base}/api/qlink`, { id: 'nope' }, auth(owner))).status).toBe(404);
    const r = await api.post(`${base}/api/qlink`, { id: 'ev-q' }, auth(owner));
    expect(r.status).toBe(200);
    token = r.data.token;
    expect(token).toMatch(/^[\w-]+\.[\w-]+$/);
    expect(r.data.rec.qk).toBeTruthy();
    // 再按一次：沿用同一把鑰匙（之前傳出去的連結還能用）
    const again = await api.post(`${base}/api/qlink`, { id: 'ev-q' }, auth(owner));
    expect(again.data.rec.qk).toBe(r.data.rec.qk);
  });

  test('客人打開：只看到公司、活動名稱、日期和題目，沒有金額、沒有內部題目', async () => {
    const r = await load(token);
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ company: '小日子活動企劃', title: '王小寶抓周', date: '2027-03-06' });
    expect(r.data.fields.map((f) => f.k)).toEqual(['contact', 'babyBirth', 'colors', 'items', 'parking', 'guests', 'special']);
    expect(r.data.answers).toEqual({ contact: '王小姐' });
    expect(JSON.stringify(r.data)).not.toMatch(/6000|fin|quote|IG|qk/);
  });

  test('客人送出：照題目類型整理，不在選項裡的、沒有的題目都不收', async () => {
    const r = await save(token, {
      contact: '  王小姐 ', babyBirth: '2026-03-06', colors: '黑色', items: ['筆', '手機', '書'], parking: '是', guests: '35', special: '<b>過敏：花生</b>', source: '亂改', title: '改名', fin: { x: 1 },
    });
    expect(r.status).toBe(200);
    expect(r.data.answers).toEqual({
      contact: '王小姐', babyBirth: '2026-03-06', colors: '', items: ['筆', '書'], parking: '是', guests: 35, special: '<b>過敏：花生</b>',
    });
    const all = (await api.get(`${base}/api/data`, auth(owner))).data.data;
    const ev = all.events.find((e) => e.id === 'ev-q');
    expect(ev.title).toBe('王小寶抓周');
    expect(ev.form.source).toBe('IG');
    expect(ev.fin.quote[0].price).toBe(6000);
    expect(ev.formBy).toBe('client');
    expect(ev.formAt).toBeGreaterThan(0);
    expect(ev.updatedBy).toBe('client');
  });

  test('假的、改過的、拿登入 token 來的都打不開', async () => {
    expect((await load('')).status).toBe(404);
    expect((await load('abc.def')).status).toBe(404);
    expect((await load(`${token}x`)).status).toBe(404);
    expect((await load(owner)).status).toBe(404);
    expect((await api.post(`${base}/api/q/load`, { t: { $ne: 1 } })).status).toBe(404);
  });

  test('換新連結：舊的失效、新的能用；停用：都打不開；結案的活動不能填', async () => {
    const renew = await api.post(`${base}/api/qlink`, { id: 'ev-q', mode: 'renew' }, auth(owner));
    expect((await load(token)).status).toBe(404);
    expect((await load(renew.data.token)).status).toBe(200);
    const off = await api.post(`${base}/api/qlink`, { id: 'ev-q', mode: 'off' }, auth(owner));
    expect(off.data.token).toBe('');
    expect((await load(renew.data.token)).status).toBe(404);
    const t3 = (await api.post(`${base}/api/qlink`, { id: 'ev-q' }, auth(owner))).data.token;
    expect((await load(t3)).status).toBe(200);
    const cur = (await api.get(`${base}/api/data`, auth(owner))).data.data.events.find((e) => e.id === 'ev-q');
    await api.put(`${base}/api/rec/events/ev-q`, { rec: { ...cur, status: 'closed' } }, auth(owner));
    expect((await load(t3)).status).toBe(410);
    expect((await save(t3, { contact: 'x' })).status).toBe(410);
    expect((await api.post(`${base}/api/qlink`, { id: 'ev-q' }, auth(owner))).status).toBe(400);
  });

  test('問卷頁是公開的靜態頁', async () => {
    const r = await api.get(`${base}/q/`);
    expect(r.status).toBe(200);
    expect(r.data).toContain('活動需求問卷');
    expect(r.data).toContain('../api/q/');
  });
});
