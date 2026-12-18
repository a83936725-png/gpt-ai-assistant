/* 報價單與合約：系統存 PDF 和客人線上確認用同一份內容。
 * 只有看得到金額的人能傳連結；客人填姓名、勾同意就記下確認的那一版，「簽合約」打勾、狀態變已簽約；
 * 確認之後內容改了會變成「要再確認」；同事存檔不會把確認紀錄蓋掉。
 * 方案價目表：不用登入就看得到，只給勾了「放上價目表」的方案，不給成本。 */
import path from 'path';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import express from 'express';
import axios from 'axios';
import fs from 'fs';
import vm from 'vm';
import { createEventRouter, loadCore } from '../../event-api/index.js';
import { MemoryStore } from '../../mom-api/store.js';

const EOS = loadCore();
// 畫面（share.js）是瀏覽器用的，另外載入
const ctx = vm.createContext({
  console, URL, TextEncoder, TextDecoder, Buffer,
});
ctx.globalThis = ctx;
['core.js', 'seed.js', 'share.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(process.cwd(), 'event-os/js', f), 'utf8'), ctx, { filename: f }));
const VIEW = ctx.EOS;
const api = axios.create({ validateStatus: () => true, maxRedirects: 0 });
const auth = (tok) => ({ headers: { Authorization: `Bearer ${tok}` } });

describe('報價單／合約的內容', () => {
  const ev = (o) => ({
    id: 'ev-abcd',
    title: '小恩抓周',
    type: '抓周',
    date: '2027-03-06',
    start: '10:00',
    end: '13:00',
    venue: '抓周館',
    status: 'quoted',
    clientId: 'c1',
    adults: 12,
    kids: 4,
    form: { contact: '林媽媽', phone: '0912' },
    fin: {
      quote: [{ name: '抓周方案', qty: 1, price: 8800 }, { name: '加購攝影', qty: 2, price: 3000 }, { name: '', qty: 1, price: 999 }, { name: '', qty: 1, price: 0 }], discount: 800, costs: [{ name: '氣球材料', amount: 4321 }],
    },
    ...o,
  });
  const db = { settings: { company: '小日子活動企劃', taxId: '12345678' }, clients: [{ id: 'c1', name: '林小姐', phone: '0988' }] };
  test('項目、金額、訂金、條款都帶進去；總計跟系統算的營收一樣', () => {
    const d = EOS.contractData(ev(), db);
    expect(d).toMatchObject({
      co: '小日子活動企劃', tax: '12345678', no: 'Q270306-ABCD', t: '小恩抓周', d: '2027-03-06', tm: '10:00–13:00', cl: '林小姐', cc: '林媽媽', cp: '0988', g: 15799, dc: 800, r: 14999, dep: 2000, bal: 12999,
    });
    expect(d.it).toEqual([{ n: '抓周方案', q: 1, p: 8800 }, { n: '加購攝影', q: 2, p: 3000 }, { n: '其他項目', q: 1, p: 999 }]);
    expect(d.r).toBe(EOS.money(ev(), db).revenue);
    expect(d.terms[0]).toContain('2,000 元');
    expect(d.terms.join('')).not.toMatch(/\{deposit\}|\{balance\}/);
    expect(JSON.stringify(d)).not.toMatch(/4321|氣球材料/); // 成本不會出現在報價單上
    expect(d.valid > d.at).toBe(true);
  });
  test('設定裡的條款、有效天數；訂金不會超過總額', () => {
    const st = { contract: { terms: '第一條 {deposit}\n\n第二條', valid: 14 }, fin: { deposit: 5000 } };
    const d = EOS.contractData(ev({ fin: { quote: [{ name: '小活動', qty: 1, price: 3000 }] } }), { settings: st });
    expect(d.terms).toEqual(['第一條 3,000 元', '第二條']);
    expect(d.dep).toBe(3000);
    expect(d.bal).toBe(0);
    expect(EOS.contractRule({ contract: { valid: 999 } }).valid).toBe(EOS.CONTRACT_VALID);
    expect(EOS.contractRule({}).terms).toEqual(EOS.CONTRACT_TERMS);
  });
  test('版本：開單日期不算，金額、日期、條款改了就不一樣', () => {
    const d = EOS.contractData(ev(), db);
    const v = EOS.contractVer(d);
    expect(EOS.contractVer({ ...d, at: '2000-01-01', valid: '2000-01-08' })).toBe(v);
    expect(EOS.contractVer({ ...d, r: d.r + 1 })).not.toBe(v);
    expect(EOS.contractVer({ ...d, d: '2027-03-07' })).not.toBe(v);
    expect(EOS.contractVer({ ...d, terms: [...d.terms, '多一條'] })).not.toBe(v);
  });
  test('什麼時候能傳、合約狀態', () => {
    expect(EOS.signOpen(ev())).toBe(true);
    expect(EOS.signOpen(ev({ fin: { quote: [{ name: ' ', price: 1 }] } }))).toBe(false);
    expect(EOS.signOpen(ev({ status: 'cancel' }))).toBe(false);
    expect(EOS.signOpen(ev({ status: 'closed' }))).toBe(false);
    expect(EOS.signState(ev(), db)).toBe('none');
    expect(EOS.signState(ev({ gk: 'k' }), db)).toBe('sent');
    const ver = EOS.contractVer(EOS.contractData(ev(), db));
    expect(EOS.signState(ev({ sign: { name: '林', at: 1, ver } }), db)).toBe('ok');
    expect(EOS.signState(ev({ sign: { name: '林', at: 1, ver }, fin: { quote: [{ name: '抓周方案', qty: 1, price: 9800 }] } }), db)).toBe('changed');
  });
  test('畫面：報價單有有效日期，合約書有條款和簽名欄；確認過的顯示姓名和時間', () => {
    const d = EOS.contractData(ev(), db);
    expect(VIEW.contractHtml(d, { mode: 'quote' })).toMatch(/報價單[\s\S]*報價有效至/);
    expect(VIEW.contractHtml(d, { mode: 'quote' })).not.toMatch(/合約條款/);
    const c = VIEW.contractHtml(d, { sign: { name: '林<b>小姐', at: Date.UTC(2027, 0, 2, 4, 5) } });
    expect(c).toMatch(/活動合約書[\s\S]*合約條款[\s\S]*林&lt;b&gt;小姐[\s\S]*2027\/01\/02 12:05 線上確認/);
    expect(VIEW.contractHtml(d, { sign: { name: '林', at: 1 }, changed: true })).toMatch(/需要重新確認/);
  });
});

describe('合約線上確認連結', () => {
  let srv; let base; let owner; let exec; let gt;
  const store = new MemoryStore();
  const evRec = {
    id: 'ev-c',
    title: '小恩抓周',
    type: '抓周',
    date: '2099-03-06',
    status: 'quoted',
    form: { contact: '林媽媽' },
    fin: { quote: [{ name: '抓周方案', qty: 1, price: 8800 }], costs: [{ cat: '廠商外包', name: '主持人', amount: 2500 }] },
    tasks: [
      {
        id: 't1', phase: 3, title: '簽合約', due: '2099-02-01', done: false,
      },
      {
        id: 't2', phase: 3, title: '收訂金 2,000（轉帳）', due: '2099-02-01', done: false,
      },
    ],
  };
  beforeAll(async () => {
    const router = createEventRouter({ store, env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 's'.repeat(40) }, EOS });
    const app = express();
    app.use('/event-os/api', router);
    app.use('/event-os', express.static(path.join(process.cwd(), 'event-os')));
    srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    base = `http://127.0.0.1:${srv.address().port}/event-os`;
    await api.post(`${base}/api/setup`, { company: '小日子活動企劃', name: '柏丞', pin: '2468' });
    owner = (await api.post(`${base}/api/login`, { sid: 'st-owner', pin: '2468' })).data.token;
    await api.put(`${base}/api/rec/staff/st-exec`, { rec: { id: 'st-exec', name: '阿哲', role: 'exec', active: true } }, auth(owner));
    await api.post(`${base}/api/staff-pin`, { id: 'st-exec', pin: '1357' }, auth(owner));
    exec = (await api.post(`${base}/api/login`, { sid: 'st-exec', pin: '1357' })).data.token;
    expect((await api.put(`${base}/api/rec/events/ev-c`, { rec: evRec }, auth(owner))).status).toBe(200);
    expect((await api.put(`${base}/api/rec/events/ev-empty`, {
      rec: {
        id: 'ev-empty', title: '還沒報價', type: '生日派對', date: '2099-05-01', status: 'inquiry',
      },
    }, auth(owner))).status).toBe(200);
  });
  afterAll(() => new Promise((r) => { srv.close(r); }));
  const qlink = (body, tok = owner) => api.post(`${base}/api/qlink`, body, auth(tok));
  const load = (t) => api.post(`${base}/api/q/load`, { t });
  const save = (t, body) => api.post(`${base}/api/q/save`, { t, ...body });
  const getEv = async (id) => (await api.get(`${base}/api/data`, auth(owner))).data.data.events.find((e) => e.id === id);
  const putEv = async (rec, tok = owner) => api.put(`${base}/api/rec/events/${rec.id}`, { rec }, auth(tok));

  test('沒登入、看不到金額的同事不能傳；沒有報價項目不能傳', async () => {
    expect((await api.post(`${base}/api/qlink`, { id: 'ev-c', kind: 'sign' })).status).toBe(401);
    const e = await qlink({ id: 'ev-c', kind: 'sign' }, exec);
    expect(e.status).toBe(403);
    expect(e.data.error).toMatch(/金額/);
    const empty = await qlink({ id: 'ev-empty', kind: 'sign' });
    expect(empty.status).toBe(400);
    expect(empty.data.error).toMatch(/報價項目/);
  });

  test('產生連結：用自己的鑰匙（跟問卷分開）；客人打開看到報價、條款，看不到成本', async () => {
    const r = await qlink({ id: 'ev-c', kind: 'sign' });
    expect(r.status).toBe(200);
    gt = r.data.token;
    expect(r.data.rec.gk).toBeTruthy();
    expect(r.data.rec.qk || '').toBe('');
    const l = await load(gt);
    expect(l.status).toBe(200);
    expect(l.data).toMatchObject({
      kind: 'sign', company: '小日子活動企劃', title: '小恩抓周', sign: null,
    });
    expect(l.data.contract).toMatchObject({
      co: '小日子活動企劃', r: 8800, dep: 2000, bal: 6800, cl: '林媽媽',
    });
    expect(l.data.contract.it).toEqual([{ n: '抓周方案', q: 1, p: 8800 }]);
    expect(l.data.contract.terms.length).toBe(EOS.CONTRACT_TERMS.length);
    expect(l.data.ver).toBe(EOS.contractVer(l.data.contract));
    expect(JSON.stringify(l.data)).not.toMatch(/2500|主持人|costs|gk|tasks/);
  });

  test('沒填姓名、沒勾同意不能送；內容剛改過要重新整理', async () => {
    const { ver } = (await load(gt)).data;
    expect((await save(gt, { name: '  ', agree: true, ver })).status).toBe(400);
    const no = await save(gt, { name: '林小姐', agree: 'yes', ver });
    expect(no.status).toBe(400);
    expect(no.data.error).toMatch(/同意/);
    const old = await save(gt, { name: '林小姐', agree: true, ver: 'zzz' });
    expect(old.status).toBe(409);
    expect((await getEv('ev-c')).sign).toBeUndefined();
  });

  test('確認：記下姓名、時間、版本；「簽合約」打勾、狀態變已簽約，其他不動', async () => {
    const { ver } = (await load(gt)).data;
    const r = await save(gt, {
      name: '林小姐\u0007', agree: true, ver, title: '改名', fin: { quote: [] },
    });
    expect(r.status).toBe(200);
    expect(r.data.sign).toMatchObject({ name: '林小姐', same: true });
    const ev = await getEv('ev-c');
    expect(ev.sign).toMatchObject({ name: '林小姐', ver, total: 8800 });
    expect(ev.sign.at).toBeGreaterThan(0);
    expect(ev.signDoc.r).toBe(8800);
    expect(ev.status).toBe('signed');
    expect(ev.title).toBe('小恩抓周');
    expect(ev.fin.quote[0].price).toBe(8800);
    expect(ev.tasks.find((t) => t.title === '簽合約')).toMatchObject({ done: true, by: 'client' });
    expect(ev.tasks.find((t) => t.title.startsWith('收訂金')).done).toBe(false);
    expect(EOS.signState(ev, { settings: {} })).toBe('ok');
    // 同一版再按一次：不會重複記
    const again = await save(gt, { name: '別人', agree: true, ver });
    expect(again.data.sign.name).toBe('林小姐');
  });

  test('看不到金額的同事：看得到誰確認了，看不到合約金額', async () => {
    const d = (await api.get(`${base}/api/data`, auth(exec))).data.data;
    const ev = d.events.find((e) => e.id === 'ev-c');
    expect(ev.sign).toMatchObject({ name: '林小姐' });
    expect(ev.sign.total).toBeUndefined();
    expect(ev.signDoc).toBeUndefined();
    expect(ev.fin).toBeUndefined();
    // 他存檔也不會把確認紀錄弄掉
    expect((await putEv({ ...ev, notes: '場控備註' }, exec)).status).toBe(200);
    const full = await getEv('ev-c');
    expect(full.sign.total).toBe(8800);
    expect(full.signDoc.r).toBe(8800);
    expect(full.notes).toBe('場控備註');
  });

  test('同事存檔沒帶確認紀錄，也不會被蓋掉；改了報價就要再確認', async () => {
    const cur = await getEv('ev-c');
    const rec = { ...cur, notes: '改備註' };
    delete rec.sign; delete rec.signDoc;
    expect((await putEv(rec)).status).toBe(200);
    let ev = await getEv('ev-c');
    expect(ev.sign.name).toBe('林小姐');
    expect(ev.notes).toBe('改備註');
    expect((await putEv({ ...ev, sign: { name: '假的', at: 1, ver: 'x' } })).status).toBe(200);
    ev = await getEv('ev-c');
    expect(ev.sign.name).toBe('林小姐'); // 同事不能自己改確認紀錄
    expect((await putEv({ ...ev, fin: { ...ev.fin, quote: [{ name: '抓周方案', qty: 1, price: 9800 }] } })).status).toBe(200);
    ev = await getEv('ev-c');
    expect(EOS.signState(ev, { settings: {} })).toBe('changed');
    const l = await load(gt);
    expect(l.data.sign).toMatchObject({ name: '林小姐', same: false });
    expect(l.data.contract.r).toBe(9800);
    const r = await save(gt, { name: '林小姐', agree: true, ver: l.data.ver });
    expect(r.data.sign.same).toBe(true);
    ev = await getEv('ev-c');
    expect(ev.sign.total).toBe(9800);
    expect(ev.signLog).toHaveLength(1);
    expect(ev.signLog[0].ver).not.toBe(ev.sign.ver);
    expect(EOS.signState(ev, { settings: {} })).toBe('ok');
  });

  test('停用或活動取消後，連結就打不開', async () => {
    const ev = await getEv('ev-c');
    expect((await putEv({ ...ev, status: 'cancel' })).status).toBe(200);
    expect((await load(gt)).status).toBe(410);
    const ev2 = await getEv('ev-c');
    expect((await putEv({ ...ev2, status: 'signed' })).status).toBe(200);
    expect((await load(gt)).status).toBe(200);
    expect((await qlink({ id: 'ev-c', kind: 'sign', mode: 'off' })).status).toBe(200);
    expect((await load(gt)).status).toBe(404);
  });

  test('合約確認頁、問卷頁都有放出來', async () => {
    const s = await api.get(`${base}/sign/`);
    expect(s.status).toBe(200);
    expect(s.data).toMatch(/contractHtml/);
    expect((await api.get(`${base}/css/contract.css`)).status).toBe(200);
  });
});

describe('方案價目表（公開）', () => {
  let srv; let base; let owner;
  const store = new MemoryStore();
  beforeAll(async () => {
    const router = createEventRouter({ store, env: { NODE_ENV: 'test', EVENT_AUTH_SECRET: 's'.repeat(40) }, EOS });
    const app = express();
    app.use('/event-os/api', router);
    srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    base = `http://127.0.0.1:${srv.address().port}/event-os`;
    await api.post(`${base}/api/setup`, { company: '小日子活動企劃', name: '柏丞', pin: '2468' });
    owner = (await api.post(`${base}/api/login`, { sid: 'st-owner', pin: '2468' })).data.token;
  });
  afterAll(() => new Promise((r) => { srv.close(r); }));
  const putT = (rec) => api.put(`${base}/api/rec/templates/${rec.id}`, { rec }, auth(owner));

  test('規則：加購一行一個「名稱 價格」；只放勾了的，照順序排', () => {
    expect(EOS.menuAddons('攝影 2 小時 6000\n主持人：3,500 元起\n氣球拱門')).toEqual([
      { n: '攝影 2 小時', p: 6000, from: false }, { n: '主持人', p: 3500, from: true }, { n: '氣球拱門', p: 0, from: false },
    ]);
    const d = EOS.menuData({
      settings: { company: 'A', menu: { line: 'javascript:alert(1)' } },
      templates: [
        { id: 'a', name: '乙方案', menu: { pub: true, price: 6800, order: 2 } },
        { id: 'b', name: '甲方案', menu: { pub: true, price: 0, order: 1, photo: 'http://x/a.jpg' } },
        { id: 'c', name: '不公開', menu: { pub: false, price: 1 } },
        { id: 'd', name: '沒設定' },
      ],
    });
    expect(d.items.map((i) => i.n)).toEqual(['甲方案', '乙方案']);
    expect(d.items[0].ph).toBe('');
    expect(d.line).toBe('');
    expect(d.title).toBe('活動方案與價格');
    expect(VIEW.menuHtml(d)).toMatch(/價格請洽詢[\s\S]*NT\$ 6,800/);
    expect(VIEW.menuHtml(d)).not.toMatch(/看作品集/);
  });

  const img = (n) => `/event-os/api/img/${String(n).padStart(32, 'a')}`;
  const works = () => [
    {
      id: 'e1', type: '抓周', title: '王家小寶 抓周', date: '2026-11-01', consent: 'public',
      photos: [{ id: 'p1', url: img(1), kind: '佈置', cap: '王家小寶的氣球' }, { id: 'p2', url: img(2), kind: '活動' }, { id: 'p3', url: img(3), kind: '參考' }, { id: 'p4', url: 'data:image/png;base64,AAAA', kind: '佈置' }],
    },
    {
      id: 'e2', type: '抓周', title: '李家 抓周', date: '2026-12-05', consent: 'noface', photos: [{ id: 'p5', url: img(5), kind: '佈置' }, { id: 'p6', url: img(6), kind: '活動' }],
    },
    {
      id: 'e3', type: '抓周', title: '陳家 抓周', date: '2026-10-01', consent: 'private', photos: [{ id: 'p7', url: img(7), kind: '佈置' }],
    },
    {
      id: 'e4', type: '求婚', title: '求婚', date: '2026-10-02', consent: 'public', photos: [{ id: 'p8', url: 'https://cdn.example.com/a.jpg', kind: '佈置' }],
    },
    {
      id: 'e5', type: '抓周', title: '取消的', date: '2026-12-10', status: 'cancelled', consent: 'public', photos: [{ id: 'p9', url: img(9), kind: '佈置' }],
    },
  ];
  test('作品集：同類型、客人同意公開的佈置照和活動照，新的在前；分區只寫類型和年月', () => {
    const events = works();
    const t = {
      id: 't1', name: '經典抓周', type: '抓周', menu: { pub: true, price: 8800, inc: '抓周道具\n主持人' },
    };
    const db = { templates: [t], events };
    // 不露臉的只放佈置照；不公開、參考圖、只在裝置上的照片、取消的活動、別的類型都不放
    expect(EOS.menuWorks(db, t)).toEqual([
      { u: img(5), c: '佈置', g: '抓周・2026 年 12 月' }, { u: img(1), c: '佈置', g: '抓周・2026 年 11 月' }, { u: img(2), c: '活動', g: '抓周・2026 年 11 月' },
    ]);
    const d = EOS.menuData(db);
    expect(d.items[0].ph).toBe(img(5));
    expect(JSON.stringify(d)).not.toMatch(/王家|李家|陳家|氣球|e1|e2/);
    // 自己挑：照挑的順序、去掉重複和不能公開的；不放：沒有
    expect(EOS.menuWorks(db, { ...t, menu: { works: 'pick', wpick: ['e1:p2', 'e3:p7', 'e1:p2', 'x:y', 'e2:p5'] } }).map((p) => p.u)).toEqual([img(2), img(5)]);
    expect(EOS.menuWorks(db, { ...t, menu: { works: 'off' } })).toEqual([]);
    // 自己挑的封面優先；縮圖不重複放封面
    const own = EOS.menuData({ templates: [{ ...t, menu: { ...t.menu, photo: 'https://cdn.example.com/cover.jpg' } }], events });
    expect(own.items[0].ph).toBe('https://cdn.example.com/cover.jpg');
    const html = VIEW.menuHtml(own);
    expect(html).toMatch(/看作品集（3 張）/);
    expect(html.match(/data-folio="t1"/g)).toHaveLength(4);
    expect(VIEW.menuHtml(d).match(/data-folio="t1"/g)).toHaveLength(3);
  });

  test('作品集連結：打開 folio/ 是同一份照片（依年月分區）和這個方案', async () => {
    const t = {
      id: 't1', name: '經典抓周', type: '抓周', hours: 3, menu: { pub: true, price: 8800, inc: '抓周道具\n主持人' },
    };
    const d = EOS.menuData({ settings: { company: '小日子活動企劃', phone: '04-1234' }, templates: [t], events: works() });
    const url = await VIEW.menuFolioUrl(d, d.items[0], '../folio/');
    expect(url).toMatch(/^\.\.\/folio\/#d=[zj][A-Za-z0-9_-]+$/);
    const f = await VIEW.folioDecode(url.split('#d=')[1]);
    expect(f).toMatchObject({
      v: 2, co: '小日子活動企劃', t: '經典抓周 作品集', sb: '抓周・3 小時', ph: '04-1234',
    });
    expect(f.s.map((x) => [x.n, x.it.length])).toEqual([['抓周・2026 年 12 月', 1], ['抓周・2026 年 11 月', 2]]);
    expect(f.s[0].it[0]).toEqual({ i: '5'.padStart(32, 'a'), c: '佈置' });
    expect(f.pk).toEqual([{ n: '經典抓周', d: '抓周道具、主持人', p: 8800 }]);
    expect(VIEW.folioHtml(f)).toMatch(/A1[\s\S]*B2/);
  });

  test('不用登入就能看；不給成本、不給沒勾的方案', async () => {
    expect((await putT({
      id: 'tp-1',
      name: '抓周經典',
      type: '抓周',
      hours: 3,
      desc: '內部說明',
      fin: { quote: [{ name: 'x', price: 1 }], costs: [{ name: '氣球', amount: 777 }] },
      menu: {
        pub: true, name: '經典抓周', price: 8800, inc: '抓周道具 12 樣\n主持人', add: '攝影 6000', desc: '給客人看的介紹',
      },
    })).status).toBe(200);
    expect((await putT({ id: 'tp-2', name: '內部方案', menu: { pub: false, price: 1234 } })).status).toBe(200);
    const r = await api.get(`${base}/api/menu`);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toMatch(/max-age=60/);
    expect(r.data.co).toBe('小日子活動企劃');
    expect(r.data.items).toHaveLength(1);
    expect(r.data.items[0]).toMatchObject({
      n: '經典抓周', p: 8800, ty: '抓周', dur: '3 小時', desc: '給客人看的介紹', inc: ['抓周道具 12 樣', '主持人'],
    });
    expect(JSON.stringify(r.data)).not.toMatch(/777|氣球|內部|1234|costs/);
  });

  test('公開價目表帶作品照片，但不帶活動名稱、客人、照片說明', async () => {
    const put = (rec) => api.put(`${base}/api/rec/events/${rec.id}`, { rec }, auth(owner));
    expect((await put({
      id: 'ev-w1', type: '抓周', title: '王家小寶 抓周', date: '2026-11-08', clientId: 'c-x', consent: 'public', photos: [{ id: 'pw1', url: img(11), kind: '佈置', cap: '王家小寶的氣球' }],
    })).status).toBe(200);
    expect((await put({
      id: 'ev-w2', type: '抓周', title: '陳家 抓周', date: '2026-11-09', consent: 'private', photos: [{ id: 'pw2', url: img(12), kind: '佈置' }],
    })).status).toBe(200);
    const r = await api.get(`${base}/api/menu`);
    expect(r.data.items[0].w).toEqual([{ u: img(11), c: '佈置', g: '抓周・2026 年 11 月' }]);
    expect(r.data.items[0].ph).toBe(img(11));
    expect(JSON.stringify(r.data)).not.toMatch(/王家|陳家|c-x|ev-w|pw1/);
    // 改成不放
    const tp = (await api.get(`${base}/api/data`, auth(owner))).data.data.templates.find((t) => t.id === 'tp-1');
    expect((await putT({ ...tp, menu: { ...tp.menu, works: 'off' } })).status).toBe(200);
    const r2 = await api.get(`${base}/api/menu`);
    expect(r2.data.items[0].w).toEqual([]);
    expect(r2.data.items[0].ph).toBe('');
  });
});
