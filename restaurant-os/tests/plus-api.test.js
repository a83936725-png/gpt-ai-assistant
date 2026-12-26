/* 伺服器（第二十二輪）：匯入檔案走一般的動作（/action），一次 2,000 列也收得下；只有店長以上能匯入；
   員工從伺服器拿到的資料裡沒有匯入紀錄、行銷活動、叫貨經驗、別人的問卷備註。問卷照問卷排班也走同一條路。不連網路。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createRestaurantRouter, loadEngine } from '../../restaurant-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';
import { claimSample, OWNER_PIN, STAFF_PIN } from './pins.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0, maxBodyLength: Infinity });
const OS = loadEngine();
const L = OS.live;
const T0 = Date.parse('2026-12-07T12:15:00+08:00'); // 週一中午
const close = (s) => new Promise((r) => { s.close(r); });

describe('匯入、問卷、行銷：伺服器', () => {
  const S = {};
  const clock = { t: T0 };
  beforeAll(async () => {
    const app = express();
    app.use('/restaurant-os/api', createRestaurantRouter({
      store: new MemoryStore(), env: { NODE_ENV: 'test', RESTAURANT_AUTH_SECRET: 'r'.repeat(40) }, now: () => clock.t, OS, fetchImpl: async () => { throw new Error('不該連網路'); },
    }));
    S.server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const base = `http://127.0.0.1:${S.server.address().port}/restaurant-os/api`;
    const auth = (t) => (t ? { headers: { Authorization: `Bearer ${t}` } } : undefined);
    S.post = (p, body, t) => api.post(`${base}/${p}`, body, auth(t));
    S.get = (p, t) => api.get(`${base}/${p}`, auth(t));
    S.tok = {};
    const su = await S.post('setup', { store: '日日麵飯館 信義店', name: '林老闆', pin: OWNER_PIN, sample: true });
    S.tok.owner = su.data.token;
    await claimSample(S.post, su, { only: ['陳怡君', '王小美', '張家豪'] });
    const ids = {};
    (await S.get('config')).data.staff.forEach((s) => { ids[s.name] = s.id; });
    S.ids = ids;
    S.tok.mgr = (await S.post('login', { sid: ids['陳怡君'], pin: STAFF_PIN })).data.token;
    S.tok.mei = (await S.post('login', { sid: ids['王小美'], pin: STAFF_PIN })).data.token;
    S.act = (who, type, arg = {}) => S.post('action', { type, arg }, S.tok[who]);
  });
  afterAll(() => close(S.server));

  test('行事曆：店長在伺服器把固定事項打勾，老闆看得到誰勾的；員工不能勾', async () => {
    const r = await S.act('mgr', 'calDone', { id: 'mo-count', date: '2026-12-31' });
    expect(r.status).toBe(200);
    expect(r.data.msg).toMatch('完成');
    const st = (await S.get('state', S.tok.owner)).data.state;
    expect(st.calDone['mo-count|2026-12-31']).toMatchObject({ by: S.ids['陳怡君'], date: '2026-12-07' });
    const no = await S.act('mei', 'calDone', { id: 'mo-count', date: '2026-12-31' });
    expect(no.status).toBe(400);
    expect(no.data.error).toMatch('角色');
    const mine = await S.act('mgr', 'calDone', { id: 'mo-ins', date: '2026-12-31' });
    expect(mine.status).toBe(400);
    expect(mine.data.error).toMatch('老闆的');
  });

  test('一次 2,000 列的每道菜銷售：伺服器收得下、照樣檢查每一列', async () => {
    const st = (await S.get('state', S.tok.mgr)).data.state;
    const names = st.menu.map((m) => m.name);
    const rows = [];
    for (let k = 0; k < L.IMP_MAX; k += 1) {
      const d = L.addDays('2026-12-06', -(k % 20));
      rows.push({ line: k + 2, date: d.replace(/-/g, '/'), item: names[Math.floor(k / 20) % names.length], qty: String(10 + (k % 7)), amt: '' });
    }
    expect(JSON.stringify({ type: 'importData', arg: { kind: 'sales', rows } }).length).toBeGreaterThan(100000);
    const r = await S.act('mgr', 'importData', { kind: 'sales', rows, file: '商品銷售報表.xlsx' });
    expect(r.status).toBe(200);
    expect(r.data.msg).toMatch(/^已匯入每道菜銷售 2000 列/);
    const after = (await S.get('state', S.tok.mgr)).data.state;
    expect(after.imports[0]).toMatchObject({ kind: 'sales', file: '商品銷售報表.xlsx', n: 2000 });
    expect(Object.keys(after.items).length).toBeGreaterThanOrEqual(20);
    const over = await S.act('mgr', 'importData', { kind: 'sales', rows: rows.concat([rows[0]]) });
    expect(over.status).toBe(400);
    expect(over.data.error).toMatch('一次最多 2000 列');
  });

  test('員工不能匯入；員工拿到的資料沒有匯入紀錄、行銷活動、叫貨經驗', async () => {
    const no = await S.act('mei', 'importData', { kind: 'counts', rows: [{ item: '牛腱', qty: '5' }] });
    expect(no.status).toBe(400);
    expect(no.data.error).toBe('你的角色不能做這件事');
    expect((await S.act('mgr', 'ingTip', { iid: 'beef', adj: 10, tip: '週末前多叫' })).status).toBe(200);
    expect((await S.act('mgr', 'campStart', { mk: 'gbp', cost: 0 })).status).toBe(200);
    const mei = (await S.get('state', S.tok.mei)).data.state;
    expect(mei.imports).toEqual([]);
    expect(mei.camps).toEqual([]);
    expect(mei.ing.find((i) => i.id === 'beef').tip).toBeUndefined();
    const mgr = (await S.get('state', S.tok.mgr)).data.state;
    expect(mgr.ing.find((i) => i.id === 'beef')).toMatchObject({ adj: 10, tip: '週末前多叫' });
    expect(mgr.camps).toHaveLength(1);
  });

  test('問卷：店長發、員工填（備註只有自己和店長看得到）、照問卷排班', async () => {
    const r = await S.act('mgr', 'surveySend', {});
    expect(r.status).toBe(200);
    expect(r.data.msg).toMatch('問卷已發出');
    const mon = Object.keys((await S.get('state', S.tok.mgr)).data.state.survey)[0];
    expect(mon).toBe('2026-12-14');
    const f = await S.act('mei', 'surveyFill', { mon, d: ['all', 'all', 'pm', 'all', 'all', 'off', 'all'], max: 20, note: '週六要回老家' });
    expect(f.status).toBe(200);
    const kai = await S.post('login', { sid: S.ids['張家豪'], pin: STAFF_PIN });
    const ks = (await S.get('state', kai.data.token)).data.state;
    expect(ks.survey[mon].ans[S.ids['王小美']]).toEqual({ d: ['all', 'all', 'pm', 'all', 'all', 'off', 'all'], max: 20 });
    const run = await S.act('mgr', 'surveyRun', { mon });
    expect(run.status).toBe(200);
    expect(run.data.msg).toMatch(/^照問卷排好 \d+ 個班（草稿）/);
    const st = (await S.get('state', S.tok.mgr)).data.state;
    const mei = st.shifts.filter((x) => x.sid === S.ids['王小美'] && x.date >= mon);
    expect(mei.some((x) => x.date === '2026-12-19')).toBe(false); // 週六填不行
    expect(mei.filter((x) => x.date === '2026-12-16').every((x) => x.s >= 14 * 60)).toBe(true); // 週三只能晚
  });
});
