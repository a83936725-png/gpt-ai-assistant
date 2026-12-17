/* 活動企劃營運系統（正式版）的伺服器：開通、登入、各角色看到的資料、權限、同時修改、庫存、照片、備份，兩種資料庫都跑。 */
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { MemoryStore, RedisRestStore } from '../../mom-api/store.js';
import { fakeRedis } from '../../mom-app/tests/fake-redis.js';

const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const EOS = loadCore();
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });
const close = (s) => new Promise((r) => { s.close(r); });
// 最小的 JPEG 開頭（伺服器只看檔頭判斷格式）
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

function flows(label, makeStore, opts = {}) {
  describe(`活動企劃 API（${label}）`, () => {
    let srv; let base;
    const tok = {};
    const blobs = [];
    beforeAll(async () => {
      const app = express();
      app.use('/event-os/api', createEventRouter({
        store: makeStore(), env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'e'.repeat(40), ...(opts.env || {}) }, EOS, now: () => Date.parse('2026-12-16T10:00:00+08:00'),
        putBlob: opts.blob ? async (name, buf, o) => { blobs.push({ name, size: buf.length, o }); return { url: `https://blob.example/${name}` }; } : undefined,
      }));
      srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
      base = `http://127.0.0.1:${srv.address().port}/event-os/api`;
    });
    afterAll(() => close(srv));
    const get = (p, t) => api.get(`${base}/${p}`, t ? auth(t) : undefined);
    const post = (p, body, t) => api.post(`${base}/${p}`, body, t ? auth(t) : undefined);
    const put = (p, body, t) => api.put(`${base}/${p}`, body, auth(t));

    test('還沒開通：config 說 ready false；沒登入讀不到資料', async () => {
      expect((await get('config')).data).toMatchObject({ ok: true, ready: false });
      expect((await get('data')).status).toBe(401);
    });

    test('開通（含示範資料）：PIN 要 4–8 位數字；只能開通一次', async () => {
      expect((await post('setup', { company: 'A', name: '王', pin: '12' })).status).toBe(400);
      expect((await post('setup', { company: 'A', name: '', pin: '1234' })).status).toBe(400);
      const r = await post('setup', {
        company: '小日子活動企劃', name: '王小美', pin: '2468', demo: true,
      });
      expect(r.status).toBe(201);
      tok.owner = r.data.token;
      expect((await post('setup', { company: 'B', name: 'X', pin: '1111' })).status).toBe(409);
      const c = await get('config');
      expect(c.data.company).toBe('小日子活動企劃');
      expect(c.data.staff.find((s) => s.id === 'st-owner').name).toBe('王小美');
    });

    test('負責人讀得到全部，包括金額和個資', async () => {
      const r = await get('data', tok.owner);
      expect(r.status).toBe(200);
      expect(r.data.me).toMatchObject({ id: 'st-owner', role: 'owner' });
      expect(r.data.data.events.length).toBe(16);
      expect(r.data.data.events[0].fin).toBeDefined();
      expect(r.data.data.staff.find((s) => s.id === 'st-pm').priv.pay).toBe(42000);
      expect(r.data.data.supplies.length).toBeGreaterThan(40);
      expect(r.data.data.settings.fin.fixed.length).toBe(7);
    });

    test('負責人新增員工、設 PIN；名字＋PIN 才能登入；錯的 PIN 不行', async () => {
      const s = await put('rec/staff/st-x1', {
        rec: {
          name: '阿豪', role: 'exec', title: '活動執行', phone: '0911', active: true,
        },
      }, tok.owner);
      expect(s.status).toBe(200);
      expect((await post('login', { sid: 'st-x1', pin: '1357' })).status).toBe(401); // 還沒設 PIN
      expect((await post('staff-pin', { id: 'st-x1', pin: '1357' }, tok.owner)).status).toBe(200);
      expect((await post('login', { sid: 'st-x1', pin: '0000' })).status).toBe(401);
      const r = await post('login', { sid: 'st-x1', pin: '1357' });
      expect(r.status).toBe(200);
      tok.exec = r.data.token;
      expect((await post('staff-pin', { id: 'st-admin', pin: '2222' }, tok.owner)).status).toBe(200);
      tok.admin = (await post('login', { sid: 'st-admin', pin: '2222' })).data.token;
    });

    test('執行場控：拿不到金額、進貨紀錄、別人的個資、客戶以外照權限', async () => {
      const r = await get('data', tok.exec);
      const d = r.data.data;
      expect(d.events.length).toBe(16);
      expect(d.events.some((e) => e.fin)).toBe(false);
      expect(d.supplies.some((s) => s.fin)).toBe(false);
      expect(d.vendors.some((v) => v.fin)).toBe(false);
      expect(d.purchases).toEqual([]);
      expect(d.settings.fin).toBeUndefined();
      expect(d.staff.filter((s) => s.id !== 'st-x1').some((s) => s.priv)).toBe(false);
      expect(r.data.perms.exec.m.reports).toBe(0);
    });

    test('執行場控改流程表：存得進去，報價成本不會被洗掉', async () => {
      const d = (await get('data', tok.exec)).data.data;
      const ev = d.events.find((e) => e.id === 'e12');
      ev.rundown[0].note = '記得帶延長線';
      ev.fin = { quote: [] }; // 就算亂送也不會蓋掉
      const r = await put('rec/events/e12', { rec: ev }, tok.exec);
      expect(r.status).toBe(200);
      expect(r.data.rec.fin).toBeUndefined();
      const full = (await get('data', tok.owner)).data.data.events.find((e) => e.id === 'e12');
      expect(full.rundown[0].note).toBe('記得帶延長線');
      expect(full.fin.quote.length).toBe(7);
    });

    test('同時修改：拿舊版本存會 409，並附上最新版本', async () => {
      const d = (await get('data', tok.owner)).data.data;
      const ev = d.events.find((e) => e.id === 'e13');
      const a = await put('rec/events/e13', { rec: { ...ev, title: 'A 改的' } }, tok.owner);
      expect(a.status).toBe(200);
      const b = await put('rec/events/e13', { rec: { ...ev, title: 'B 改的' } }, tok.owner);
      expect(b.status).toBe(409);
      expect(b.data.current.title).toBe('A 改的');
    });

    test('權限：執行場控不能改客戶、不能刪有金額的活動（看不到就不能刪）、不能改設定、不能自己升成負責人', async () => {
      expect((await put('rec/clients/c1', { rec: { name: 'x' } }, tok.exec)).status).toBe(403);
      expect((await api.delete(`${base}/rec/events/e1`, auth(tok.exec))).status).toBe(403);
      expect((await api.delete(`${base}/rec/supplies/s-pen`, auth(tok.exec))).status).toBe(403);
      expect((await put('rec/settings/main', { rec: { company: 'x' } }, tok.exec)).status).toBe(403);
      const me = (await get('data', tok.exec)).data.data.staff.find((s) => s.id === 'st-x1');
      const r = await put('rec/staff/st-x1', { rec: { ...me, role: 'owner', priv: { idNo: 'B123', birthday: '1997-01-01' } } }, tok.exec);
      expect(r.status).toBe(200);
      expect(r.data.rec.role).toBe('exec');
      expect(r.data.rec.priv.idNo).toBe('B123'); // 自己的個資自己填
      expect((await put('rec/staff/st-pm', { rec: { name: 'x' } }, tok.exec)).status).toBe(403);
    });

    test('行政會計：看得到同事個資、能管員工，但不能動負責人的 PIN', async () => {
      const d = (await get('data', tok.admin)).data.data;
      expect(d.staff.find((s) => s.id === 'st-x1').priv.idNo).toBe('B123');
      expect((await post('staff-pin', { id: 'st-owner', pin: '9999' }, tok.admin)).status).toBe(403);
      expect((await post('staff-pin', { id: 'st-x1', pin: '8888' }, tok.exec)).status).toBe(403);
    });

    test('權限表只有負責人能改；改了馬上生效', async () => {
      const s = (await get('data', tok.owner)).data.data.settings;
      s.perms.exec.money = true;
      const r = await put('rec/settings/main', { rec: s }, tok.owner);
      expect(r.status).toBe(200);
      const d = (await get('data', tok.exec)).data.data;
      expect(d.events.some((e) => e.fin)).toBe(true);
      s.perms.exec.money = false; s.rev = r.data.rec.rev;
      expect((await put('rec/settings/main', { rec: s }, tok.owner)).status).toBe(200);
      expect((await get('data', tok.exec)).data.data.events.some((e) => e.fin)).toBe(false);
    });

    test('庫存：活動扣消耗品一次做完；執行場控可以扣，工讀生不行', async () => {
      const before = (await get('data', tok.owner)).data.data.supplies.find((s) => s.id === 's-pen').stock;
      const r = await post('stock', { moves: [{ sid: 's-pen', delta: -3 }, { sid: 's-balloon', delta: -40 }, { sid: 'nope', delta: 5 }] }, tok.exec);
      expect(r.status).toBe(200);
      expect(r.data.supplies.find((s) => s.id === 's-pen').stock).toBe(before - 3);
      expect(r.data.supplies[0].fin).toBeUndefined();
      expect((await post('staff-pin', { id: 'st-part', pin: '4444' }, tok.owner)).status).toBe(200);
      tok.part = (await post('login', { sid: 'st-part', pin: '4444' })).data.token;
      expect((await post('stock', { moves: [{ sid: 's-pen', delta: 100 }] }, tok.part)).status).toBe(403);
    });

    test('照片：只收 JPEG/PNG/WebP；有 Blob 放 Blob，沒有就放資料庫並能讀回來', async () => {
      const bad = await api.post(`${base}/photo`, Buffer.from('<svg></svg>'), { headers: { ...auth(tok.exec).headers, 'Content-Type': 'image/jpeg' } });
      expect(bad.status).toBe(400);
      const r = await api.post(`${base}/photo`, JPEG, { headers: { ...auth(tok.exec).headers, 'Content-Type': 'image/jpeg' } });
      expect(r.status).toBe(201);
      if (opts.blob) {
        expect(r.data.url).toMatch(/^https:\/\/blob\.example\/event-os\/[a-f0-9]{32}\.jpg$/);
        expect(blobs[0]).toMatchObject({ size: JPEG.length, o: { access: 'public', contentType: 'image/jpeg' } });
      } else {
        expect(r.data.url).toMatch(/^\/event-os\/api\/img\/[a-f0-9]{32}$/);
        const img = await api.get(`http://127.0.0.1:${srv.address().port}${r.data.url}`, { responseType: 'arraybuffer' });
        expect(img.status).toBe(200);
        expect(img.headers['content-type']).toBe('image/jpeg');
        expect(Buffer.from(img.data).equals(JPEG)).toBe(true);
      }
      expect((await api.post(`${base}/photo`, JPEG, { headers: { 'Content-Type': 'image/jpeg' } })).status).toBe(401);
    });

    test('負責人不能被刪；不能刪自己', async () => {
      expect((await api.delete(`${base}/rec/staff/st-owner`, auth(tok.admin))).status).toBe(400);
      expect((await api.delete(`${base}/rec/staff/st-admin`, auth(tok.admin))).status).toBe(400);
    });

    test('改 PIN：舊 PIN 要對；改完舊的 token 失效', async () => {
      expect((await post('pin', { old: '0000', pin: '5555' }, tok.part)).status).toBe(403);
      const r = await post('pin', { old: '4444', pin: '5555' }, tok.part);
      expect(r.status).toBe(200);
      expect((await get('data', tok.part)).status).toBe(401);
      expect((await get('data', r.data.token)).status).toBe(200);
    });

    test('停用的同事不能登入，原本的登入也失效', async () => {
      const d = (await get('data', tok.owner)).data.data;
      const s = d.staff.find((x) => x.id === 'st-x1');
      expect((await put('rec/staff/st-x1', { rec: { ...s, active: false } }, tok.owner)).status).toBe(200);
      expect((await get('data', tok.exec)).status).toBe(401);
      expect((await post('login', { sid: 'st-x1', pin: '1357' })).status).toBe(403);
    });

    test('備份只有負責人；清除示範資料保留自己輸入的', async () => {
      expect((await get('backup', tok.admin)).status).toBe(403);
      const b = await get('backup', tok.owner);
      expect(b.status).toBe(200);
      expect(b.data.data.events.length).toBe(16);
      await put('rec/clients/c-mine', { rec: { name: '我自己的客戶' } }, tok.owner);
      expect((await post('demo', { action: 'clear' }, tok.owner)).status).toBe(200);
      const d = (await get('data', tok.owner)).data.data;
      expect(d.events.length).toBe(0);
      expect(d.clients.map((c) => c.id)).toEqual(['c-mine']);
      expect(d.staff.some((s) => s.id === 'st-owner')).toBe(true);
      expect(d.supplies.length).toBeGreaterThan(40); // 物資和範本是家底，不是示範資料
      expect(d.templates.length).toBe(7);
    });

    test('還原備份：資料回來，負責人還在', async () => {
      const b = (await get('backup', tok.owner)).data.data;
      b.events = [{
        id: 'r1', title: '還原的活動', date: '2027-01-01', status: 'signed',
      }];
      expect((await post('restore', { data: b }, tok.owner)).status).toBe(200);
      const d = (await get('data', tok.owner)).data.data;
      expect(d.events.map((e) => e.title)).toEqual(['還原的活動']);
      expect((await post('restore', { data: { nope: 1 } }, tok.owner)).status).toBe(400);
    });
  });
}

flows('Memory', () => new MemoryStore());
flows('Redis REST＋Blob', () => new RedisRestStore({ url: 'https://kv.example', token: 't', http: fakeRedis() }), { blob: true });

describe('正式主機沒接資料庫', () => {
  test('回報 no_database，網頁改用單機模式', async () => {
    const app = express();
    app.use('/x', createEventRouter({ store: new MemoryStore(), env: { VERCEL: '1' }, EOS }));
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const r = await api.get(`http://127.0.0.1:${srv.address().port}/x/config`);
    expect(r.status).toBe(503);
    expect(r.data.error).toBe('no_database');
    await close(srv);
  });

  test('一併回報讀到哪些設定「名稱」、哪個專案、哪一次部署，不露出任何值', async () => {
    const env = {
      VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'event.vercel.app', VERCEL_DEPLOYMENT_ID: 'dpl_abcdefgh12345678', REDIS_URL: 'redis://secret',
    };
    const app = express();
    app.use('/x', createEventRouter({ store: new MemoryStore(), env, EOS }));
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const r = await api.get(`http://127.0.0.1:${srv.address().port}/x/config`);
    expect(r.status).toBe(503);
    expect(r.data).toEqual({
      ok: false, error: 'no_database', seen: ['REDIS_URL'], project: 'event.vercel.app', env: 'production', deployment: '12345678',
    });
    expect(JSON.stringify(r.data)).not.toMatch(/secret/);
    await close(srv);
  });
});

describe('單機資料搬上雲端：資料多也能寫進 Upstash', () => {
  test('還原分批寫，每一次請求都不超過 400KB；照片網址換成雲端的', async () => {
    const inner = fakeRedis();
    const sizes = [];
    const http = { post: (url, args, o) => { sizes.push(JSON.stringify(args).length); return inner.post(url, args, o); } };
    const app = express();
    app.use('/x', createEventRouter({ store: new RedisRestStore({ url: 'https://kv.example', token: 't', http }), env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'e'.repeat(40) }, EOS }));
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const base = `http://127.0.0.1:${srv.address().port}/x`;
    const tok = (await api.post(`${base}/setup`, { company: '小日子', name: '王小美', pin: '2468' })).data.token;
    const ph = await api.post(`${base}/photo`, JPEG, { headers: { 'Content-Type': 'image/jpeg', ...auth(tok).headers } });
    expect(ph.status).toBe(201);
    const b = (await api.get(`${base}/backup`, auth(tok))).data.data;
    b.events = Array.from({ length: 400 }, (_, i) => ({
      id: `e${i}`, title: `活動 ${i}`, date: '2027-01-01', status: 'signed', notes: '備註'.repeat(900), photos: i ? [] : [{ id: 'p1', url: ph.data.url, cap: '佈置' }],
    }));
    sizes.length = 0;
    expect((await api.post(`${base}/restore`, { data: b }, auth(tok))).status).toBe(200);
    expect(Math.max(...sizes)).toBeLessThan(400000);
    expect(sizes.filter((n) => n > 100000).length).toBeGreaterThan(2); // 真的有分批
    const d = (await api.get(`${base}/data`, auth(tok))).data.data;
    expect(d.events.length).toBe(400);
    expect(d.events.find((e) => e.id === 'e0').photos[0].url).toBe(ph.data.url);
    expect(d.staff.find((s) => s.id === 'st-owner').role).toBe('owner');
    await close(srv);
  });
});

describe('拍照自動填入（/scan）', () => {
  let srv; let base;
  const calls = [];
  let reply = '';
  const tok = {};
  const IMG = `data:image/jpeg;base64,${JPEG.toString('base64')}`;
  const start = async (opts) => {
    const app = express();
    app.use('/event-os/api', createEventRouter({
      store: new MemoryStore(), env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'e'.repeat(40) }, EOS, now: () => Date.parse('2026-12-16T10:00:00+08:00'), ...opts,
    }));
    const s = await new Promise((resolve) => { const x = app.listen(0, () => resolve(x)); });
    return { s, b: `http://127.0.0.1:${s.address().port}/event-os/api` };
  };
  beforeAll(async () => {
    ({ s: srv, b: base } = await start({
      vision: async (x) => {
        calls.push(x);
        if (reply instanceof Error) throw reply;
        return reply;
      },
    }));
    tok.owner = (await api.post(`${base}/setup`, {
      company: 'A', name: '王', pin: '2468', demo: true,
    })).data.token;
    await api.put(`${base}/rec/staff/st-x9`, { rec: { name: '阿豪', role: 'exec', active: true } }, auth(tok.owner));
    await api.post(`${base}/staff-pin`, { id: 'st-x9', pin: '1357' }, auth(tok.owner));
    tok.exec = (await api.post(`${base}/login`, { sid: 'st-x9', pin: '1357' })).data.token;
    await api.post(`${base}/staff-pin`, { id: 'st-part', pin: '4444' }, auth(tok.owner));
    tok.part = (await api.post(`${base}/login`, { sid: 'st-part', pin: '4444' })).data.token;
  });
  afterAll(() => close(srv));
  const scan = (body, t) => api.post(`${base}/scan`, body, t ? auth(t) : undefined);

  test('config 告訴網頁 AI 有沒有開', async () => {
    expect((await api.get(`${base}/config`)).data.ai).toBe(true);
    const off = await start({});
    await api.post(`${off.b}/setup`, { company: 'B', name: '李', pin: '2468' });
    expect((await api.get(`${off.b}/config`)).data.ai).toBe(false);
    const t = (await api.post(`${off.b}/login`, { sid: 'st-owner', pin: '2468' })).data.token;
    const r = await api.post(`${off.b}/scan`, { mode: 'buy', image: IMG }, auth(t));
    expect(r.status).toBe(503);
    expect(r.data.error).toMatch(/AI/);
    await close(off.s);
  });

  test('收據：AI 讀出的品項只留真的物資編號、合理的數字；提示裡有物資清單', async () => {
    reply = '```json\n{"from":"<b>大樂文具</b>","date":"2026-12-10","items":[{"sid":"s-pen","name":"原子筆","qty":"24","unitCost":4.5},'
      + '{"sid":"s-nope","name":"彩色膠帶","qty":3,"unitCost":-2},{"sid":"s-marker","name":"簽字筆","qty":0,"unitCost":20},{"sid":null,"name":"","qty":5}]}\n```';
    const r = await scan({ mode: 'buy', image: IMG }, tok.owner);
    expect(r.status).toBe(200);
    expect(r.data).toEqual({
      ok: true,
      mode: 'buy',
      from: 'b大樂文具/b',
      date: '2026-12-10',
      items: [{
        sid: 's-pen', name: '原子筆', qty: 24, unitCost: 4.5,
      }, {
        sid: null, name: '彩色膠帶', qty: 3, unitCost: 0,
      }],
    });
    const c = calls[calls.length - 1];
    expect(c.mode).toBe('buy');
    expect(c.image).toBe(IMG);
    expect(c.prompt).toContain('"id":"s-pen"');
    expect(c.prompt).toContain('收據');
  });

  test('盤點：看得到金額以外的人也能用；不回單價', async () => {
    reply = '好的，我數到：{"items":[{"sid":"s-pen","name":"原子筆","qty":58,"unitCost":9}]}';
    const r = await scan({ mode: 'count', image: IMG }, tok.exec);
    expect(r.status).toBe(200);
    expect(r.data.items).toEqual([{ sid: 's-pen', name: '原子筆', qty: 58 }]);
    expect(r.data.from).toBe('');
    expect(calls[calls.length - 1].prompt).toContain('盤點');
  });

  test('權限：收據進貨要看得到金額；只能看物資的人不能用；沒登入不行', async () => {
    expect((await scan({ mode: 'buy', image: IMG }, tok.exec)).status).toBe(403);
    expect((await scan({ mode: 'count', image: IMG }, tok.part)).status).toBe(403);
    expect((await scan({ mode: 'count', image: IMG })).status).toBe(401);
  });

  test('只收 JPEG/PNG/WebP 的照片；AI 回的看不懂或出錯就請人手動填', async () => {
    expect((await scan({ mode: 'buy', image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, tok.owner)).status).toBe(400);
    expect((await scan({ mode: 'buy', image: `data:image/jpeg;base64,${Buffer.from('<svg>'.repeat(40)).toString('base64')}` }, tok.owner)).status).toBe(400);
    expect((await scan({ mode: 'buy', image: 'https://example.com/a.jpg' }, tok.owner)).status).toBe(400);
    reply = '這張照片太模糊了';
    const r = await scan({ mode: 'buy', image: IMG }, tok.owner);
    expect(r.status).toBe(502);
    expect(r.data.error).toMatch(/手動/);
    reply = new Error('timeout');
    expect((await scan({ mode: 'buy', image: IMG }, tok.owner)).status).toBe(502);
  });
});

/* ---------- 總資料庫：匯入的原始檔案自動分類到各項目，原檔不能改，刪檔案時一起移除 ---------- */
function library(label, makeHttp) {
  describe(`總資料庫（${label}）`, () => {
    let srv; let base;
    const tok = {};
    const sizes = [];
    let reply = '';
    const calls = [];
    beforeAll(async () => {
      const inner = makeHttp && fakeRedis();
      const http = inner && { post: (url, args, o) => { sizes.push(Buffer.byteLength(JSON.stringify(args))); return inner.post(url, args, o); } };
      const app = express();
      app.use('/x', createEventRouter({
        store: http ? new RedisRestStore({ url: 'https://kv.example', token: 't', http }) : new MemoryStore(),
        env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 'e'.repeat(40) },
        EOS,
        now: () => Date.parse('2026-12-16T10:00:00+08:00'),
        vision: async (x) => { calls.push(x); if (reply instanceof Error) throw reply; return reply; },
      }));
      srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
      base = `http://127.0.0.1:${srv.address().port}/x`;
      tok.owner = (await api.post(`${base}/setup`, { company: '小日子', name: '柏丞', pin: '2468' })).data.token;
      await api.put(`${base}/rec/staff/st-a1`, { rec: { name: '小會', role: 'admin', active: true } }, auth(tok.owner));
      await api.put(`${base}/rec/staff/st-e1`, { rec: { name: '阿豪', role: 'exec', active: true } }, auth(tok.owner));
      await api.post(`${base}/staff-pin`, { id: 'st-a1', pin: '1111' }, auth(tok.owner));
      await api.post(`${base}/staff-pin`, { id: 'st-e1', pin: '2222' }, auth(tok.owner));
      tok.admin = (await api.post(`${base}/login`, { sid: 'st-a1', pin: '1111' })).data.token;
      tok.exec = (await api.post(`${base}/login`, { sid: 'st-e1', pin: '2222' })).data.token;
      // 原本就有的客戶（匯入時只補空白的欄位）
      await api.put(`${base}/rec/clients/c-old`, { rec: { name: '林媽媽', phone: '0933-123-456', note: '老客戶' } }, auth(tok.owner));
    });
    afterAll(() => close(srv));
    const get = (p, t) => api.get(`${base}/${p}`, auth(t));
    const post = (p, body, t) => api.post(`${base}/${p}`, body, auth(t));
    const data = async (t = tok.owner) => (await get('data', t)).data.data;
    const SHEETS = [
      {
        name: '外部資源庫',
        rows: [['2026 合作廠商'], ['廠商名稱', '類別', '聯絡人', '電話', '合作價格', '作品集', '特色'],
          ['小樹攝影', '攝影', '王小樹', 912345678, '8,000', 'https://ig.example/x', '擅長抓周'], ['好好氣球', '氣球佈置', '陳', '0922-111-222', '$3500 起', '', ''], ['合計', '', '', '', '11500']],
      },
      { name: '客戶', rows: [['客人', '電話', 'LINE', '來源'], ['林小姐', '0933123456', 'lin88', 'IG'], ['張先生', '0911000111', '', '朋友介紹']] },
      { name: '場次', rows: [['活動日期', '客戶', '電話', '活動類型', '小孩', '金額', '訂金'], ['2027/1/9', '張先生', '0911000111', '生日派對', 3, '16,800', 2000], ['115/3/8', '王太太', '', '抓周', '', '12000', '']] },
      { name: '筆記', rows: [['今天要記得'], ['打電話']] },
    ];
    let src;

    test('權限：負責人、行政會計可以用；執行場控看不到總資料庫', async () => {
      const d = await data(tok.exec);
      expect(d.sources).toBeUndefined();
      expect((await post('sources', { name: 'a.csv', original: { sheets: [] } }, tok.exec)).status).toBe(403);
      expect((await post('extract', { kind: 'text', text: 'abc' }, tok.exec)).status).toBe(403);
      expect((await data(tok.admin)).sources).toEqual([]);
    });

    test('匯入表格：看欄位名稱自動分類，加進廠商、客戶、活動；同一個人合併，原本的資料只補空白', async () => {
      const r = await post('sources', {
        name: '我的資料.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 12345, kind: 'table', original: { sheets: SHEETS }, fileParts: 1,
      }, tok.owner);
      expect(r.status).toBe(201);
      src = r.data.source;
      expect(src.report.map((x) => [x.sheet, x.col, x.rows])).toEqual([['外部資源庫', 'vendors', 2], ['客戶', 'clients', 2], ['場次', 'events', 2], ['筆記', '', 0]]);
      expect(src.stats).toEqual({
        clients: { new: 2, fill: 1, same: 0 }, vendors: { new: 2, fill: 0, same: 0 }, events: { new: 2, fill: 0, same: 0 },
      });
      const d = await data();
      const tree = d.vendors.find((v) => v.name === '小樹攝影');
      expect(tree).toMatchObject({
        cat: 'photo', phone: '0912345678', contact: '王小樹', fin: { cost: 8000 }, src: src.id, rev: 1, note: '特色：擅長抓周',
      });
      expect(d.vendors.find((v) => v.name === '好好氣球')).toMatchObject({ cat: 'decor', fin: { cost: 3500 } });
      expect(d.clients.find((c) => c.id === 'c-old')).toMatchObject({
        name: '林媽媽', line: 'lin88', source: 'IG', note: '老客戶', rev: 2,
      });
      expect(d.clients.find((c) => c.id === 'c-old').src).toBeUndefined();
      const chang = d.clients.find((c) => c.name === '張先生');
      const ev = d.events.find((e) => e.date === '2027-01-09');
      expect(ev).toMatchObject({
        type: '生日派對', status: 'signed', clientId: chang.id, kids: 3, src: src.id,
      });
      expect(ev.fin.quote).toEqual([{ name: '匯入的金額', qty: 1, price: 16800 }]);
      expect(ev.fin.pays[0]).toMatchObject({ kind: '訂金', amount: 2000 });
      expect(ev.tasks.length).toBeGreaterThan(20);
      const past = d.events.find((e) => e.date === '2026-03-08');
      expect(past.status).toBe('closed');
      expect(past.tasks.every((t) => t.done)).toBe(true);
      expect(d.clients.find((c) => c.id === past.clientId).name).toBe('王太太');
      expect(d.sources.map((s) => s.id)).toEqual([src.id]);
    });

    test('同一個檔案再匯一次：不會重複，都算已經有了；沒有權限的項目不加，會說明', async () => {
      const a = await post('sources', { name: '我的資料 (1).xlsx', kind: 'table', original: { sheets: SHEETS } }, tok.admin);
      expect(a.status).toBe(201);
      expect(a.data.source.stats).toEqual({ vendors: { new: 0, fill: 0, same: 2 } });
      expect(a.data.source.denied).toEqual({ clients: 2, events: 2 }); // 行政會計不能改客戶、活動
      const r = await post('sources', { name: '我的資料 (2).xlsx', kind: 'table', original: { sheets: SHEETS } }, tok.owner);
      expect(r.data.source.stats).toEqual({
        clients: { new: 0, fill: 0, same: 2 }, vendors: { new: 0, fill: 0, same: 2 }, events: { new: 0, fill: 0, same: 2 },
      });
      const d = await data();
      expect(d.vendors.length).toBe(2);
      expect(d.clients.length).toBe(3);
      expect(d.events.length).toBe(2);
      await Promise.all([a, r].map(async (x) => {
        expect((await api.delete(`${base}/sources/${x.data.source.id}`, auth(tok.owner))).data).toMatchObject({ ok: true, removed: 0, cleared: 0 });
      }));
      expect((await data()).vendors.length).toBe(2);
    });

    test('原檔：看得到原本的樣子和每一筆分到哪；原始檔案只能上傳一次', async () => {
      const r = await get(`sources/${src.id}`, tok.admin);
      expect(r.status).toBe(200);
      expect(r.data.original.sheets[0].rows[2]).toEqual(['小樹攝影', '攝影', '王小樹', 912345678, '8,000', 'https://ig.example/x', '擅長抓周']);
      expect(r.data.items.filter((i) => i.a === 'new').length).toBe(6);
      expect(r.data.items.find((i) => i.a === 'fill')).toMatchObject({ c: 'clients', id: 'c-old', f: ['line', 'source'] });
      const file = Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(500000, 7)]);
      const up = (t) => api.post(`${base}/source-file/${src.id}/0`, file, { headers: { 'Content-Type': 'application/octet-stream', ...auth(t).headers } });
      expect((await up(tok.admin)).status).toBe(409); // 不是匯入的人
      expect((await up(tok.owner)).status).toBe(201);
      expect((await up(tok.owner)).status).toBe(409); // 不能再改
      const back = await api.get(`${base}/source-file/${src.id}/0`, { responseType: 'arraybuffer', ...auth(tok.admin) });
      expect(back.status).toBe(200);
      expect(Buffer.from(back.data).equals(file)).toBe(true);
      expect(back.headers['content-type']).toMatch(/spreadsheetml/);
      expect(back.headers['content-disposition']).toBe('attachment');
      expect((await get(`source-file/${src.id}/1`, tok.owner)).status).toBe(404);
      expect((await api.get(`${base}/source-file/${src.id}/0`, auth(tok.exec))).status).toBe(403);
      // 原檔不在一般的資料表裡，PUT/DELETE 碰不到
      expect((await api.put(`${base}/rec/sources/${src.id}`, { rec: { name: 'x' } }, auth(tok.owner))).status).toBe(404);
      expect((await api.delete(`${base}/rec/sources/${src.id}`, auth(tok.owner))).status).toBe(404);
    });

    test('刪掉檔案：沒改過、沒被用到的一起移除；改過的、被用到的保留；補上去的欄位清回空白', async () => {
      const d = await data();
      const tree = d.vendors.find((v) => v.name === '小樹攝影');
      await api.put(`${base}/rec/vendors/${tree.id}`, { rec: { ...tree, rating: 5 } }, auth(tok.owner));
      const lin = d.clients.find((c) => c.name === '林小姐') || d.clients.find((c) => c.phone === '0933123456');
      expect(lin).toBeUndefined(); // 林小姐跟林媽媽同一支電話，合併成原本那筆
      const chang = d.clients.find((c) => c.name === '張先生');
      await api.put(`${base}/rec/events/e-mine`, { rec: { title: '張先生的第二場', date: '2027-05-01', clientId: chang.id } }, auth(tok.owner));
      const r = await api.delete(`${base}/sources/${src.id}`, auth(tok.owner));
      expect(r.status).toBe(200);
      expect(r.data.removed).toBe(4); // 兩場活動、王太太、好好氣球
      expect(r.data.cleared).toBe(1);
      expect(r.data.kept.map((k) => [k.n, k.why]).sort()).toEqual([['小樹攝影', 'changed'], ['張先生', 'used']]);
      const after = await data();
      expect(after.vendors.map((v) => v.name)).toEqual(['小樹攝影']);
      expect(after.events.map((e) => e.id)).toEqual(['e-mine']);
      expect(after.clients.find((c) => c.id === 'c-old')).toMatchObject({ line: '', source: '', note: '老客戶' });
      expect(after.sources).toEqual([]);
      expect((await get(`sources/${src.id}`, tok.owner)).status).toBe(404);
      expect((await get(`source-file/${src.id}/0`, tok.owner)).status).toBe(404);
    });

    test('文件和照片：AI 讀出來的也一樣分類合併；讀不出來就說明', async () => {
      reply = '```json\n{"vendors":[{"name":"阿明主持","cat":"host","phone":"0955123123","cost":"6000","bad":{"x":1}}],"staff":[{"name":"小美","title":"企劃","skills":["主持","攝影"]}],"summary":"合作名單"}\n```';
      const x = await post('extract', { kind: 'text', text: '阿明主持 0955123123 一場 6000', name: '合作名單.docx' }, tok.owner);
      expect(x.status).toBe(200);
      expect(x.data.vendors).toEqual([{ flat: { name: '阿明主持', cat: '主持團隊', phone: '0955123123', cost: '6000' } }]);
      expect(calls[calls.length - 1].prompt).toContain('阿明主持 0955123123');
      expect(calls[calls.length - 1].image).toBeUndefined();
      const r = await post('sources', {
        name: '合作名單.docx', kind: 'doc', original: { sheets: [], text: '阿明主持 0955123123 一場 6000' }, ai: x.data,
      }, tok.owner);
      expect(r.status).toBe(201);
      expect(r.data.source).toMatchObject({ summary: '合作名單', ai: true, stats: { vendors: { new: 1 }, staff: { new: 1 } } });
      const d = await data();
      expect(d.vendors.find((v) => v.name === '阿明主持')).toMatchObject({ cat: 'host', fin: { cost: 6000 } });
      expect(d.staff.find((s) => s.name === '小美')).toMatchObject({ role: 'pm', skills: ['主持', '攝影'] });
      const IMG = `data:image/jpeg;base64,${JPEG.toString('base64')}`;
      reply = '{"clients":[{"name":"陳小姐","phone":"0988777666"}]}';
      const im = await post('extract', { kind: 'image', image: IMG, name: '名片.jpg' }, tok.owner);
      expect(im.data.clients[0].flat.name).toBe('陳小姐');
      expect(calls[calls.length - 1].image).toBe(IMG);
      expect((await post('extract', { kind: 'image', image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, tok.owner)).status).toBe(400);
      reply = '看不懂';
      expect((await post('extract', { kind: 'text', text: 'hello' }, tok.owner)).status).toBe(502);
      reply = new Error('timeout');
      expect((await post('extract', { kind: 'text', text: 'hello' }, tok.owner)).status).toBe(502);
    });

    test('大檔案：原檔分段存，每一次寫資料庫都不超過 400KB', async () => {
      const rows = [['姓名', '電話', '備註'], ...Array.from({ length: 3000 }, (_, i) => [`客人${i}`, `09${String(10000000 + i)}`, '很長的備註'.repeat(30)])];
      sizes.length = 0;
      const r = await post('sources', { name: '大名單.csv', kind: 'table', original: { sheets: [{ name: '大名單', rows }] } }, tok.owner);
      expect(r.status).toBe(201);
      expect(r.data.source.stats.clients.new).toBe(3000);
      if (makeHttp) expect(Math.max(...sizes)).toBeLessThan(400000);
      const back = await get(`sources/${r.data.source.id}`, tok.owner);
      expect(back.data.original.sheets[0].rows.length).toBe(3001);
      const del = await api.delete(`${base}/sources/${r.data.source.id}`, auth(tok.owner));
      expect(del.data.removed).toBe(3000);
    }, 30000);
  });
}
library('Memory');
library('Redis REST', true);
