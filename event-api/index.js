/* 活動企劃營運系統（/event-os）的伺服器：全公司共用一份資料，每個人用「名字＋PIN」登入，權限在這裡判斷。
 *   GET    /config        → 開通了沒、公司名稱、登入名單（只有名字和職稱）
 *   POST   /setup         → 第一次開通（公司名稱、負責人名字、PIN，可選擇加入示範資料）；之後一律 409
 *   POST   /login         → {sid, pin} → token（30 天）
 *   GET    /data          → 我看得到的全部資料（看不到金額的人拿不到 fin，看不到個資的人拿不到別人的 priv）
 *   PUT    /rec/:col/:id  → 新增或修改一筆（rev 不一樣＝別人剛改過 → 409 並附上最新版本）
 *   DELETE /rec/:col/:id  → 刪除一筆
 *   POST   /stock         → 庫存加減 {moves:[{sid, delta}]}（活動扣消耗品、進貨、盤點），一次做完
 *   POST   /photo         → 上傳一張照片（瀏覽器先縮好的 JPEG），回傳網址；有 Vercel Blob 就放 Blob（Blob 暫時不能用就改放資料庫），沒有就放資料庫
 *   GET    /img/:id       → 放在資料庫的照片
 *   POST   /scan          → 拍照自動填入：{mode:'buy'|'count', image:'data:image/jpeg;base64,…'} → AI 讀收據／數架上的物資，
 *                            回傳 {from, date, items:[{sid, name, qty, unitCost}]}（只是幫忙填，存不存由人決定）
 *   POST   /pin           → 改自己的 PIN；POST /staff-pin → 負責人／行政會計幫同事設 PIN（同事要重新登入）
 *   GET    /start         → 首頁「開始使用清單」：我的 PIN 是不是太好猜、有沒有訂閱行事曆
 *   GET    /cal           → 我的行事曆訂閱連結；POST /cal {mode:''|'renew'|'off', scope:'mine'|'all', tasks} 開啟／換新／關閉
 *   GET    /cal/<token>.ics → 手機行事曆來抓（不用登入，連結就是鑰匙）：活動、預約、行程（可選跟期工作），照這個人的權限
 *   GET    /backup、POST /restore、POST /demo → 只有負責人：備份、還原、載入或清除示範資料
 *   POST   /invite        → 負責人／行政會計：產生邀請連結 {role, name} → {token}（7 天、只能用一次；邀請負責人只有負責人能做）；
 *                            {mode:'link', id} 再拿一次同一個邀請的連結；{mode:'off', id} 取消
 *   GET    /invites       → 還沒用的邀請
 *   POST   /join/load     → 不用登入：{t} → 公司名稱、角色；邀請負責人時附上目前的公司資料
 *   POST   /join          → 不用登入：{t, name, phone, email, line, nick, title, pin, co?} → 建立帳號並登入；
 *                            邀請負責人時 co（公司名稱、統一編號、電話、地址）會更新公司資料
 * 問卷（客人自己填需求單）：
 *   POST   /qlink         → 能改活動的人：產生這場活動的問卷連結 {id, mode:''|'renew'|'off', kind:'form'|'survey'} → {token}；renew 換新連結（舊的失效）、off 停用
 *                            kind 'form' 是活動前的需求問卷，'survey' 是活動後的滿意度問卷（活動那天以後才能傳），
 *                            'sign' 是報價單與合約的線上確認（要看得到金額的人才能傳；要有報價項目）
 *   POST   /q/load        → 不用登入：{t} → 題目和已經填的答案（只有這一場的問卷，沒有金額）；合約連結回傳報價項目、金額、條款
 *   POST   /q/save        → 不用登入：{t, answers} → 只收這份問卷有的題目、照題目類型整理，記下客人填的時間；
 *                            合約連結是 {t, name, agree:true, ver}：記下客人姓名、時間、確認的是哪一版內容（之後內容改過系統會提醒）
 *   GET    /menu          → 不用登入：方案價目表（活動範本勾「放上價目表」的方案，只有名稱、價格、內容，加上同類型、客人同意公開的作品照片）
 * 總資料庫（匯入的原始檔案；只有看得到金額和個資、而且有「總資料庫」權限的人）：
 *   POST   /sources            → 匯入一個檔案：原檔內容（表格／文字）存起來不能改，裡面的資料自動分類，加進客戶、廠商、物資、員工、活動、行程
 *   GET    /sources/:id        → 原檔內容＋每一筆資料分到哪裡
 *   POST   /source-file/:id/:n → 上傳原始檔案（第 n 段，每段最多 3MB；只能上傳一次，之後不能改）
 *   GET    /source-file/:id/:n → 下載原始檔案（第 n 段）
 *   DELETE /sources/:id        → 刪掉檔案：從它新增、之後沒改過也沒被用到的資料一起移除，補上去的欄位清回空白，其他保留並回報
 *   POST   /extract            → AI 讀文件文字或照片，整理成上面六種資料（給 /sources 用）
 * 規則（權限、金額、清洗）在 event-os/js/core.js，瀏覽器的單機模式跑的是同一份。
 * Env: KV_REST_API_URL + KV_REST_API_TOKEN（或 UPSTASH_REDIS_REST_URL/TOKEN，跟餐飲系統同一個資料庫，key 都以 eos: 開頭）；
 *      EVENT_AUTH_SECRET（≥32 字元；沒有就用 MOM_AUTH_SECRET，再沒有就自動產生一組存在資料庫）；
 *      EVENT_SETUP_KEY（選填：開通碼，避免別人搶先開通）；
 *      EVENT_BLOB_READ_WRITE_TOKEN 或 BLOB_READ_WRITE_TOKEN（選填：照片放 Vercel Blob；沒有就存在資料庫）；
 *      OPENAI_COMPLETION_API_KEY 或 OPENAI_API_KEY（選填：拍照自動填入、總資料庫讀文件和照片；跟 LINE bot 用同一組 AI 設定）。 */
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import zlib from 'zlib';
import { storeFromEnv, databaseEnvNames } from '../mom-api/store.js';
import {
  hashPassword, verifyPassword, makeSigner, ipBucket, safeEqual, DUMMY_HASH, cleanText,
} from '../mom-api/auth.js';
import { buildIcs } from './ics.js';

const META = 'eos:meta';
const SETTINGS = 'eos:settings';
const AUTH = 'eos:auth';
const LOCK = 'eos:lock';
const col = (c) => `eos:c:${c}`;
const TTL = 30 * 86400;
// 營運總彙整（guide/ 的網頁）有成本和價格，要登入才看得到：用登入的 token 換一張只能看總彙整的通行證，
// 放在 HttpOnly cookie（網頁程式讀不到，也不能拿去呼叫 API）
const GUIDE_COOKIE = 'eos_guide';
const GUIDE_PATH = '/event-os/guide';
const GUIDE_TTL = 12 * 3600;
// 給客人填的問卷連結 30 天有效
const FORM_TTL = 30 * 86400;
const GUIDE_PAGE = /^\/(?:[a-z0-9-]+\.html)?$/i;
// 營運總彙整沒登入時的頁面
const GUIDE_GATE = `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>營運總彙整｜請先登入</title>
<style>body{margin:0;font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif;background:#f3f0e9;color:#2b2a27;display:grid;place-items:center;min-height:100vh}
main{max-width:420px;padding:32px 28px;background:#fffdf8;border:1px solid #ded7c9;border-radius:6px;margin:16px}h1{font-size:22px;margin:0 0 12px;letter-spacing:.08em}
p{line-height:1.8;margin:0 0 18px;color:#5b574f}a{display:inline-block;background:#2e4c6d;color:#fff;text-decoration:none;padding:10px 20px;border-radius:4px}</style></head>
<body><main><h1>營運總彙整</h1><p id="msg">確認登入中…</p><a href="/event-os/">到活動系統登入</a></main>
<script>
(async () => {
  const msg = document.getElementById('msg');
  const token = localStorage.getItem('eos:token');
  // 一分鐘內最多自動換兩次（瀏覽器不收 cookie 時才不會一直重新整理）
  let tries = { n: 0, at: 0 };
  try { tries = JSON.parse(sessionStorage.getItem('eos:guide-try')) || tries; } catch (e) { /* 舊格式 */ }
  if (Date.now() - tries.at > 60000) tries = { n: 0, at: Date.now() };
  if (token && tries.n < 2) {
    sessionStorage.setItem('eos:guide-try', JSON.stringify({ n: tries.n + 1, at: tries.at }));
    try {
      const r = await fetch('/event-os/api/guide-pass', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      if (r.ok) { location.reload(); return; }
    } catch (e) { /* 沒網路 */ }
  }
  msg.textContent = '這裡是公司內部的資料，要先登入活動系統才看得到。登入後回到這一頁重新整理就好。';
})();
</script></body></html>
`;
const PIN = /^\d{4,8}$/;
const COLS = ['clients', 'events', 'vendors', 'supplies', 'purchases', 'templates', 'staff', 'schedule'];
const MAX_RECORDS = 5000; // 每個資料表最多幾筆（避免被灌爆）
// 總資料庫：檔案清單（hash，不在 COLS 裡，一般的 PUT/DELETE 碰不到）、每個檔案的原檔內容、分到哪裡、原始檔案
const SOURCES = 'eos:sources';
const srcItems = (id) => `eos:srci:${id}`;
const srcBody = (id, n) => `eos:srcb:${id}:${n}`;
const srcFile = (id, part, n) => `eos:srcf:${id}:${part}:${n}`;
const SRC_ID = /^src[a-f0-9]{16}$/;
const MAX_SOURCES = 300;
const BODY_CHUNK = 90000; // 字元（中文一個字 3 bytes），每個 key 約 270KB 以內
const FILE_CHUNK = 192 * 1024; // bytes，base64 後約 256KB
const FILE_PART = 3 * 1024 * 1024; // 一次上傳最多 3MB（Vercel 一個請求 4.5MB 以內）
const FILE_PARTS = 4; // 原始檔案最多 12MB
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'text/plain', 'text/csv', 'text/markdown', 'application/json', 'application/zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-excel', 'application/msword'];

// 跟瀏覽器同一份規則，在隔離的 context 裡執行
export function loadCore(dir = path.join(process.cwd(), 'event-os', 'js')) {
  const ctx = vm.createContext({ console });
  ['core.js', 'seed.js', 'library.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  return ctx.EOS;
}

class HttpError extends Error {
  constructor(status, message, data) { super(message); this.status = status; this.data = data; }
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// 從 vm 拿回來的物件換成一般物件（JSON 來回一次）
const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

// 拍照自動填入用的 AI：跟 LINE bot 同一組設定（看圖用 OPENAI_VISION_MODEL）；用到才載入
// 沒有 image 就只送文字（總資料庫讀文件用）
async function defaultVision({ prompt, image, maxTokens = 1500 }) {
  const { createChatCompletion } = await import('../services/openai.js');
  const content = image ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] : prompt;
  const r = await createChatCompletion({
    messages: [{ role: 'user', content }],
    maxTokens,
    temperature: 0,
    timeout: 50000,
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
  store = storeFromEnv(), env = process.env, now = () => Date.now(), EOS = loadCore(), putBlob, vision, bkPart = 250000,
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
  // PIN 太好猜（0000、1234、1111…）：首頁的「開始使用清單」會提醒改掉。不擋，只提醒。
  // 結果記在 eos:pinw（跟著 PIN 的雜湊走：PIN 一改，舊的結果自動作廢）
  const PINW = 'eos:pinw';
  const COMMON_PINS = ['1122', '1212', '2580', '0852', '1314', '5201314', '1314520', '520520', '112233', '121212', '123123', '147258', '147369', '159753'];
  const weakPin = (pin) => {
    const p = String(pin);
    const d = Array.from(p).map(Number);
    const step = d.slice(1).map((x, i) => x - d[i]);
    return /^(\d)\1+$/.test(p) || step.every((x) => x === 1) || step.every((x) => x === -1) || COMMON_PINS.includes(p);
  };
  const pinPrint = (hash) => crypto.createHash('sha256').update(String(hash)).digest('hex').slice(0, 16);
  const notePin = (sid, hash, pin) => store.hsetJson(PINW, sid, { f: pinPrint(hash), weak: weakPin(pin) });
  // 這次上線之前設的 PIN 不知道是什麼：拿最常見的幾組試一次（一組約 0.1 秒），結果記起來，以後不用再試
  const TRY_PINS = ['0000', '1234', '1111', '123456', '000000', '8888', '6666', '5678'];
  async function pinIsWeak(sid, auth) {
    const c = await store.hgetJson(PINW, sid);
    if (c && c.f === pinPrint(auth.hash)) return !!c.weak;
    const weak = await TRY_PINS.reduce((p, pin) => p.then((hit) => hit || verifyPassword(pin, auth.hash)), Promise.resolve(false));
    await store.hsetJson(PINW, sid, { f: pinPrint(auth.hash), weak });
    return weak;
  }
  const all = async (c) => Object.values(await store.hgetAllJson(col(c)));
  const perms = async () => plain(EOS.normPerms(((await store.getJson(SETTINGS)) || {}).perms));

  // 登入的人：token 對、人還在、沒停用、PIN 沒被重設、公司沒被重新開通。
  // use：一般登入是 ''；看總彙整的通行證是 'guide'（兩種不能互換）
  async function viewerOf(token, use) {
    const gone = () => { throw new HttpError(401, '請重新登入'); };
    if (!token) gone();
    const t = (await tokens()).verify(token);
    if (!t || (t.u || '') !== use) gone();
    const meta = await store.getJson(META);
    if (!meta || meta.epoch !== t.c) gone();
    const [s, a] = await Promise.all([store.hgetJson(col('staff'), t.sid), store.hgetJson(AUTH, t.sid)]);
    if (!s || s.active === false || !a || (a.tv || 1) !== t.tv) gone();
    return {
      viewer: { id: s.id, name: s.name, role: s.role }, staff: s, auth: a, meta, perms: await perms(),
    };
  }
  async function who(req) {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    return viewerOf(m && m[1], '');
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
    if (req.path === '/photo' || (req.method === 'POST' && req.path.startsWith('/source-file/'))) return photo(req, res, next);
    if (req.path === '/scan' || req.path === '/sources' || req.path === '/extract') return scanBody(req, res, next);
    if (req.path === '/restore') return big(req, res, next);
    if (req.path.startsWith('/rec/') || req.path === '/stock' || req.path === '/icon') return rec(req, res, next);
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
    // 登入名單固定順序：真的同事在前（負責人先、開通的那位最前面），範例同事最後
    const rank = (s) => [s.demo ? 1 : 0, Math.max(0, EOS.ROLES.findIndex((r) => r.k === s.role)), s.id === 'st-owner' ? 0 : 1];
    const byRank = (x, y) => {
      const [p, q] = [rank(x), rank(y)];
      return p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || String(x.name || '').localeCompare(String(y.name || ''), 'zh-Hant');
    };
    const staff = (await all('staff')).filter((s) => s.active !== false).sort(byRank).map((s) => ({
      id: s.id, name: s.name, title: s.title || EOS.roleOf(s.role).name, ...(s.demo ? { demo: true } : {}),
    }));
    const icon = await store.getJson('eos:icon:key');
    res.json({
      ok: true, ready: true, company: meta.company, staff, photos: blobToken ? 'blob' : 'db', ai: aiOn, icon: icon ? { key: icon.key, v: icon.v } : null,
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
      await notePin('st-owner', hash, pin);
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
    await notePin(sid, a.hash, b.pin);
    res.json({ ok: true, token: await issue(sid, a.tv || 1, meta), me: sid });
  }));

  router.post('/pin', h(async (req, res) => {
    const a = await who(req);
    const b = req.body || {};
    await limit(`pin:${a.viewer.id}`, 10, 900);
    if (!(await verifyPassword(String(b.old || ''), a.auth.hash))) throw new HttpError(403, '原本的 PIN 不對');
    const pin = pinOf(b.pin);
    const tv = (a.auth.tv || 1) + 1;
    const hash = await hashPassword(pin);
    await store.hsetJson(AUTH, a.viewer.id, { hash, tv });
    await notePin(a.viewer.id, hash, pin);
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
    const hash = await hashPassword(pin);
    await store.hsetJson(AUTH, s.id, { hash, tv: ((old && old.tv) || 0) + 1 });
    await notePin(s.id, hash, pin);
    res.json({ ok: true });
  }));

  /* ---------- 邀請連結：新同事（也可以是另一位負責人）自己註冊 ---------- */
  // 負責人或行政會計產生；7 天內有效、只能用一次、可以取消。角色在產生連結時決定，註冊的人改不了。
  // 邀請負責人的連結：註冊時可以一起填公司資料（公司名稱、統一編號、電話、地址）。
  // 連結裡的 token：{ i: 邀請編號, k: 這張邀請的鑰匙, c: 這次開通的代號, u: 'invite' }
  const INVITES = 'eos:invites';
  const INVITE_TTL = 7 * 86400;
  const INVITE_MAX = 30;
  const DAY = 86400 * 1000;
  const canInvite = (a) => EOS.can(a.perms, a.viewer, 'staff', 2) && EOS.seesPriv(a.perms, a.viewer);
  const inviteView = (v) => ({
    id: v.id, role: v.role, name: v.name || '', by: v.by || '', at: v.at, exp: v.exp, used: v.used || 0, usedBy: v.usedBy || '',
  });
  router.get('/invites', h(async (req, res) => {
    const a = await who(req);
    if (!canInvite(a)) throw new HttpError(403, '只有負責人或行政會計可以邀請同事');
    const t = now();
    const list = Object.values((await store.hgetAllJson(INVITES)) || {})
      .filter((v) => v && !v.used && v.exp > t && (v.role !== 'owner' || a.viewer.role === 'owner'))
      .sort((x, y) => y.at - x.at).map(inviteView);
    res.json({ ok: true, invites: list });
  }));
  router.post('/invite', h(async (req, res) => {
    const a = await who(req);
    if (!canInvite(a)) throw new HttpError(403, '只有負責人或行政會計可以邀請同事');
    const b = req.body || {};
    await limit(`invite:${a.viewer.id}`, 60, 3600);
    if (b.mode === 'off' || b.mode === 'link') {
      const id = String(b.id || '');
      const v = EOS.ID.test(id) ? await store.hgetJson(INVITES, id) : null;
      if (!v) throw new HttpError(404, '找不到這個邀請');
      if (v.role === 'owner' && a.viewer.role !== 'owner') throw new HttpError(403, '負責人的邀請只有負責人能處理');
      if (b.mode === 'off') {
        await store.hdel(INVITES, id);
        res.json({ ok: true });
        return;
      }
      // 再拿一次連結（同一個邀請，到期日不變）
      if (v.used || v.exp <= now()) throw new HttpError(410, '這個邀請已經用過或過期了，請重新產生');
      const token = (await tokens()).issue({
        i: v.id, k: v.k, c: a.meta.epoch, u: 'invite',
      }, Math.max(60, Math.ceil((v.exp - now()) / 1000)));
      res.json({ ok: true, token, invite: inviteView(v) });
      return;
    }
    const role = String(b.role || '');
    if (!EOS.ROLES.some((r) => r.k === role)) throw new HttpError(400, '請選他的角色');
    if (role === 'owner' && a.viewer.role !== 'owner') throw new HttpError(403, '只有負責人可以邀請另一位負責人');
    const t = now();
    const v = await locked(async () => {
      const old = Object.values((await store.hgetAllJson(INVITES)) || {});
      // 用過、過期超過 30 天的邀請清掉
      await Promise.all(old.filter((x) => x && ((x.used && x.used < t - 30 * DAY) || (!x.used && x.exp < t - 30 * DAY))).map((x) => store.hdel(INVITES, x.id)));
      if (old.filter((x) => x && !x.used && x.exp > t).length >= INVITE_MAX) throw new HttpError(400, `還沒用的邀請已經有 ${INVITE_MAX} 個，請先取消一些`);
      const x = {
        id: EOS.uid('iv'), k: crypto.randomBytes(9).toString('base64url'), role, name: cleanText(b.name, 20), by: a.viewer.id, at: t, exp: t + INVITE_TTL * 1000,
      };
      await store.hsetJson(INVITES, x.id, x);
      return x;
    });
    const token = (await tokens()).issue({
      i: v.id, k: v.k, c: a.meta.epoch, u: 'invite',
    }, INVITE_TTL);
    res.json({ ok: true, token, invite: inviteView(v) });
  }));
  // 被邀請的人（還沒有帳號）：用連結裡的 token 找到邀請
  async function inviteOf(req) {
    const token = String((req.body && req.body.t) || '');
    const gone = () => { throw new HttpError(404, '這個邀請連結無效，請跟負責人要一次新的連結'); };
    if (!token || token.length > 600) gone();
    const t = (await tokens()).verify(token);
    if (!t || t.u !== 'invite' || !EOS.ID.test(String(t.i || ''))) gone();
    const meta = await store.getJson(META);
    if (!meta || meta.epoch !== t.c) gone();
    const v = await store.hgetJson(INVITES, t.i);
    if (!v || !safeEqual(v.k || '', String(t.k || ''))) gone();
    if (v.used) throw new HttpError(410, '這個邀請連結已經用過了，請到登入頁選您的名字、輸入 PIN 登入');
    if (v.exp <= now()) throw new HttpError(410, '這個邀請連結過期了，請跟負責人要一次新的連結');
    return { v, meta };
  }
  const companyOf = async (meta) => {
    const st = (await store.getJson(SETTINGS)) || {};
    return {
      company: st.company || meta.company || '', taxId: st.taxId || '', phone: st.phone || '', address: st.address || '',
    };
  };
  router.post('/join/load', h(async (req, res) => {
    await limit(`join:${bucket(req)}`, 120, 3600);
    const { v, meta } = await inviteOf(req);
    res.json({
      ok: true, company: meta.company || '', role: v.role, roleName: EOS.roleOf(v.role).name, name: v.name || '', exp: v.exp, co: v.role === 'owner' ? await companyOf(meta) : null,
    });
  }));
  router.post('/join', h(async (req, res) => {
    await limit(`join:${bucket(req)}`, 120, 3600);
    await limit(`join-save:${bucket(req)}`, 20, 3600);
    const b = req.body || {};
    const name = cleanText(b.name, 20);
    if (!name) throw new HttpError(400, '請填您的名字');
    const phone = cleanText(b.phone, 20);
    if (!/^[\d+\-()# ]{8,20}$/.test(phone)) throw new HttpError(400, '請填手機號碼');
    const email = cleanText(b.email, 80);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Email 的格式不對');
    const pin = pinOf(b.pin);
    const hash = await hashPassword(pin);
    const c = b.co && typeof b.co === 'object' ? b.co : null;
    const co = c ? {
      company: cleanText(c.company, 40), taxId: cleanText(c.taxId, 20).replace(/\s/g, ''), phone: cleanText(c.phone, 30), address: cleanText(c.address, 100),
    } : null;
    if (co && co.taxId && !/^\d{8}$/.test(co.taxId)) throw new HttpError(400, '統一編號是 8 位數字');
    const out = await locked(async () => {
      const { v, meta } = await inviteOf(req);
      const owner = v.role === 'owner';
      if (owner && co && !co.company) throw new HttpError(400, '請填公司名稱');
      const staff = await all('staff');
      if (staff.some((s) => s.active !== false && s.name === name)) throw new HttpError(409, '已經有同名的同事了，請加上姓氏或英文名，登入時比較好分辨');
      if (staff.length >= MAX_RECORDS) throw new HttpError(413, '資料太多了，請先整理舊資料');
      const id = EOS.uid('st');
      const row = plain(EOS.clean('staff', {
        name,
        nick: cleanText(b.nick, 20),
        title: cleanText(b.title, 20) || (owner ? '負責人' : ''),
        dept: owner ? '經營管理' : '',
        role: v.role,
        empType: '正職',
        hireDate: EOS.today(now()),
        phone,
        email,
        line: cleanText(b.line, 40),
        active: true,
        skills: [],
        avail: [],
        priv: {},
      }, id));
      const t = now();
      await store.hsetJson(col('staff'), id, {
        ...row, role: v.role, rev: 1, createdAt: t, updatedAt: t, updatedBy: id, invitedBy: v.by || '',
      });
      await store.hsetJson(AUTH, id, { hash, tv: 1 });
      await notePin(id, hash, pin);
      await store.hsetJson(INVITES, v.id, { ...v, used: now(), usedBy: id });
      let m = meta;
      if (owner && co) {
        const st = (await store.getJson(SETTINGS)) || {};
        await store.setJson(SETTINGS, {
          ...st, ...co, rev: (st.rev || 0) + 1, updatedAt: now(), updatedBy: id,
        });
        m = { ...meta, company: co.company };
        await store.setJson(META, m);
      }
      return { id, meta: m };
    });
    res.status(201).json({ ok: true, token: await issue(out.id, 1, out.meta), me: out.id });
  }));

  /* ---------- 營運總彙整的通行證 ---------- */
  const https = (req) => req.secure || (req.get('x-forwarded-proto') || '').split(',')[0].trim() === 'https';
  const guideCookie = (req, value, maxAge) => `${GUIDE_COOKIE}=${value}; Path=${GUIDE_PATH}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${https(req) ? '; Secure' : ''}`;
  router.post('/guide-pass', h(async (req, res) => {
    const a = await who(req);
    const pass = (await tokens()).issue({
      sid: a.viewer.id, tv: a.auth.tv || 1, c: a.meta.epoch, u: 'guide',
    }, GUIDE_TTL);
    res.append('Set-Cookie', guideCookie(req, pass, GUIDE_TTL));
    res.json({ ok: true });
  }));
  // 登出：通行證一起清掉（不用登入也能清）
  router.post('/guide-pass/clear', (req, res) => {
    res.append('Set-Cookie', guideCookie(req, '', 0));
    res.json({ ok: true });
  });

  /* ---------- 問卷：傳連結給客人自己填（活動前的需求問卷、活動後的滿意度問卷） ---------- */
  // 連結裡的 token：{ e: 活動, k: 這場活動現在的問卷鑰匙, c: 這次開通的代號, u: 'form' 或 'survey' }，30 天。
  // 重新產生或停用連結就換掉鑰匙，舊連結立刻失效；拿到連結的人只看得到、改得到這一場的這份問卷（沒有金額、沒有其他活動）
  const LINKS = {
    form: {
      key: 'qk', open: (ev) => EOS.formOpen(ev), closed: '取消或結案的活動不能傳問卷', gone: '這場活動已經結束或取消，問卷關閉了',
    },
    survey: {
      key: 'sk', open: (ev) => EOS.surveyOpen(ev), closed: '活動那天以後才能傳滿意度問卷（取消的活動不行）', gone: '這場活動取消了，問卷關閉了',
    },
    sign: {
      key: 'gk', open: (ev) => EOS.signOpen(ev), closed: '要先有報價項目，而且活動沒取消、沒結案，才能傳合約', gone: '這場活動已經結束或取消，合約確認關閉了',
    },
  };
  router.post('/qlink', h(async (req, res) => {
    const a = await who(req);
    if (!EOS.can(a.perms, a.viewer, 'events', 2)) throw new HttpError(403, '你沒有修改活動的權限');
    const id = String((req.body && req.body.id) || '');
    const mode = ['renew', 'off'].includes(req.body && req.body.mode) ? req.body.mode : '';
    const kind = ['survey', 'sign'].includes(req.body && req.body.kind) ? req.body.kind : 'form';
    const L = LINKS[kind];
    if (kind === 'sign' && !EOS.seesMoney(a.perms, a.viewer)) throw new HttpError(403, '你看不到金額，不能傳報價單和合約');
    if (!EOS.ID.test(id)) throw new HttpError(404, '找不到這場活動');
    await limit(`qlink:${a.viewer.id}`, 120, 3600);
    const ev = await locked(async () => {
      const old = await store.hgetJson(col('events'), id);
      if (!old) throw new HttpError(404, '找不到這場活動');
      if (mode !== 'off' && !L.open(old)) throw new HttpError(400, L.closed);
      if (mode === '' && old[L.key]) return old; // 已經有連結就沿用（同一把鑰匙，期限重新算 30 天）
      if (mode === 'off' && !old[L.key]) return old;
      const next = {
        ...old, [L.key]: mode === 'off' ? '' : crypto.randomBytes(9).toString('base64url'), rev: (old.rev || 0) + 1, updatedAt: now(), updatedBy: a.viewer.id,
      };
      if (kind === 'survey' && mode !== 'off' && !old.surveySent) next.surveySent = now();
      await store.hsetJson(col('events'), id, next);
      return next;
    });
    const token = ev[L.key] ? (await tokens()).issue({
      e: id, k: ev[L.key], c: a.meta.epoch, u: kind,
    }, FORM_TTL) : '';
    res.json({ ok: true, token, rec: plain(EOS.redact('events', ev, a.perms, a.viewer)) });
  }));
  // 客人那邊（不用登入）：用連結裡的 token 找到那一場活動和是哪一份問卷
  async function formOf(req) {
    await limit(`q:${bucket(req)}`, 120, 3600);
    const token = String((req.body && req.body.t) || '');
    const gone = () => { throw new HttpError(404, '這個問卷連結已經失效，請跟我們要一次新的連結'); };
    if (!token || token.length > 600) gone();
    const t = (await tokens()).verify(token);
    if (!t || !LINKS[t.u] || !EOS.ID.test(String(t.e || ''))) gone();
    const L = LINKS[t.u];
    const meta = await store.getJson(META);
    if (!meta || meta.epoch !== t.c) gone();
    const ev = await store.hgetJson(col('events'), t.e);
    if (!ev || !ev[L.key] || !safeEqual(ev[L.key], String(t.k || ''))) gone();
    if (!L.open(ev)) throw new HttpError(410, L.gone);
    return {
      t, ev, meta, kind: t.u,
    };
  }
  // 客人的評論連結（設定裡填的，只收 https）
  async function reviewUrl() {
    const st = (await store.getJson(SETTINGS)) || {};
    const u = String(st.reviewUrl || '').trim();
    return /^https:\/\/[^\s"'<>]{4,500}$/.test(u) ? u : '';
  }
  // 報價單／合約的內容：在伺服器上照最新的報價、設定算（客人看到和確認的是同一份）
  async function contractOf(ev, meta) {
    const settings = (await store.getJson(SETTINGS)) || {};
    const client = ev.clientId && EOS.ID.test(ev.clientId) ? await store.hgetJson(col('clients'), ev.clientId) : null;
    const d = plain(EOS.contractData(ev, { settings, clients: client ? [client] : [] }));
    if (!d.co) d.co = meta.company || '';
    return { d, ver: EOS.contractVer(d) };
  }
  // 給客人看的：公司、活動名稱和日期、題目、已經填的答案（需求問卷不給內部用的題目）
  async function formView(ev, meta, kind) {
    if (kind === 'sign') {
      const { d, ver } = await contractOf(ev, meta);
      const sg = ev.sign && ev.sign.at ? { name: ev.sign.name || '', at: ev.sign.at, same: ev.sign.ver === ver } : null;
      return {
        kind, company: d.co, title: ev.title || '', date: ev.date || '', type: ev.type || '', contract: d, ver, sign: sg, fields: [], answers: {}, at: sg ? sg.at : 0,
      };
    }
    const survey = kind === 'survey';
    const def = plain(survey ? EOS.SURVEY : EOS.clientFormDef(ev));
    const src = (survey ? ev.survey : ev.form) || {};
    const answers = {};
    def.forEach((fd) => { if (src[fd.k] !== undefined) answers[fd.k] = src[fd.k]; });
    const fields = def.map((fd) => ({
      k: fd.k, label: fd.label, t: fd.t || 'text', opts: Array.isArray(fd.opts) ? fd.opts : [], req: !!fd.req, hint: fd.hint || '',
    }));
    return {
      kind, company: meta.company || '', title: ev.title || '', date: ev.date || '', type: ev.type || '', fields, answers, at: (survey ? ev.surveyAt : ev.formAt) || 0, review: survey ? await reviewUrl() : '',
    };
  }
  router.post('/q/load', h(async (req, res) => {
    const { ev, meta, kind } = await formOf(req);
    res.json({ ok: true, ...(await formView(ev, meta, kind)) });
  }));
  router.post('/q/save', h(async (req, res) => {
    const { t, meta, kind } = await formOf(req);
    const L = LINKS[kind];
    await limit(`qs:${t.e}`, 30, 3600);
    const saved = await locked(async () => {
      const old = await store.hgetJson(col('events'), t.e);
      if (!old || !old[L.key] || old[L.key] !== t.k || !L.open(old)) throw new HttpError(404, '這個問卷連結已經失效，請跟我們要一次新的連結');
      const base = {
        ...old, rev: (old.rev || 0) + 1, updatedAt: now(), updatedBy: 'client',
      };
      if (kind === 'sign') {
        const b = req.body || {};
        // eslint-disable-next-line no-control-regex -- 控制字元拿掉
        const name = String(b.name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
        if (!name) throw new HttpError(400, '請填您的姓名');
        if (b.agree !== true) throw new HttpError(400, '請勾選「我已閱讀並同意」');
        const { d, ver } = await contractOf(old, meta);
        if (b.ver && b.ver !== ver) throw new HttpError(409, '合約內容剛剛有更新，請重新整理後再確認一次');
        if (old.sign && old.sign.at && old.sign.ver === ver) return old; // 同一版已經確認過
        const prev = old.sign && old.sign.at ? {
          name: old.sign.name, at: old.sign.at, ver: old.sign.ver,
        } : null;
        const tasks = Array.isArray(old.tasks) ? old.tasks.map((x) => (x && x.title === '簽合約' && !x.done ? {
          ...x, done: true, by: 'client', doneAt: EOS.today(now()),
        } : x)) : old.tasks;
        const next = {
          ...base,
          sign: {
            name, at: now(), ver, total: d.r,
          },
          signDoc: d,
          signLog: [...(Array.isArray(old.signLog) ? old.signLog : []), ...(prev ? [prev] : [])].slice(-5),
          tasks,
          status: ['inquiry', 'quoted'].includes(old.status) ? 'signed' : old.status,
        };
        await store.hsetJson(col('events'), t.e, next);
        return next;
      }
      if (kind === 'survey') {
        const answers = plain(EOS.cleanAnswers(EOS.SURVEY, req.body && req.body.answers));
        const survey = { ...(old.survey || {}), ...answers };
        if (!survey.overall) throw new HttpError(400, '請先點星星，告訴我們整體滿不滿意');
        // 跟期裡的「客戶回饋」順便打勾
        const tasks = Array.isArray(old.tasks) ? old.tasks.map((x) => (x && x.title === '客戶回饋' && !x.done ? {
          ...x, done: true, by: 'client', doneAt: EOS.today(),
        } : x)) : old.tasks;
        const next = {
          ...base, survey, surveyAt: now(), tasks,
        };
        await store.hsetJson(col('events'), t.e, next);
        return next;
      }
      const answers = plain(EOS.cleanAnswers(EOS.clientFormDef(old), req.body && req.body.answers));
      const next = {
        ...base, form: { ...(old.form || {}), ...answers }, formAt: now(), formBy: 'client',
      };
      await store.hsetJson(col('events'), t.e, next);
      return next;
    });
    res.json({ ok: true, ...(await formView(saved, meta, kind)) });
  }));

  /* ---------- 讀資料 ---------- */
  async function view(a) {
    const data = {};
    await Promise.all(COLS.map(async (c) => {
      data[c] = EOS.canRead(a.perms, a.viewer, c) ? plain((await all(c)).map((r) => EOS.redact(c, r, a.perms, a.viewer))) : [];
    }));
    data.settings = plain(EOS.redact('settings', await store.getJson(SETTINGS), a.perms, a.viewer));
    if (EOS.can(a.perms, a.viewer, 'library')) data.sources = Object.values(await store.hgetAllJson(SOURCES)).sort((x, y) => y.at - x.at);
    return data;
  }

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
    let url = '';
    if (blobToken || putBlob) {
      // 照片放雲端照片空間（Vercel Blob）；萬一那邊暫時出問題，就先存在資料庫，照片不會傳不上去
      try {
        const put = putBlob || (await import('@vercel/blob')).put;
        ({ url } = await put(`event-os/${id}.${ext}`, buf, { access: 'public', contentType: type, token: blobToken }));
      } catch (e) {
        if (env.NODE_ENV !== 'test') console.error('[event-api] blob', e && e.message);
        url = '';
      }
    }
    if (!url) {
      if (buf.length > 1.5e6) throw new HttpError(413, '照片太大了（存在資料庫時一張最多 1.5MB）');
      await store.setJson(`eos:img:${id}`, { type, b64: buf.toString('base64') });
      url = `/event-os/api/img/${id}`;
    }
    res.status(201).json({ ok: true, url, where: url.startsWith('/') ? 'db' : 'blob' });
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

  // 方案價目表（給客人看的網頁用，不用登入）：只有勾「放上價目表」的方案的名稱、價格、內容
  router.get('/menu', h(async (req, res) => {
    await limit(`menu:${bucket(req)}`, 600, 3600);
    const settings = (await store.getJson(SETTINGS)) || {};
    const [templates, events] = await Promise.all([all('templates'), all('events')]);
    res.set('Cache-Control', 'public, max-age=60');
    // 活動只拿來挑作品照片（同類型、客人同意公開的佈置照和活動照），不會傳出活動名稱、客人資料
    res.json({ ok: true, ...plain(EOS.menuData({ settings, templates, events })) });
  }));

  router.get('/img/:id', h(async (req, res) => {
    if (!/^[a-f0-9]{32}$/.test(req.params.id)) throw new HttpError(404, '找不到');
    const img = await store.getJson(`eos:img:${req.params.id}`);
    if (!img) throw new HttpError(404, '找不到');
    res.set('Content-Type', img.type);
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(Buffer.from(img.b64, 'base64'));
  }));

  // 行事曆訂閱：eos:cal 記每個人的鑰匙（下面「行事曆訂閱」那段會用）
  const CAL = 'eos:cal';
  const CAL_TTL = 10 * 365 * 86400;
  /* ---------- 開始使用清單：首頁要知道的兩件事（我的 PIN 好不好猜、有沒有訂閱行事曆） ---------- */
  router.get('/start', h(async (req, res) => {
    const a = await who(req);
    await limit(`start:${a.viewer.id}`, 60, 3600);
    const [weak, cal] = await Promise.all([pinIsWeak(a.viewer.id, a.auth), store.hgetJson(CAL, a.viewer.id)]);
    res.json({ ok: true, weakPin: weak, cal: !!cal });
  }));

  /* ---------- 行事曆訂閱：每個人一條私人連結（.ics），手機行事曆訂閱後自己更新、自己提醒 ---------- */
  // eos:cal 記每個人的鑰匙 k（換新連結＝換鑰匙，舊連結馬上失效）、要放哪些東西；
  // 連結裡是簽過名的 token：{ s: 員工, k: 鑰匙, c: 這次開通的代號, u: 'cal' }。人停用、系統重新開通，連結就失效
  const calView = async (sid, c, meta) => ({
    scope: c.scope,
    tasks: !!c.tasks,
    at: c.at,
    token: (await tokens()).issue({
      s: sid, k: c.k, c: meta.epoch, u: 'cal',
    }, CAL_TTL),
  });
  router.get('/cal', h(async (req, res) => {
    const a = await who(req);
    const c = await store.hgetJson(CAL, a.viewer.id);
    res.json({ ok: true, cal: c ? await calView(a.viewer.id, c, a.meta) : null });
  }));
  router.post('/cal', h(async (req, res) => {
    const a = await who(req);
    const b = req.body || {};
    await limit(`calset:${a.viewer.id}`, 30, 3600);
    if (b.mode === 'off') {
      await store.hdel(CAL, a.viewer.id);
      res.json({ ok: true, cal: null });
      return;
    }
    const old = await store.hgetJson(CAL, a.viewer.id);
    const c = {
      k: b.mode === 'renew' || !old ? crypto.randomBytes(12).toString('base64url') : old.k,
      scope: ['all', 'mine'].includes(b.scope) ? b.scope : ((old && old.scope) || (['owner', 'admin'].includes(a.viewer.role) ? 'all' : 'mine')),
      tasks: typeof b.tasks === 'boolean' ? b.tasks : !!(old && old.tasks),
      at: b.mode === 'renew' || !old ? now() : old.at,
    };
    await store.hsetJson(CAL, a.viewer.id, c);
    res.json({ ok: true, cal: await calView(a.viewer.id, c, a.meta) });
  }));
  // 手機行事曆來抓的（不用登入，靠連結裡的 token）：只放這個人現在的權限看得到的東西
  router.get('/cal/:file', h(async (req, res) => {
    await limit(`cal:${bucket(req)}`, 600, 3600);
    const gone = () => { throw new HttpError(404, '這個行事曆連結已經失效，請到系統的「我的資料」重新拿一條'); };
    const m = /^([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\.ics$/.exec(req.params.file || '');
    const t = m ? (await tokens()).verify(m[1]) : null;
    if (!t || t.u !== 'cal' || typeof t.s !== 'string') gone();
    const meta = await store.getJson(META);
    if (!meta || meta.epoch !== t.c) gone();
    const [s, auth, c] = await Promise.all([store.hgetJson(col('staff'), t.s), store.hgetJson(AUTH, t.s), store.hgetJson(CAL, t.s)]);
    if (!s || s.active === false || !auth || !c || !safeEqual(String(c.k), String(t.k || ''))) gone();
    await limit(`cal-sid:${t.s}`, 240, 3600);
    const a = {
      viewer: { id: s.id, name: s.name, role: s.role }, staff: s, auth, meta, perms: await perms(),
    };
    const data = await view(a);
    const company = ((data.settings && data.settings.company) || meta.company || '活動').slice(0, 30);
    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0];
    const { ics } = buildIcs({
      data, me: s.id, scope: c.scope, tasks: c.tasks, base: `${proto}://${req.get('host')}/event-os/`, name: `${company}｜${s.name}`, now: now(),
    });
    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.set('Content-Disposition', 'inline; filename="calendar.ics"');
    res.set('Cache-Control', 'private, max-age=300');
    res.set('X-Robots-Tag', 'noindex');
    res.send(ics);
  }));

  /* ---------- 加到手機主畫面：App 名稱用公司名稱、圖示是公司印章 ---------- */
  // 圖示由負責人的瀏覽器畫好（用網頁字型畫公司名稱第一個字）傳上來；公司名稱改了會再畫一次
  const ICON = 'eos:icon';
  const ICON_SIZES = [180, 192, 512];
  const pngSize = (buf) => (buf.length > 24 ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : [0, 0]);
  router.get('/manifest', h(async (req, res) => {
    await limit(`mf:${bucket(req)}`, 600, 3600);
    const [meta, st, k] = await Promise.all([store.getJson(META), store.getJson(SETTINGS), store.getJson(`${ICON}:key`)]);
    const name = cleanText((st && st.company) || (meta && meta.company) || '', 40) || '活動企劃營運系統';
    const ic = (n, purpose) => ({
      src: `/event-os/api/icon/${n}.png?v=${k.v}`, sizes: `${n}x${n}`, type: 'image/png', purpose,
    });
    const icons = k ? [ic(192, 'any'), ic(512, 'any'), ic(512, 'maskable')] : [];
    res.set('Content-Type', 'application/manifest+json; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=300');
    res.send(JSON.stringify({
      name, short_name: name.slice(0, 12), start_url: '/event-os/', scope: '/event-os/', display: 'standalone', background_color: '#F5F2EB', theme_color: '#F5F2EB', lang: 'zh-Hant-TW', icons,
    }));
  }));
  router.get('/icon/:file', h(async (req, res) => {
    const m = /^(180|192|512)\.png$/.exec(String(req.params.file || ''));
    if (!m) throw new HttpError(404, '找不到');
    await limit(`ic:${bucket(req)}`, 600, 3600);
    const b64 = await store.getJson(`${ICON}:${m[1]}`);
    if (typeof b64 !== 'string') throw new HttpError(404, '還沒有圖示');
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(b64, 'base64'));
  }));
  router.post('/icon', h(async (req, res) => {
    const a = await who(req);
    if (a.viewer.role !== 'owner') throw new HttpError(403, '只有負責人可以換圖示');
    await limit(`icon:${a.viewer.id}`, 20, 3600);
    const b = req.body || {};
    const key = cleanText(b.key, 40);
    if (!key) throw new HttpError(400, '圖示格式不對');
    const pngs = ICON_SIZES.map((n) => {
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String((b.png || {})[n] || ''));
      const buf = m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0);
      const [w, hh] = pngSize(buf);
      if (imageType(buf) !== 'image/png' || w !== n || hh !== n || buf.length > 300000) throw new HttpError(400, '圖示格式不對');
      return [n, m[1]];
    });
    await Promise.all(pngs.map(([n, b64]) => store.setJson(`${ICON}:${n}`, b64)));
    const k = { key, v: crypto.randomBytes(4).toString('hex'), at: now() };
    await store.setJson(`${ICON}:key`, k);
    res.json({ ok: true, icon: { key: k.key, v: k.v } });
  }));

  /* ---------- 只有負責人：備份、還原、示範資料 ---------- */
  const ownerOnly = (a) => { if (a.viewer.role !== 'owner') throw new HttpError(403, '只有負責人可以做這件事'); };
  async function backupData(meta) {
    const data = { version: 1, exportedAt: now(), company: meta.company };
    await Promise.all(COLS.map(async (c) => { data[c] = await all(c); }));
    data.settings = await store.getJson(SETTINGS);
    return data;
  }
  router.get('/backup', h(async (req, res) => {
    const a = await who(req);
    ownerOnly(a);
    res.json({ ok: true, data: await backupData(a.meta) });
  }));

  /* ---------- 自動備份：每天第一次有人打開系統時存一份，留 30 天；還原、清除示範資料前也先存一份 ---------- */
  // 存在同一個資料庫：eos:bk 是清單，內容壓縮後放 eos:bk:<編號>:<第幾段>（太大就分段，Upstash 單次寫入有上限）
  const BK = 'eos:bk';
  const BK_DAYS = 30;
  const BK_MAX = 60;
  const BK_PART = bkPart; // 測試可以調小，確定分段存也讀得回來
  const BK_ID = /^\d{4}-\d{2}-\d{2}(?:-[a-z]+(?:-[a-z]+)?-[a-f0-9]{6})?$/;
  const twDay = (t) => new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const bkList = async () => Object.values((await store.hgetAllJson(BK)) || {}).filter((x) => x && x.id).sort((x, y) => y.at - x.at);
  const bkParts = (x) => Array.from({ length: Math.max(1, x.parts || 1) }, (_, i) => `${BK}:${x.id}:${i}`);
  async function saveBackup(meta, kind, by = '') {
    const t = now();
    const day = twDay(t);
    const id = kind === 'auto' ? day : `${day}-${kind}-${crypto.randomBytes(3).toString('hex')}`;
    const data = await backupData(meta);
    const json = JSON.stringify(data);
    const gz = zlib.gzipSync(Buffer.from(json)).toString('base64');
    const parts = Math.max(1, Math.ceil(gz.length / BK_PART));
    const ttl = (BK_DAYS + 5) * 86400; // 清單沒清到也會自己過期
    await Promise.all(Array.from({ length: parts }, (_, i) => store.setJson(`${BK}:${id}:${i}`, gz.slice(i * BK_PART, (i + 1) * BK_PART), ttl)));
    const info = {
      id, day, at: t, kind, by, parts, size: json.length, counts: Object.fromEntries(COLS.map((c) => [c, data[c].length])),
    };
    await store.hsetJson(BK, id, info);
    // 超過 30 天、或超過 60 份的舊備份清掉
    const cut = twDay(t - BK_DAYS * 86400 * 1000);
    const old = (await bkList()).filter((x, i) => x.day < cut || i >= BK_MAX);
    await Promise.all(old.map(async (x) => {
      await Promise.all(bkParts(x).map((k) => store.del(k)));
      await store.hdel(BK, x.id);
    }));
    return info;
  }
  // 每天第一次有人打開系統（讀資料）時存一份；同一天、同一台伺服器只檢查一次
  let bkDay = '';
  async function dailyBackup(meta) {
    const day = twDay(now());
    if (bkDay === day) return;
    try {
      if (!(await store.hgetJson(BK, day)) && (await store.claimOnce(`${BK}:claim:${day}`, 120, now()))) await saveBackup(meta, 'auto');
      bkDay = day;
    } catch (e) {
      if (env.NODE_ENV !== 'test') console.error('[event-api] daily backup', e && e.message);
    }
  }
  const bkView = (x) => ({
    id: x.id, at: x.at, kind: x.kind, by: x.by || '', size: x.size, counts: x.counts || {},
  });
  router.get('/backups', h(async (req, res) => {
    const a = await who(req);
    ownerOnly(a);
    res.json({ ok: true, keep: BK_DAYS, backups: (await bkList()).map(bkView) });
  }));
  router.post('/backups', h(async (req, res) => {
    const a = await who(req);
    ownerOnly(a);
    await limit(`bk:${a.viewer.id}`, 20, 3600);
    res.status(201).json({ ok: true, backup: bkView(await saveBackup(a.meta, 'manual', a.viewer.id)) });
  }));
  router.get('/backups/:id', h(async (req, res) => {
    const a = await who(req);
    ownerOnly(a);
    const id = String(req.params.id || '');
    const x = BK_ID.test(id) ? await store.hgetJson(BK, id) : null;
    if (!x) throw new HttpError(404, '找不到這份備份');
    const parts = await Promise.all(bkParts(x).map((k) => store.getJson(k)));
    if (parts.some((p) => typeof p !== 'string')) throw new HttpError(410, '這份備份已經過期了');
    const data = JSON.parse(zlib.gunzipSync(Buffer.from(parts.join(''), 'base64')).toString('utf8'));
    res.json({ ok: true, backup: bkView(x), data });
  }));
  // 讀全部資料（登入後打開系統）：順便做每天的自動備份
  router.get('/data', h(async (req, res) => {
    const a = await who(req);
    await dailyBackup(a.meta);
    res.json({
      ok: true, data: await view(a), me: a.viewer, perms: a.perms, company: a.meta.company,
    });
  }));
  // 一次寫太多，Upstash 會拒絕（單一請求有大小上限）：每批約 300KB 以內，依序寫
  async function writeBatches(key, entries, max = 300000) {
    const batches = [];
    let cur = []; let size = 0;
    entries.forEach((e) => {
      const n = Buffer.byteLength(e[0]) + Buffer.byteLength(JSON.stringify(e[1]));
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
    // 還原前先把現在的資料存一份：還原錯了也救得回來
    await saveBackup(a.meta, 'before-restore', a.viewer.id);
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
    // 清除示範資料前先存一份（萬一清錯也救得回來）
    if (action === 'clear') await saveBackup(a.meta, 'before-demo', a.viewer.id);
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

  /* ---------- 總資料庫 ---------- */
  const L = EOS.LIB;
  const LIB_COLS = [...L.LIB_COLS];
  const libOnly = (a, lv = 1) => {
    if (!EOS.can(a.perms, a.viewer, 'library', lv)) throw new HttpError(403, lv > 1 ? '你沒有匯入資料的權限' : '你沒有看總資料庫的權限');
  };
  const okType = (t) => (FILE_TYPES.includes(String(t)) ? String(t) : 'application/octet-stream');
  const txt = (v, n) => cleanText(String(v == null ? '' : v), n);
  // AI 讀出來的資料：只留字串、數字（給 fromFlat 再整理一次）
  function aiInput(ai) {
    const out = {};
    if (!ai || typeof ai !== 'object') return out;
    LIB_COLS.forEach((c) => {
      const rows = Array.isArray(ai[c]) ? ai[c].slice(0, 1000) : [];
      out[c] = rows.map((r) => {
        const f = r && typeof r === 'object' && r.flat && typeof r.flat === 'object' ? r.flat : r;
        const flat = {};
        if (!f || typeof f !== 'object') return null;
        Object.keys(f).slice(0, 40).forEach((k) => {
          const v = f[k];
          if (/^[A-Za-z]{1,20}$/.test(k) && (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)))) flat[k] = typeof v === 'string' ? v.slice(0, 3000) : v;
        });
        return Object.keys(flat).length ? { flat } : null;
      }).filter(Boolean);
    });
    return out;
  }
  const loadLib = async () => {
    const db = {};
    await Promise.all([...LIB_COLS, 'templates', 'purchases'].map(async (c) => { db[c] = await all(c); }));
    return db;
  };
  const nameOf = (c, r) => (r ? String(r.name || r.title || r.id) : '');

  router.post('/sources', h(async (req, res) => {
    const a = await who(req);
    libOnly(a, 2);
    await limit(`src:${a.viewer.id}`, 200, 3600);
    const b = req.body || {};
    const name = txt(b.name, 120) || '未命名檔案';
    const original = plain(L.cleanOriginal(b.original));
    const body = JSON.stringify(original);
    if (Buffer.byteLength(body) > 3.3e6) throw new HttpError(413, '這個檔案的內容太多了，請拆成幾個小檔案再匯入');
    const { input, report } = plain(L.sheetsToInput(original.sheets, name));
    const fromAi = aiInput(b.ai);
    LIB_COLS.forEach((c) => { if (fromAi[c] && fromAi[c].length) input[c] = (input[c] || []).concat(fromAi[c]); });
    const id = `src${crypto.randomBytes(8).toString('hex')}`;
    const fileParts = Math.max(0, Math.min(FILE_PARTS, Math.floor(Number(b.fileParts) || 0)));
    const out = await locked(async () => {
      if ((await store.hlen(SOURCES)) >= MAX_SOURCES) throw new HttpError(413, `總資料庫最多 ${MAX_SOURCES} 個檔案，請先刪掉不要的`);
      const db = await loadLib();
      const t = now();
      const plan = plain(L.planImport(db, input, {
        srcId: id, today: EOS.today(t), can: (c) => EOS.canWrite(a.perms, a.viewer, c, ''),
      }));
      LIB_COLS.forEach((c) => {
        const n = plan.creates.filter((x) => x.col === c).length;
        if (n && db[c].length + n > MAX_RECORDS) throw new HttpError(413, `「${L.TARGETS[c].name}」的資料太多了（最多 ${MAX_RECORDS} 筆）`);
      });
      const items = []; const writes = {};
      const stats = {};
      const stat = (c, k) => { stats[c] = stats[c] || { new: 0, fill: 0, same: 0 }; stats[c][k] += 1; };
      const stamp = (r, rev) => ({
        ...r, rev, updatedAt: t, updatedBy: a.viewer.id, createdAt: r.createdAt || t,
      });
      plan.creates.forEach(({ col: c, rec: r }) => {
        const x = stamp(plain(EOS.mergeWrite(c, null, EOS.clean(c, { ...r, src: id }, r.id), a.perms, a.viewer)), 1);
        if (c === 'staff' && x.role === 'owner') x.role = 'part';
        (writes[c] = writes[c] || []).push([x.id, x]);
        items.push({
          c, id: x.id, a: 'new', rev: 1, n: nameOf(c, x).slice(0, 60),
        });
        stat(c, 'new');
      });
      plan.fills.forEach(({ col: c, id: rid, patch }) => {
        const old = db[c].find((r) => r.id === rid);
        if (!old) return;
        const next = plain(old);
        Object.entries(patch).forEach(([p, v]) => L.setPath(next, p, v));
        const x = stamp(plain(EOS.mergeWrite(c, old, EOS.clean(c, next, rid), a.perms, a.viewer)), (old.rev || 0) + 1);
        (writes[c] = writes[c] || []).push([rid, x]);
        items.push({
          c, id: rid, a: 'fill', rev: x.rev, f: Object.keys(patch), n: nameOf(c, x).slice(0, 60),
        });
        stat(c, 'fill');
      });
      plan.same.forEach(({ col: c, id: rid }) => {
        items.push({
          c, id: rid, a: 'same', n: nameOf(c, db[c].find((r) => r.id === rid)).slice(0, 60),
        });
        stat(c, 'same');
      });
      await Object.entries(writes).reduce((p, [c, list]) => p.then(() => writeBatches(col(c), list)), Promise.resolve());
      const chunks = [];
      for (let i = 0; i < body.length; i += BODY_CHUNK) chunks.push(body.slice(i, i + BODY_CHUNK));
      await chunks.reduce((p, part, i) => p.then(() => store.setJson(srcBody(id, i), part)), Promise.resolve());
      await store.setJson(srcItems(id), items);
      const meta = {
        id,
        name,
        type: okType(b.type),
        size: Math.max(0, Math.floor(Number(b.size) || 0)),
        kind: ['table', 'doc', 'pdf', 'image', 'text'].includes(b.kind) ? b.kind : 'text',
        at: t,
        by: a.viewer.id,
        byName: a.viewer.name,
        summary: txt((b.ai && b.ai.summary) || '', 200),
        report: report.slice(0, 40),
        stats,
        skipped: plan.skipped,
        denied: plan.denied,
        fileParts,
        fileSaved: [],
        bodyChunks: chunks.length,
        truncated: !!b.truncated,
        ai: !!b.ai,
      };
      await store.hsetJson(SOURCES, id, meta);
      return { meta, writes };
    });
    const recs = {};
    Object.entries(out.writes).forEach(([c, list]) => { recs[c] = plain(list.map(([, r]) => EOS.redact(c, r, a.perms, a.viewer))); });
    res.status(201).json({ ok: true, source: out.meta, recs });
  }));

  router.get('/sources/:id', h(async (req, res) => {
    const a = await who(req);
    libOnly(a, 1);
    const { id } = req.params;
    const meta = SRC_ID.test(id) ? await store.hgetJson(SOURCES, id) : null;
    if (!meta) throw new HttpError(404, '找不到這個檔案');
    const parts = await Promise.all(Array.from({ length: meta.bodyChunks || 0 }, (_, i) => store.getJson(srcBody(id, i))));
    let original = { sheets: [] };
    try { original = JSON.parse(parts.join('') || '{"sheets":[]}'); } catch (e) { original = { sheets: [], text: '（原檔內容讀不出來）' }; }
    res.json({
      ok: true, source: meta, original, items: (await store.getJson(srcItems(id))) || [],
    });
  }));

  router.post('/source-file/:id/:part', h(async (req, res) => {
    const a = await who(req);
    libOnly(a, 2);
    const { id } = req.params;
    const part = Number(req.params.part);
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!SRC_ID.test(id) || !Number.isInteger(part)) throw new HttpError(404, '找不到這個檔案');
    if (!buf.length || buf.length > FILE_PART) throw new HttpError(413, '一段最多 3MB');
    await locked(async () => {
      const meta = await store.hgetJson(SOURCES, id);
      if (!meta) throw new HttpError(404, '找不到這個檔案');
      // 原始檔案只能由匯入的人、在匯入後一小時內上傳一次，之後誰都不能改
      if (meta.by !== a.viewer.id || now() - meta.at > 3600e3 || part < 0 || part >= meta.fileParts || meta.fileSaved.includes(part)) throw new HttpError(409, '原始檔案已經存好了，不能再改');
      const n = Math.ceil(buf.length / FILE_CHUNK);
      await Array.from({ length: n }, (_, i) => i).reduce((p, i) => p.then(() => store.setJson(srcFile(id, part, i), buf.subarray(i * FILE_CHUNK, (i + 1) * FILE_CHUNK).toString('base64'))), Promise.resolve());
      meta.fileSaved = [...meta.fileSaved, part].sort((x, y) => x - y);
      meta.fileChunks = { ...(meta.fileChunks || {}), [part]: n };
      await store.hsetJson(SOURCES, id, meta);
    });
    res.status(201).json({ ok: true });
  }));

  router.get('/source-file/:id/:part', h(async (req, res) => {
    const a = await who(req);
    libOnly(a, 1);
    const { id } = req.params;
    const part = Number(req.params.part);
    const meta = SRC_ID.test(id) ? await store.hgetJson(SOURCES, id) : null;
    if (!meta || !meta.fileSaved.includes(part)) throw new HttpError(404, '這個檔案沒有存原始檔案');
    const n = (meta.fileChunks || {})[part] || 0;
    const list = await Promise.all(Array.from({ length: n }, (_, i) => store.getJson(srcFile(id, part, i))));
    if (list.some((x) => typeof x !== 'string')) throw new HttpError(404, '原始檔案不完整');
    res.set('Content-Type', okType(meta.type));
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', 'attachment');
    res.send(Buffer.concat(list.map((x) => Buffer.from(x, 'base64'))));
  }));

  router.delete('/sources/:id', h(async (req, res) => {
    const a = await who(req);
    libOnly(a, 2);
    const { id } = req.params;
    if (!SRC_ID.test(id)) throw new HttpError(404, '找不到這個檔案');
    const out = await locked(async () => {
      const meta = await store.hgetJson(SOURCES, id);
      if (!meta) throw new HttpError(404, '找不到這個檔案');
      const items = (await store.getJson(srcItems(id))) || [];
      const db = await loadLib();
      const plan = plain(L.planRemove(db, items));
      const kept = plan.kept.map((k) => ({ ...k, n: nameOf(k.c, db[k.c].find((r) => r.id === k.id)).slice(0, 60) }));
      let removed = 0; let cleared = 0;
      const t = now();
      await plan.deletes.reduce((p, d) => p.then(async () => {
        const r = db[d.c].find((x) => x.id === d.id);
        if (!EOS.canDelete(a.perms, a.viewer, d.c) || (d.c === 'staff' && (d.id === a.viewer.id || (r && r.role === 'owner')))) {
          kept.push({
            c: d.c, id: d.id, why: 'perm', n: nameOf(d.c, r).slice(0, 60),
          });
          return;
        }
        await store.hdel(col(d.c), d.id);
        if (d.c === 'staff') await store.hdel(AUTH, d.id);
        removed += 1;
      }), Promise.resolve());
      const unsets = plan.unsets.filter((u) => u.f.length && EOS.canWrite(a.perms, a.viewer, u.c, u.id)).map((u) => {
        const old = db[u.c].find((x) => x.id === u.id);
        const x = plain(L.unsetPaths(old, u.f));
        return [u.c, {
          ...x, rev: (old.rev || 0) + 1, updatedAt: t, updatedBy: a.viewer.id,
        }];
      });
      await unsets.reduce((p, [c, r]) => p.then(() => store.hsetJson(col(c), r.id, r)), Promise.resolve());
      cleared = unsets.length;
      await Promise.all(Array.from({ length: meta.bodyChunks || 0 }, (_, i) => store.del(srcBody(id, i))));
      await Promise.all((meta.fileSaved || []).flatMap((part) => Array.from({ length: (meta.fileChunks || {})[part] || 0 }, (_, i) => store.del(srcFile(id, part, i)))));
      await store.del(srcItems(id));
      await store.hdel(SOURCES, id);
      return { removed, cleared, kept };
    });
    res.json({ ok: true, ...out });
  }));

  router.post('/extract', h(async (req, res) => {
    const a = await who(req);
    libOnly(a, 2);
    if (!aiOn) throw new HttpError(503, '還沒設定 AI 金鑰，文件和照片沒辦法自動讀；表格（Excel、CSV）可以直接匯入');
    const b = req.body || {};
    const kind = b.kind === 'image' ? 'image' : 'text';
    let image;
    let text = '';
    if (kind === 'image') {
      image = String(b.image || '');
      const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image);
      if (!m || m[2].length < 100 || !imageType(Buffer.from(m[2].slice(0, 64), 'base64'))) throw new HttpError(400, '只能用 JPEG、PNG 或 WebP 照片');
    } else {
      text = String(b.text || '').slice(0, 14000);
      if (text.trim().length < 2) throw new HttpError(400, '沒有文字可以讀');
    }
    await limit(`extract:${a.viewer.id}`, 200, 3600);
    let reply;
    try {
      const prompt = L.extractPrompt(kind, txt(b.name, 120), EOS.today(now()));
      reply = await see({ prompt: kind === 'image' ? prompt : `${prompt}\n\n===== 文件內容 =====\n${text}`, image, maxTokens: 4000 });
    } catch (e) {
      if (env.NODE_ENV !== 'test') console.error('[event-api] extract', e && e.message);
      throw new HttpError(502, 'AI 現在讀不了，請稍後再試');
    }
    const x = plain(L.parseExtract(reply));
    if (!x) throw new HttpError(502, 'AI 讀不出資料，這個檔案先只保存原檔');
    res.json({ ok: true, ...x });
  }));

  /* ---------- 營運總彙整：要登入才看得到 ----------
   * 掛在 /event-os/guide（api/index.js）。只管網頁（/、xxx.html）；圖片、樣式交給後面的靜態檔。
   * 沒有通行證：回一頁「請先登入」，那頁會用這台裝置上的登入換通行證再重新整理。 */
  router.guide = async (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !GUIDE_PAGE.test(req.path)) { next(); return; }
    res.set({ 'Cache-Control': 'private, no-store', Vary: 'Cookie' });
    const m = new RegExp(`(?:^|;\\s*)${GUIDE_COOKIE}=([^;]+)`).exec(req.get('cookie') || '');
    try {
      await viewerOf(m && m[1], 'guide');
      next();
      return;
    } catch (e) {
      if (!(e instanceof HttpError) && env.NODE_ENV !== 'test') console.error('[event-api] guide', e && e.message);
    }
    res.status(401).type('html').send(GUIDE_GATE);
  };

  return router;
}
