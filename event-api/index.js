/* 活動企劃營運系統（/event-os）的伺服器：全公司共用一份資料，每個人用「名字＋PIN」登入，權限在這裡判斷。
 *   GET    /config        → 開通了沒、公司名稱、登入名單（只有名字和職稱）
 *   POST   /setup         → 第一次開通（公司名稱、負責人名字、PIN，可選擇加入示範資料）；之後一律 409
 *   POST   /login         → {sid, pin} → token（30 天）
 *   GET    /data          → 我看得到的全部資料（看不到金額的人拿不到 fin，看不到個資的人拿不到別人的 priv）
 *   PUT    /rec/:col/:id  → 新增或修改一筆（rev 不一樣＝別人剛改過 → 409 並附上最新版本）
 *   DELETE /rec/:col/:id  → 刪除一筆
 *   POST   /stock         → 庫存加減 {moves:[{sid, delta}]}（活動扣消耗品、進貨、盤點），一次做完
 *   POST   /photo         → 上傳一張照片（瀏覽器先縮好的 JPEG），回傳網址；有 Vercel Blob 就放 Blob，沒有就放資料庫
 *   GET    /img/:id       → 放在資料庫的照片
 *   POST   /scan          → 拍照自動填入：{mode:'buy'|'count', image:'data:image/jpeg;base64,…'} → AI 讀收據／數架上的物資，
 *                            回傳 {from, date, items:[{sid, name, qty, unitCost}]}（只是幫忙填，存不存由人決定）
 *   POST   /pin           → 改自己的 PIN；POST /staff-pin → 負責人／行政會計幫同事設 PIN（同事要重新登入）
 *   GET    /backup、POST /restore、POST /demo → 只有負責人：備份、還原、載入或清除示範資料
 * 規則（權限、金額、清洗）在 event-os/js/core.js，瀏覽器的單機模式跑的是同一份。
 * Env: KV_REST_API_URL + KV_REST_API_TOKEN（或 UPSTASH_REDIS_REST_URL/TOKEN，跟餐飲系統同一個資料庫，key 都以 eos: 開頭）；
 *      EVENT_AUTH_SECRET（≥32 字元；沒有就用 MOM_AUTH_SECRET，再沒有就自動產生一組存在資料庫）；
 *      EVENT_SETUP_KEY（選填：開通碼，避免別人搶先開通）；
 *      EVENT_BLOB_READ_WRITE_TOKEN 或 BLOB_READ_WRITE_TOKEN（選填：照片放 Vercel Blob；沒有就存在資料庫）；
 *      OPENAI_COMPLETION_API_KEY 或 OPENAI_API_KEY（選填：拍照自動填入；跟 LINE bot 用同一組 AI 設定）。 */
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { storeFromEnv, databaseEnvNames } from '../mom-api/store.js';
import {
  hashPassword, verifyPassword, makeSigner, ipBucket, safeEqual, DUMMY_HASH, cleanText,
} from '../mom-api/auth.js';

const META = 'eos:meta';
const SETTINGS = 'eos:settings';
const AUTH = 'eos:auth';
const LOCK = 'eos:lock';
const col = (c) => `eos:c:${c}`;
const TTL = 30 * 86400;
const PIN = /^\d{4,8}$/;
const COLS = ['clients', 'events', 'vendors', 'supplies', 'purchases', 'templates', 'staff', 'schedule'];
const MAX_RECORDS = 5000; // 每個資料表最多幾筆（避免被灌爆）

// 跟瀏覽器同一份規則，在隔離的 context 裡執行
export function loadCore(dir = path.join(process.cwd(), 'event-os', 'js')) {
  const ctx = vm.createContext({ console });
  ['core.js', 'seed.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  return ctx.EOS;
}

class HttpError extends Error {
  constructor(status, message, data) { super(message); this.status = status; this.data = data; }
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// 從 vm 拿回來的物件換成一般物件（JSON 來回一次）
const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

// 拍照自動填入用的 AI：跟 LINE bot 同一組設定（看圖用 OPENAI_VISION_MODEL）；用到才載入
async function defaultVision({ prompt, image }) {
  const { createChatCompletion } = await import('../services/openai.js');
  const r = await createChatCompletion({
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] }],
    maxTokens: 1500,
    temperature: 0,
    timeout: 45000,
  });
  return String((((r && r.data && r.data.choices) || [])[0] || {}).message?.content || '');
}

// AI 回來的文字 → 乾淨的品項（物資編號一定要是真的、數字一定要合理）
export function parseScan(text, supplies, mode) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new HttpError(502, '看不懂這張照片，請拍清楚一點，或直接手動填');
  let x;
  try { x = JSON.parse(s.slice(a, b + 1)); } catch (e) { throw new HttpError(502, '看不懂這張照片，請拍清楚一點，或直接手動填'); }
  const ids = new Set(supplies.map((r) => r.id));
  const n = (v, max) => { const v2 = Number(v); return Number.isFinite(v2) && v2 >= 0 && v2 <= max ? Math.round(v2 * 100) / 100 : 0; };
  const txt = (v, max) => cleanText(String(v == null ? '' : v), max);
  const items = (Array.isArray(x && x.items) ? x.items : []).slice(0, 60).map((it) => ({
    sid: it && ids.has(String(it.sid)) ? String(it.sid) : null,
    name: txt(it && it.name, 80),
    qty: n(it && it.qty, 1e6),
    ...(mode === 'buy' ? { unitCost: n(it && it.unitCost, 1e7) } : {}),
  })).filter((it) => it.qty > 0 && (it.sid || it.name));
  return {
    from: mode === 'buy' ? txt(x && x.from, 80) : '',
    date: mode === 'buy' && /^\d{4}-\d{2}-\d{2}$/.test(String(x && x.date)) ? x.date : '',
    items,
  };
}

export function scanPrompt(mode, supplies) {
  const list = JSON.stringify(supplies.map((r) => ({
    id: r.id, name: r.name, unit: r.unit, cat: r.cat,
  })));
  if (mode === 'buy') {
    return `你是活動企劃公司的倉管助手。照片是一張進貨的收據、發票或網購訂單截圖。
請讀出每一個買到的品項，盡量對應到我們的物資清單（用物資的 id）。
我們的物資清單：${list}
規則：
- 數量換成我們物資的單位（例如收據寫 2 包、每包 50 個，物資單位是「個」，就寫 100）。
- unitCost 是換算後每一個單位的價錢（新台幣，可以有小數）；看不出來就寫 0。
- 對不到清單的品項，sid 寫 null，name 寫收據上的品名。
- 運費、折扣、發票資訊、合計不要當成品項。看不清楚的不要猜。
只回傳一個 JSON，不要任何其他文字：
{"from":"店家名稱","date":"YYYY-MM-DD（看不到就空字串）","items":[{"sid":"物資 id 或 null","name":"品名","qty":數量,"unitCost":單價}]}`;
  }
  return `你是活動企劃公司的倉管助手。照片是倉庫或架上的物資，要拿來盤點。
請數出照片裡看得到的每一種物資有幾個（用我們物資的單位），並對應到物資清單（用物資的 id）。
我們的物資清單：${list}
規則：
- 整包、整盒沒拆的，如果包裝上看得到入數，就換算成物資的單位。
- 對不到清單的，sid 寫 null，name 寫你看到的東西。
- 看不清楚、數不出來的不要猜，直接不要列。
只回傳一個 JSON，不要任何其他文字：
{"items":[{"sid":"物資 id 或 null","name":"品名","qty":數量}]}`;
}

export function createEventRouter({
  store = storeFromEnv(), env = process.env, now = () => Date.now(), EOS = loadCore(), putBlob, vision,
} = {}) {
  const router = express.Router();
  const aiOn = !!(vision || env.OPENAI_COMPLETION_API_KEY || env.OPENAI_API_KEY);
  const see = vision || defaultVision;
  const prodLike = env.NODE_ENV === 'production' || !!env.VERCEL;
  const noDb = prodLike && store.kind === 'memory';
  const blobToken = env.EVENT_BLOB_READ_WRITE_TOKEN || env.BLOB_READ_WRITE_TOKEN || '';
  const strong = (s) => (s && s.length >= 32 ? s : '');
  let signer = null;
  async function tokens() {
    if (signer) return signer;
    let secret = strong(env.EVENT_AUTH_SECRET) || strong(env.MOM_AUTH_SECRET);
    if (!secret) {
      secret = await store.getJson('eos:secret');
      if (!secret) {
        if (await store.claimOnce('eos:secret-init', 30)) await store.setJson('eos:secret', crypto.randomBytes(32).toString('hex'));
        else await wait(300);
        secret = await store.getJson('eos:secret');
      }
      if (!secret) throw new HttpError(503, '伺服器忙線中，請再試一次');
    }
    signer = makeSigner(secret);
    return signer;
  }
  const bucket = (req) => {
    const ip = (env.VERCEL && req.get('x-real-ip')) || (req.socket && req.socket.remoteAddress) || req.ip || '';
    return crypto.createHash('sha256').update(`eos:${ipBucket(ip)}`).digest('hex').slice(0, 20);
  };
  async function limit(key, max, windowSec) {
    if ((await store.hit(`eos:rl:${key}`, windowSec, now())) > max) throw new HttpError(429, '嘗試太多次，請稍後再試');
  }
  async function locked(fn) {
    const claim = async (left) => {
      if (await store.claimOnce(LOCK, 10, now())) return true;
      if (!left) return false;
      await wait(120);
      return claim(left - 1);
    };
    if (!(await claim(25))) throw new HttpError(503, '大家同時在改，請再按一次');
    try { return await fn(); } finally { await store.clearFlag(LOCK); }
  }
  const pinOf = (v) => {
    const p = String(v == null ? '' : v);
    if (!PIN.test(p)) throw new HttpError(400, 'PIN 要 4–8 位數字');
    return p;
  };
  const all = async (c) => Object.values(await store.hgetAllJson(col(c)));
  const perms = async () => plain(EOS.normPerms(((await store.getJson(SETTINGS)) || {}).perms));

  // 登入的人：token 對、人還在、沒停用、PIN 沒被重設、公司沒被重新開通
  async function who(req) {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    const gone = () => { throw new HttpError(401, '請重新登入'); };
    if (!m) gone();
    const t = (await tokens()).verify(m[1]);
    if (!t) gone();
    const meta = await store.getJson(META);
    if (!meta || meta.epoch !== t.c) gone();
    const [s, a] = await Promise.all([store.hgetJson(col('staff'), t.sid), store.hgetJson(AUTH, t.sid)]);
    if (!s || s.active === false || !a || (a.tv || 1) !== t.tv) gone();
    return {
      viewer: { id: s.id, name: s.name, role: s.role }, staff: s, auth: a, meta, perms: await perms(),
    };
  }
  const issue = async (sid, tv, meta) => (await tokens()).issue({ sid, tv, c: meta.epoch }, TTL);

  /* ---------- 中介層 ---------- */
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const small = express.json({ limit: '20kb' });
  const rec = express.json({ limit: '600kb' });
  const big = express.json({ limit: '8mb' });
  const photo = express.raw({ type: () => true, limit: '4mb' });
  const scanBody = express.json({ limit: '4mb' });
  router.use((req, res, next) => {
    if (req.path === '/photo') return photo(req, res, next);
    if (req.path === '/scan') return scanBody(req, res, next);
    if (req.path === '/restore') return big(req, res, next);
    if (req.path.startsWith('/rec/') || req.path === '/stock') return rec(req, res, next);
    return small(req, res, next);
  });
  router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    res.status(err && err.type === 'entity.too.large' ? 413 : 400).json({ error: err && err.type === 'entity.too.large' ? '資料太大了' : '資料格式不對' });
  });
  const h = (fn) => (req, res) => fn(req, res).catch((e) => {
    if (e instanceof HttpError) { res.status(e.status).json({ error: e.message, ...(e.data || {}) }); return; }
    if (env.NODE_ENV !== 'test') console.error('[event-api]', e);
    res.status(500).json({ error: '伺服器出了點問題，請再試一次' });
  });
  router.use((req, res, next) => {
    // seen：伺服器看到的資料庫相關設定「名稱」（不含值）；where：哪個 Vercel 專案、哪種環境、哪一次部署（重新部署就會變），都不是機密
    if (noDb) {
      const where = { project: env.VERCEL_PROJECT_PRODUCTION_URL || '', env: env.VERCEL_ENV || '', deployment: String(env.VERCEL_DEPLOYMENT_ID || '').slice(-8) };
      res.status(503).json({
        ok: false, error: 'no_database', seen: databaseEnvNames(env), ...where,
      });
      return;
    }
    next();
  });

  /* ---------- 開通、登入 ---------- */
  router.get('/config', h(async (req, res) => {
    const meta = await store.getJson(META);
    if (!meta) {
      res.json({
        ok: true, ready: false, setupKey: !!env.EVENT_SETUP_KEY, ai: aiOn,
      });
      return;
    }
    const staff = (await all('staff')).filter((s) => s.active !== false).map((s) => ({ id: s.id, name: s.name, title: s.title || EOS.roleOf(s.role).name }));
    res.json({
      ok: true, ready: true, company: meta.company, staff, photos: blobToken ? 'blob' : 'db', ai: aiOn,
    });
  }));

  async function writeDemo(ownerName) {
    const d = plain(EOS.demoData(now()));
    await Promise.all(COLS.filter((c) => d[c]).map((c) => {
      const entries = d[c].map((r) => {
        const x = { ...r, rev: 1, demo: true };
        if (c === 'staff' && r.id === 'st-owner') { x.name = ownerName; delete x.demo; }
        return [r.id, x];
      });
      return store.hsetManyJson(col(c), entries);
    }));
  }

  router.post('/setup', h(async (req, res) => {
    await limit(`setup:${bucket(req)}`, 10, 3600);
    const b = req.body || {};
    if (env.EVENT_SETUP_KEY && !safeEqual(b.key || '', env.EVENT_SETUP_KEY)) throw new HttpError(403, '開通碼不對');
    const pin = pinOf(b.pin);
    const company = cleanText(b.company, 40) || '活動企劃公司';
    const name = cleanText(b.name, 20);
    if (!name) throw new HttpError(400, '請填負責人的名字');
    const hash = await hashPassword(pin);
    const meta = await locked(async () => {
      if (await store.getJson(META)) throw new HttpError(409, '已經開通過了，請直接登入');
      const m = { company, epoch: crypto.randomBytes(6).toString('hex'), createdAt: now() };
      await store.setJson(SETTINGS, { ...plain(EOS.defaultSettings(company)), rev: 1 });
      await store.hsetManyJson(col('supplies'), plain(EOS.seedSupplies()).map((s) => [s.id, { ...s, rev: 1 }]));
      await store.hsetManyJson(col('templates'), plain(EOS.seedTemplates()).map((t) => [t.id, { ...t, rev: 1 }]));
      if (b.demo) await writeDemo(name);
      else {
        await store.hsetJson(col('staff'), 'st-owner', {
          id: 'st-owner', name, title: '負責人', dept: '經營管理', role: 'owner', empType: '正職', active: true, skills: [], avail: [], priv: {}, rev: 1, createdAt: now(),
        });
      }
      await store.hsetJson(AUTH, 'st-owner', { hash, tv: 1 });
      await store.setJson(META, m);
      return m;
    });
    res.status(201).json({ ok: true, token: await issue('st-owner', 1, meta), me: 'st-owner' });
  }));

  router.post('/login', h(async (req, res) => {
    const b = req.body || {};
    const sid = String(b.sid || '').slice(0, 40);
    await limit(`login:${bucket(req)}`, 30, 900);
    await limit(`login-sid:${sid}`, 10, 900);
    const meta = await store.getJson(META);
    if (!meta) throw new HttpError(409, '還沒開通');
    const [s, a] = await Promise.all([store.hgetJson(col('staff'), sid), store.hgetJson(AUTH, sid)]);
    const ok = await verifyPassword(String(b.pin || ''), (a && a.hash) || DUMMY_HASH);
    if (!s || !a || !ok) throw new HttpError(401, a || !s ? '名字或 PIN 不對' : '這位同事還沒有設定 PIN，請負責人到「員工資料」幫他設定');
    if (s.active === false) throw new HttpError(403, '這個帳號已經停用');
    res.json({ ok: true, token: await issue(sid, a.tv || 1, meta), me: sid });
  }));

  router.post('/pin', h(async (req, res) => {
    const a = await who(req);
    const b = req.body || {};
    await limit(`pin:${a.viewer.id}`, 10, 900);
    if (!(await verifyPassword(String(b.old || ''), a.auth.hash))) throw new HttpError(403, '原本的 PIN 不對');
    const pin = pinOf(b.pin);
    const tv = (a.auth.tv || 1) + 1;
    await store.hsetJson(AUTH, a.viewer.id, { hash: await hashPassword(pin), tv });
    res.json({ ok: true, token: await issue(a.viewer.id, tv, a.meta) });
  }));

  router.post('/staff-pin', h(async (req, res) => {
    const a = await who(req);
    const b = req.body || {};
    if (!EOS.can(a.perms, a.viewer, 'staff', 2) || !EOS.seesPriv(a.perms, a.viewer)) throw new HttpError(403, '只有負責人或行政會計可以幫同事設定 PIN');
    const s = await store.hgetJson(col('staff'), String(b.id || ''));
    if (!s) throw new HttpError(404, '找不到這位同事');
    if (s.role === 'owner' && a.viewer.role !== 'owner') throw new HttpError(403, '負責人的 PIN 只有負責人自己能改');
    const pin = pinOf(b.pin);
    const old = await store.hgetJson(AUTH, s.id);
    await store.hsetJson(AUTH, s.id, { hash: await hashPassword(pin), tv: ((old && old.tv) || 0) + 1 });
    res.json({ ok: true });
  }));

  /* ---------- 讀資料 ---------- */
  async function view(a) {
    const data = {};
    await Promise.all(COLS.map(async (c) => {
      data[c] = EOS.canRead(a.perms, a.viewer, c) ? plain((await all(c)).map((r) => EOS.redact(c, r, a.perms, a.viewer))) : [];
    }));
    data.settings = plain(EOS.redact('settings', await store.getJson(SETTINGS), a.perms, a.viewer));
    return data;
  }
  router.get('/data', h(async (req, res) => {
    const a = await who(req);
    res.json({
      ok: true, data: await view(a), me: a.viewer, perms: a.perms, company: a.meta.company,
    });
  }));

  /* ---------- 寫資料 ---------- */
  const okCol = (c) => COLS.includes(c) || c === 'settings';
  router.put('/rec/:col/:id', h(async (req, res) => {
    const a = await who(req);
    const c = req.params.col;
    const id = c === 'settings' ? 'main' : req.params.id;
    if (!okCol(c) || !EOS.ID.test(id)) throw new HttpError(404, '找不到');
    if (!EOS.canWrite(a.perms, a.viewer, c, id)) throw new HttpError(403, '你沒有修改這裡的權限');
    const incoming = (req.body && req.body.rec) || {};
    if (typeof incoming !== 'object' || Array.isArray(incoming)) throw new HttpError(400, '資料格式不對');
    await limit(`w:${a.viewer.id}`, 600, 600);
    const saved = await locked(async () => {
      const old = c === 'settings' ? await store.getJson(SETTINGS) : await store.hgetJson(col(c), id);
      if (old && incoming.rev !== undefined && incoming.rev !== old.rev) {
        throw new HttpError(409, '剛剛有同事改過這筆資料', { current: plain(EOS.redact(c, old, a.perms, a.viewer)) });
      }
      if (!old && c !== 'settings' && (await store.hlen(col(c))) >= MAX_RECORDS) throw new HttpError(413, '資料太多了，請先整理舊資料');
      const merged = plain(EOS.mergeWrite(c, old, EOS.clean(c, incoming, id), a.perms, a.viewer));
      if (c === 'staff' && old && old.role === 'owner' && merged.active === false) throw new HttpError(400, '負責人不能停用');
      merged.rev = ((old && old.rev) || 0) + 1;
      merged.updatedAt = now(); merged.updatedBy = a.viewer.id;
      merged.createdAt = (old && old.createdAt) || now();
      if (c === 'settings') {
        await store.setJson(SETTINGS, merged);
        if (merged.company) await store.setJson(META, { ...a.meta, company: String(merged.company).slice(0, 40) });
      } else await store.hsetJson(col(c), id, merged);
      return merged;
    });
    const p = c === 'settings' ? await perms() : a.perms;
    res.json({ ok: true, rec: plain(EOS.redact(c, saved, p, a.viewer)) });
  }));

  router.delete('/rec/:col/:id', h(async (req, res) => {
    const a = await who(req);
    const c = req.params.col;
    const { id } = req.params;
    if (!COLS.includes(c) || !EOS.ID.test(id)) throw new HttpError(404, '找不到');
    if (!EOS.can(a.perms, a.viewer, EOS.COLS[c], 2)) throw new HttpError(403, '你沒有刪除的權限');
    if (!EOS.canDelete(a.perms, a.viewer, c)) throw new HttpError(403, '這筆有金額或個資，請負責人或會計刪除');
    if (c === 'staff') {
      const s = await store.hgetJson(col('staff'), id);
      if (id === a.viewer.id) throw new HttpError(400, '不能刪除自己');
      if (s && s.role === 'owner') throw new HttpError(400, '負責人不能刪除');
      await store.hdel(AUTH, id);
    }
    await store.hdel(col(c), id);
    res.json({ ok: true });
  }));

  router.post('/stock', h(async (req, res) => {
    const a = await who(req);
    if (!EOS.can(a.perms, a.viewer, 'supplies', 2) && !EOS.can(a.perms, a.viewer, 'events', 2)) throw new HttpError(403, '你沒有調整庫存的權限');
    const moves = Array.isArray(req.body && req.body.moves) ? req.body.moves.slice(0, 300) : [];
    const out = await locked(async () => {
      const ids = [...new Set(moves.map((m) => String(m.sid || '')).filter((s) => EOS.ID.test(s)))];
      const list = await store.hmgetJson(col('supplies'), ids);
      const map = new Map();
      list.forEach((s) => { if (s) map.set(s.id, s); });
      moves.forEach((m) => {
        const s = map.get(String(m.sid));
        const d = Number(m.delta);
        if (!s || !Number.isFinite(d) || Math.abs(d) > 1e6) return;
        s.stock = Math.round((Number(s.stock || 0) + d) * 100) / 100;
      });
      const changed = [...map.values()].map((s) => ({
        ...s, rev: (s.rev || 0) + 1, updatedAt: now(), updatedBy: a.viewer.id,
      }));
      await store.hsetManyJson(col('supplies'), changed.map((s) => [s.id, s]));
      return changed;
    });
    res.json({ ok: true, supplies: plain(out.map((s) => EOS.redact('supplies', s, a.perms, a.viewer))) });
  }));

  /* ---------- 照片 ---------- */
  const imageType = (buf) => {
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
    return '';
  };
  router.post('/photo', h(async (req, res) => {
    const a = await who(req);
    if (!EOS.can(a.perms, a.viewer, 'events', 2) && !EOS.can(a.perms, a.viewer, 'gallery', 2)) throw new HttpError(403, '你沒有上傳照片的權限');
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const type = imageType(buf);
    if (!type) throw new HttpError(400, '只能上傳 JPEG、PNG 或 WebP 照片');
    await limit(`photo:${a.viewer.id}`, 300, 3600);
    const id = crypto.randomBytes(16).toString('hex');
    const ext = type.split('/')[1].replace('jpeg', 'jpg');
    let url;
    if (blobToken || putBlob) {
      const put = putBlob || (await import('@vercel/blob')).put;
      ({ url } = await put(`event-os/${id}.${ext}`, buf, { access: 'public', contentType: type, token: blobToken }));
    } else {
      if (buf.length > 1.5e6) throw new HttpError(413, '照片太大了（沒有接 Vercel Blob 時一張最多 1.5MB）');
      await store.setJson(`eos:img:${id}`, { type, b64: buf.toString('base64') });
      url = `/event-os/api/img/${id}`;
    }
    res.status(201).json({ ok: true, url });
  }));
  /* ---------- 拍照自動填入（收據進貨、架上盤點） ---------- */
  router.post('/scan', h(async (req, res) => {
    const a = await who(req);
    const mode = req.body && req.body.mode === 'count' ? 'count' : 'buy';
    if (!EOS.can(a.perms, a.viewer, 'supplies', 2)) throw new HttpError(403, '你沒有調整庫存的權限');
    if (mode === 'buy' && !EOS.seesMoney(a.perms, a.viewer)) throw new HttpError(403, '你看不到金額，不能登記進貨');
    if (!aiOn) throw new HttpError(503, '還沒設定 AI 金鑰，先手動填就好');
    const image = String((req.body && req.body.image) || '');
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image);
    if (!m || m[2].length < 100) throw new HttpError(400, '只能用 JPEG、PNG 或 WebP 照片');
    if (!imageType(Buffer.from(m[2].slice(0, 64), 'base64'))) throw new HttpError(400, '只能用 JPEG、PNG 或 WebP 照片');
    await limit(`scan:${a.viewer.id}`, 60, 3600);
    const supplies = (await all('supplies')).slice(0, 400);
    let text;
    try {
      text = await see({ prompt: scanPrompt(mode, supplies), image, mode });
    } catch (e) {
      if (env.NODE_ENV !== 'test') console.error('[event-api] scan', e && e.message);
      throw new HttpError(502, 'AI 現在讀不了照片，請稍後再試，或直接手動填');
    }
    res.json({ ok: true, mode, ...parseScan(text, supplies, mode) });
  }));

  router.get('/img/:id', h(async (req, res) => {
    if (!/^[a-f0-9]{32}$/.test(req.params.id)) throw new HttpError(404, '找不到');
    const img = await store.getJson(`eos:img:${req.params.id}`);
    if (!img) throw new HttpError(404, '找不到');
    res.set('Content-Type', img.type);
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(Buffer.from(img.b64, 'base64'));
  }));

  /* ---------- 只有負責人：備份、還原、示範資料 ---------- */
  const ownerOnly = (a) => { if (a.viewer.role !== 'owner') throw new HttpError(403, '只有負責人可以做這件事'); };
  router.get('/backup', h(async (req, res) => {
    const a = await who(req);
    ownerOnly(a);
    const data = { version: 1, exportedAt: now(), company: a.meta.company };
    await Promise.all(COLS.map(async (c) => { data[c] = await all(c); }));
    data.settings = await store.getJson(SETTINGS);
    res.json({ ok: true, data });
  }));
  // 一次寫太多，Upstash 會拒絕（單一請求有大小上限）：每批約 300KB 以內，依序寫
  async function writeBatches(key, entries, max = 300000) {
    const batches = [];
    let cur = []; let size = 0;
    entries.forEach((e) => {
      const n = e[0].length + JSON.stringify(e[1]).length;
      if (cur.length && size + n > max) { batches.push(cur); cur = []; size = 0; }
      cur.push(e); size += n;
    });
    if (cur.length) batches.push(cur);
    await batches.reduce((p, b) => p.then(() => store.hsetManyJson(key, b)), Promise.resolve());
  }
  router.post('/restore', h(async (req, res) => {
    const a = await who(req);
    ownerOnly(a);
    const d = (req.body && req.body.data) || {};
    if (!d.settings || !Array.isArray(d.events)) throw new HttpError(400, '這不是這個系統的備份檔');
    await locked(async () => {
      await Promise.all(COLS.map(async (c) => {
        const list = (Array.isArray(d[c]) ? d[c] : []).slice(0, MAX_RECORDS).filter((r) => r && EOS.ID.test(String(r.id || '')));
        await store.del(col(c));
        await writeBatches(col(c), list.map((r) => [r.id, { ...plain(EOS.clean(c, r, r.id)), rev: (r.rev || 0) + 1 }]));
      }));
      // 還原完一定還有我（負責人）
      if (!(await store.hgetJson(col('staff'), a.viewer.id))) await store.hsetJson(col('staff'), a.viewer.id, { ...a.staff, role: 'owner', active: true });
      await store.setJson(SETTINGS, { ...plain(EOS.clean('settings', d.settings, 'main')), rev: 1 });
    });
    res.json({ ok: true });
  }));
  router.post('/demo', h(async (req, res) => {
    const a = await who(req);
    ownerOnly(a);
    const action = req.body && req.body.action;
    await locked(async () => {
      if (action === 'clear') {
        await Promise.all(COLS.map(async (c) => {
          const list = (await all(c)).filter((r) => r.demo && !(c === 'staff' && (r.id === a.viewer.id || r.role === 'owner')));
          await Promise.all(list.map((r) => store.hdel(col(c), r.id)));
          if (c === 'staff') await Promise.all(list.map((r) => store.hdel(AUTH, r.id)));
        }));
      } else if (action === 'load') {
        const d = plain(EOS.demoData(now()));
        await Promise.all(COLS.filter((c) => d[c]).map(async (c) => {
          const have = await store.hgetAllJson(col(c));
          const add = d[c].filter((r) => !have[r.id]).map((r) => [r.id, { ...r, rev: 1, demo: true }]);
          await store.hsetManyJson(col(c), add);
        }));
      } else throw new HttpError(400, '不知道要做什麼');
    });
    res.json({ ok: true });
  }));

  return router;
}
