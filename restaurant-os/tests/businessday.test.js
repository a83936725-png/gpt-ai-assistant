/* 營業日：凌晨 4:00 才換日。過了午夜的打卡、日結、任務都算前一天；班可以跨過午夜（最晚到 04:00）。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';
import { OWNER_PIN, claimSample } from './pins.js';

const OS = loadEngine();
const L = OS.live;
// 2026-12-04 是週五
const at = (date, hhmm) => Date.parse(`${date}T${hhmm}:00+08:00`);
const THU = '2026-12-03';
const FRI = '2026-12-04';
const SAT = '2026-12-05';
const T0 = at(THU, '10:00');
const fresh = () => L.create({ store: '測試店', ownerName: '林老闆', ownerPin: 'x', sample: true, samplePins: [] }, T0);
const crew = (st) => st.staff.filter((s) => s.active && s.role === 'staff').map((s) => s.id);
const mgrOf = (st) => st.staff.find((s) => s.active && s.role === 'manager').id;

describe('營業日的時鐘', () => {
  test('週六 00:20 還是週五（第 1460 分鐘）；04:00 才換成週六', () => {
    expect(L.clock(at(FRI, '18:00'))).toMatchObject({ date: FRI, min: 1080, dow: 4 });
    expect(L.clock(at(SAT, '00:20'))).toMatchObject({ date: FRI, min: 1460, dow: 4 });
    expect(L.clock(at(SAT, '03:59'))).toMatchObject({ date: FRI, min: 1679 });
    expect(L.clock(at(SAT, '04:00'))).toMatchObject({ date: SAT, min: 240, dow: 5 });
  });
  test('過了午夜的時間照樣寫 00:20，需要分清楚時寫「隔天」；畫面上選的 02:00 算這個營業日的尾巴', () => {
    expect(OS.hm(1460)).toBe('00:20');
    expect(OS.hmd(1560)).toBe('隔天 02:00');
    expect(OS.hmd(600)).toBe('10:00');
    expect(L.dayMin(120)).toBe(1560);
    expect(L.dayMin(600)).toBe(600);
  });
});

describe('跨過午夜的打卡、班、日結', () => {
  test('週五 18:00 上班、週六 01:30 下班：同一筆週五的打卡，7.5 小時（扣休息照規則）', () => {
    const st = fresh();
    const [a] = crew(st);
    L.act(st, 'clockIn', {}, a, at(FRI, '18:00'));
    const msg = L.act(st, 'clockOut', {}, a, at(SAT, '01:30'));
    expect(msg).toContain('下班打卡完成');
    const x = st.att.find((y) => y.sid === a && y.date === FRI);
    expect(x).toMatchObject({ in: 1080, out: 1530 });
    expect(OS.workH({ s: x.in, e: x.out })).toBeGreaterThan(6.5);
  });

  test('週六 00:30 才上班：算週五的營業日；04:00 以後沒打下班卡才算忘記', () => {
    const st = fresh();
    const [a] = crew(st);
    L.act(st, 'clockIn', {}, a, at(SAT, '00:30'));
    expect(st.att.find((y) => y.sid === a && y.out == null)).toMatchObject({ date: FRI, in: 1470 });
    const mgr = mgrOf(st);
    expect(L.derive(st, mgr, at(SAT, '03:30')).forgot).toHaveLength(0);
    expect(L.derive(st, mgr, at(SAT, '04:30')).forgot.map((y) => y.sid)).toEqual([a]);
    // 04:00 以後才按下班：跨到新的營業日了，請店長補登（最晚補到隔天 04:00）
    expect(() => L.act(st, 'clockOut', {}, a, at(SAT, '04:30'))).toThrow(/請店長補登/);
    const id = st.att.find((y) => y.sid === a && y.out == null).id;
    expect(() => L.act(st, 'fixAtt', { id, out: 1440 + 300 }, mgr, at(SAT, '10:00'))).toThrow(/最晚到隔天凌晨 4:00/);
    L.act(st, 'fixAtt', { id, out: 1440 + 240 }, mgr, at(SAT, '10:00'));
    expect(st.msgs[0].text).toContain('補登為 隔天 04:00');
  });

  test('週六 00:20 日結：記在週五', () => {
    const st = fresh();
    L.act(st, 'dayClose', { rev: 48200, orders: 260 }, mgrOf(st), at(SAT, '00:20'));
    expect(st.sales[FRI]).toMatchObject({ rev: 48200, at: 1460 });
    expect(st.sales[SAT]).toBeUndefined();
  });

  test('排 22:00–02:00 的班（存成 1320–1560）；最晚到隔天 04:00；上班要在午夜前', () => {
    const st = fresh();
    const mgr = mgrOf(st);
    const [a] = crew(st);
    L.act(st, 'addShift', { sid: a, date: FRI, s: 1320, e: 1560 }, mgr, T0);
    const sh = st.shifts.find((x) => x.sid === a && x.date === FRI && x.s === 1320);
    expect(sh.e).toBe(1560);
    expect(OS.workH(sh)).toBeCloseTo(4, 0);
    expect(() => L.act(st, 'addShift', { sid: a, date: SAT, s: 1320, e: 1440 + 300 }, mgr, T0)).toThrow(/最晚到隔天凌晨 4:00/);
    expect(() => L.act(st, 'addShift', { sid: a, date: SAT, s: 1500, e: 1600 }, mgr, T0)).toThrow(/上班時間不對/);
  });

  test('週六 01:00 按「完成任務」：記在週五；換日前的任務時間（02:00）算這個營業日的尾巴', () => {
    const st = fresh();
    const mgr = mgrOf(st);
    L.act(st, 'taskSave', { title: '打烊後鎖門', due: 120, area: 'manager' }, mgr, at(FRI, '15:00'));
    const t = st.tasks.find((x) => x.title === '打烊後鎖門');
    expect(t.due).toBe(1560);
    expect(st.msgs[0].text).toContain('隔天 02:00 前');
    const D = L.derive(st, mgr, at(SAT, '01:00'));
    expect(D.tasks.find((x) => x.id === t.id).overdue).toBe(false);
    L.act(st, 'task', { id: t.id, done: true }, mgr, at(SAT, '01:00'));
    expect(st.done[FRI][t.id]).toBeTruthy();
    expect(L.derive(st, mgr, at(SAT, '03:00')).tasks.find((x) => x.id === t.id).done).toBeTruthy();
  });

  test('客訴「大約幾點」選 01:00：算那個營業日的 25:00，不能晚於現在', () => {
    const st = fresh();
    const mgr = mgrOf(st);
    expect(() => L.act(st, 'cmpAdd', { ch: 'floor', cat: 'slow', date: FRI, t: 90, lvl: 'mid', text: '等太久了很久' }, mgr, at(SAT, '01:00'))).toThrow(/不能晚於現在/);
    L.act(st, 'cmpAdd', { ch: 'floor', cat: 'slow', date: FRI, t: 30, lvl: 'mid', text: '等太久了很久' }, mgr, at(SAT, '01:00'));
    expect(st.cmp[st.cmp.length - 1]).toMatchObject({ date: FRI, t: 1470 });
  });

  test('叫貨到貨時間在凌晨 4:00 以前都寫幾點到（隔天 01:00）', () => {
    expect(L.dueText({ date: FRI, eta: 1500 }, L.clock(at(FRI, '22:00')))).toBe('預計 隔天 01:00 到');
    expect(L.dueText({ date: FRI, eta: 1440 + 600 }, L.clock(at(FRI, '22:00')))).toBe('預計明天到');
  });
});

describe('伺服器也照營業日', () => {
  let srv; let base; let clock = T0; let mgr; let staff;
  const http = axios.create({ validateStatus: () => true });
  const post = (p, body, t) => http.post(`${base}/${p}`, body, t ? { headers: { Authorization: `Bearer ${t}` } } : undefined);
  beforeAll(async () => {
    const app = express();
    app.use('/api', createRestaurantRouter({ store: new MemoryStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) }, now: () => clock, OS }));
    srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    base = `http://127.0.0.1:${srv.address().port}/api`;
    const r = await post('setup', { store: '測試店', name: '林老闆', pin: OWNER_PIN, sample: true });
    const m = r.data.state.staff.find((s) => s.role === 'manager');
    const p = r.data.state.staff.find((s) => s.role === 'staff');
    const tok = await claimSample(post, r, { only: [m.name, p.name] });
    mgr = tok[m.name];
    staff = { tok: tok[p.name], id: p.id };
  }, 60000);
  afterAll(() => new Promise((r) => { srv.close(r); }));

  test('週五晚上上班、週六 01:30 下班、00:20 日結：都在週五', async () => {
    clock = at(FRI, '18:00');
    expect((await post('action', { type: 'clockIn', arg: {} }, staff.tok)).status).toBe(200);
    clock = at(SAT, '00:20');
    expect((await post('action', { type: 'dayClose', arg: { rev: 51000, orders: 270 } }, mgr)).status).toBe(200);
    clock = at(SAT, '01:30');
    const out = await post('action', { type: 'clockOut', arg: {} }, staff.tok);
    expect(out.status).toBe(200);
    const { state: st } = (await http.get(`${base}/state`, { headers: { Authorization: `Bearer ${mgr}` } })).data;
    const x = st.att.find((y) => y.sid === staff.id && y.date === FRI);
    expect(x).toMatchObject({ in: 1080, out: 1530 });
    expect(st.sales[FRI].rev).toBe(51000);
  });
});
