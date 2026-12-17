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
