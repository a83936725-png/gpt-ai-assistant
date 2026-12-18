/* 客人的設備與服務需求：勾選＋注記；客戶的預算放在 fin（看不到金額的角色拿不到）；
 * 示範資料：登入名單會標出示範的同事。 */
import path from 'path';
import fs from 'fs';
import vm from 'vm';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';

const EOS = loadCore();
const ctx = vm.createContext({
  console, URL, TextEncoder, TextDecoder, Buffer,
});
ctx.globalThis = ctx;
['core.js', 'seed.js', 'share.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(process.cwd(), 'event-os/js', f), 'utf8'), ctx, { filename: f }));
const VIEW = ctx.EOS;
const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });

describe('設備與服務需求', () => {
  test('勾的和有寫注記的都算，照清單順序；「其他」直接寫內容', () => {
    const r = { needs: ['麥克風', '投影機'], needNote: { 麥克風: ' 2 支無線 ', 其他: '要白板', 音響喇叭: '' } };
    expect(EOS.needsOf(r)).toEqual([{ k: '投影機', n: '' }, { k: '麥克風', n: '2 支無線' }, { k: '其他', n: '要白板' }]);
    expect(EOS.needsText(r)).toBe('投影機、麥克風（2 支無線）、要白板');
    expect(EOS.needsText({})).toBe('');
    expect(EOS.needsOf({ needs: 'x', needNote: [] })).toEqual([]);
    // 清單外的（例如匯入的）排在最後
    expect(EOS.needsOf({ needs: ['乾冰', '桌椅'] }).map((x) => x.k)).toEqual(['桌椅', '乾冰']);
  });
  test('客戶帶到活動：只帶有勾、有寫的', () => {
    expect(EOS.needsCopy({ needs: ['麥克風'], needNote: { 麥克風: '2 支', 桌椅: '', 布幕: '120 吋' } }))
      .toEqual({ needs: ['布幕', '麥克風'], needNote: { 麥克風: '2 支', 布幕: '120 吋' } });
  });
  test('LINE 交接文字有「設備與服務」', () => {
    const ev = {
      id: 'e1', title: '晨光牙醫 年終', date: '2026-12-20', type: '企業活動', needs: ['投影機', '麥克風'], needNote: { 麥克風: '2 支' },
    };
    const t = VIEW.handoverText(ev, { clients: [], staff: [], vendors: [], supplies: [] });
    expect(t).toContain('設備與服務：投影機、麥克風（2 支）');
    expect(VIEW.handoverText({ ...ev, needs: [], needNote: {} }, { clients: [], staff: [], vendors: [], supplies: [] })).not.toContain('設備與服務');
  });
});

describe('客戶的需求和預算（伺服器）', () => {
  let srv; let base; const tok = {};
  beforeAll(async () => {
    const app = express();
    app.use('/event-os/api', createEventRouter({ store: new MemoryStore(), env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'n'.repeat(40) }, EOS }));
    srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    base = `http://127.0.0.1:${srv.address().port}/event-os/api`;
    tok.owner = (await api.post(`${base}/setup`, { company: '活動企劃公司', name: '柏丞', pin: '2468', demo: true })).data.token;
    await api.post(`${base}/staff-pin`, { id: 'st-admin', pin: '1111' }, auth(tok.owner));
    tok.admin = (await api.post(`${base}/login`, { sid: 'st-admin', pin: '1111' })).data.token;
  });
  afterAll(() => new Promise((r) => { srv.close(r); }));

  test('存得進去：想辦的活動、設備注記、預算', async () => {
    const rec = {
      name: '晨光牙醫', source: '朋友介紹', srcNote: '王醫師介紹', wantType: '企業活動', wantDate: '2027-02-14', wantAdults: 40, wantKids: 0, wantVenue: '本館',
      needs: ['投影機', '麥克風'], needNote: { 麥克風: '2 支無線' }, fin: { budget: 60000 },
    };
    expect((await api.put(`${base}/rec/clients/c-x1`, { rec }, auth(tok.owner))).status).toBe(200);
    const c = (await api.get(`${base}/data`, auth(tok.owner))).data.data.clients.find((x) => x.id === 'c-x1');
    expect(c).toMatchObject({
      srcNote: '王醫師介紹', wantType: '企業活動', needs: ['投影機', '麥克風'], needNote: { 麥克風: '2 支無線' }, fin: { budget: 60000 },
    });
  });
  test('行政會計（設定成看不到金額時）拿不到預算，設備注記看得到', async () => {
    // 先讓行政會計看不到金額
    const st = (await api.get(`${base}/data`, auth(tok.owner))).data.data.settings;
    const perms = JSON.parse(JSON.stringify(st.perms));
    perms.admin.money = false;
    expect((await api.put(`${base}/rec/settings/main`, { rec: { ...st, perms } }, auth(tok.owner))).status).toBe(200);
    const c = (await api.get(`${base}/data`, auth(tok.admin))).data.data.clients.find((x) => x.id === 'c-x1');
    expect(c.fin).toBeUndefined();
    expect(c.needNote).toEqual({ 麥克風: '2 支無線' });
  });
  test('示範資料：登入名單標出示範的同事，負責人不是', async () => {
    const { staff } = (await api.get(`${base}/config`)).data;
    expect(staff.find((s) => s.id === 'st-pm').demo).toBe(true);
    expect(staff.find((s) => s.id === 'st-owner').demo).toBeUndefined();
  });
});
