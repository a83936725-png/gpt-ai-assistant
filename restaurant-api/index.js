/* 餐廳營運中樞（正式營運版）的伺服器：全店共用一份資料，員工、店長、老闆各自用「名字＋PIN」登入。
 *   GET  /config   → 門市開通了沒、登入名單（只有名字、職稱、角色）
 *   POST /setup    → 第一次開通（建立門市與老闆）；之後一律 409
 *   POST /login    → {sid, pin} → token（30 天）
 *   GET  /state    → 我看得到的資料（員工看不到別人的時薪、營收、PIN）
 *   POST /action   → {type, arg}：打卡、任務、排班、請假換班、叫貨、盤點、日結……權限在 live.js 判斷
 *   POST /restore  → 老闆用備份檔還原（PIN 沿用；新出現的人給臨時 PIN 1234，第一次登入要改）
 *   POST /wipe     → 老闆輸入 PIN 後清除全部資料
 *   POST /upgrade  → 老闆輸入 PIN：單店改成加盟連鎖（這家店變成第一家直營店，老闆同時是總部管理）
 *   POST /reviews/sync → 店長或客服同事：用 Google Places API 抓這家店的評論，交給客服同事、算公關風險（live-reviews.js）
 *   POST /reviews/find → 店長、老闆：用店名找 Google 的 Place ID
 *   GET  /cron     → 每天一次的排程（Vercel Cron，vercel.json）：每家店把時間到了的事做掉——每週自動發布班表、
 *                    提醒還沒確認班表的人、結束沒人接的徵人——再送出信和 LINE。要 Authorization: Bearer CRON_SECRET
 *                    （或 ROS_CRON_SECRET）；兩個都沒設時只接受 Vercel Cron（user-agent vercel-cron）
 *   POST /line/code    → 員工拿 6 位數綁定碼（10 分鐘內有效），傳給店的 LINE 官方帳號完成綁定
 *   POST /line/webhook → LINE 官方帳號的 Webhook（驗證 X-Line-Signature）：綁定碼、徵人的「我可以／這次不行」、封鎖時解除綁定
 * 加盟連鎖：總部資料存 ros:chain，第一家店還是 ros:state（升級時一筆都不動），之後開的店存 ros:st:<id>。
 *   登入時先選「總部」或哪一家店（{at, sid, pin}）；總部人員看到的是照角色算好的總部畫面（C.view），
 *   門市的人只看得到自己這家店（跟單店一樣）。權限在 live.js（門市）和 live-chain*.js（總部）判斷。
 * 營運規則全部在 restaurant-os/js/live*.js，瀏覽器的單機／試用模式和這裡跑的是同一份程式。
 * Env: KV_REST_API_URL + KV_REST_API_TOKEN（或 UPSTASH_REDIS_REST_URL/TOKEN，或 Vercel 自訂前綴的 *_REST_API_URL/TOKEN）存資料；
 *      RESTAURANT_AUTH_SECRET（≥32 字元；沒有就用 MOM_AUTH_SECRET，再沒有就自動產生一組存在資料庫）；
 *      RESTAURANT_SETUP_KEY（選填：開通時要輸入的開通碼，避免別人搶先開通）；
 *      GOOGLE_PLACES_API_KEY（選填：Google 評論。要在 Google Cloud 開通 Places API (New)；金鑰只放在伺服器，不會送到瀏覽器）；
 *      RESEND_API_KEY + MAIL_FROM（選填：發布班表時寄給員工。MAIL_FROM 例如「日日麵飯館 <schedule@你的網域>」，網域要先在 Resend 驗證）；
 *      ROS_LINE_TOKEN + ROS_LINE_SECRET（選填：店的 LINE 官方帳號 Messaging API 的 Channel access token、Channel secret。
 *      跟 LINE 客服機器人的 LINE_CHANNEL_* 分開，是另一個官方帳號）；CRON_SECRET 或 ROS_CRON_SECRET（選填：排程的密碼）。
 * 時間到了要做的事（live-staffing.js 的 L.tick）：每天晚上 8 點多的排程做一次，另外有人打開系統或做操作時也會做（GET /state、POST /action）。 */
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { storeFromEnv, databaseEnvNames } from '../mom-api/store.js';
import {
  hashPassword, verifyPassword, makeSigner, ipBucket, safeEqual, DUMMY_HASH,
} from '../mom-api/auth.js';

const KEY = 'ros:state';
const CKEY = 'ros:chain'; // 加盟連鎖的總部資料
const RKEY = 'ros:revs'; // 各店的資料版本（總部同步時先比這個，沒變就不用讀每一家店）
const LOCK = 'ros:lock';
const TTL = 30 * 86400;
const PIN = /^\d{4,8}$/;
const ENGINE = ['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-chain.js', 'live-chain-ops.js', 'live-cal.js'];

// 跟瀏覽器同一份營運規則，在隔離的 context 裡執行
export function loadEngine(dir = path.join(process.cwd(), 'restaurant-os', 'js')) {
  const ctx = vm.createContext({ console });
  ENGINE.forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  return ctx.OS;
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

export function createRestaurantRouter({
  store = storeFromEnv(), env = process.env, now = () => Date.now(), OS = loadEngine(), fetchImpl = (...a) => fetch(...a),
} = {}) {
  const L = OS.live;
  const C = L.chain;
  const router = express.Router();
  const prodLike = env.NODE_ENV === 'production' || !!env.VERCEL;
  // 正式主機沒有接資料庫：每個伺服器副本各存各的，資料會不見。這時回報 no_database，網頁改用單機模式並提醒
  const noDb = prodLike && store.kind === 'memory';
  const strong = (s) => (s && s.length >= 32 ? s : '');
  let signer = null;
  async function tokens() {
    if (signer) return signer;
    let secret = strong(env.RESTAURANT_AUTH_SECRET) || strong(env.MOM_AUTH_SECRET);
    if (!secret) {
      secret = await store.getJson('ros:secret');
      if (!secret) {
        if (await store.claimOnce('ros:secret-init', 30)) await store.setJson('ros:secret', crypto.randomBytes(32).toString('hex'));
        else await wait(300);
        secret = await store.getJson('ros:secret');
      }
      if (!secret) throw new HttpError(503, '伺服器忙線中，請再試一次');
    }
    signer = makeSigner(secret);
    return signer;
  }
  const bucket = (req) => {
    const ip = (env.VERCEL && req.get('x-real-ip')) || (req.socket && req.socket.remoteAddress) || req.ip || '';
    return crypto.createHash('sha256').update(`ros:${ipBucket(ip)}`).digest('hex').slice(0, 20);
  };
  async function limit(key, max, windowSec) {
    if ((await store.hit(`ros:rl:${key}`, windowSec, now())) > max) throw new HttpError(429, '嘗試太多次，請稍後再試');
  }
  const load = () => store.getJson(KEY);
  const loadMeta = () => store.getJson(CKEY);
  const stKey = (id) => (id === 's1' ? KEY : `ros:st:${id}`);
  const loadSt = (id) => store.getJson(stKey(id));
  async function loadAll(meta) {
    const list = await Promise.all(meta.stores.map((s) => loadSt(s.id)));
    return Object.fromEntries(meta.stores.map((s, i) => [s.id, list[i]]));
  }
  async function saveSt(id, st) {
    await store.setJson(stKey(id), st);
    await store.hsetJson(RKEY, id, st.rev || 0);
  }
  const persist = (meta, at, st) => (meta ? saveSt(at || 's1', st) : store.setJson(KEY, st));
  // 一家店的資料（排程、LINE 用，不經過登入）：{ meta, at, st, epoch }；找不到回 null
  async function loadStore(at) {
    const meta = await loadMeta();
    if (!meta) {
      if (at && at !== 's1') return null;
      const st = await load();
      return st ? {
        meta: null, at: 's1', st, epoch: st.epoch,
      } : null;
    }
    if (!meta.stores.some((x) => x.id === at)) return null;
    const st = await loadSt(at);
    return st ? {
      meta, at, st, epoch: meta.epoch,
    } : null;
  }
  async function storeIds() {
    const meta = await loadMeta();
    if (meta) return meta.stores.map((x) => x.id);
    return (await load()) ? ['s1'] : [];
  }
  // 同一時間只有一個寫入：拿不到鎖就等一下再試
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
  // epoch：每次開通都不一樣，清除再重新開通後，舊的 token 全部失效
  // 加盟連鎖：token 多記 at（總部 'hq' 或哪一家店）；c 用總部的 epoch。單店時期的 token 沒有 at＝第一家店
  const issue = async (st, s, meta, at) => (await tokens()).issue(meta ? {
    sid: s.id, tv: s.tv || 1, c: meta.epoch, at,
  } : { sid: s.id, tv: s.tv || 1, c: st.epoch }, TTL);
  // 門市的人只拿到自己這家店的連鎖資訊
  const storeInfo = (meta, at) => {
    const s = meta.stores.find((x) => x.id === at);
    return {
      brand: meta.brand,
      at,
      policy: meta.policy,
      stores: [{
        id: s.id, short: s.short, type: s.type, owner: s.owner,
      }],
    };
  };
  const hqInfo = (meta, m) => {
    const ids = C.scope(meta, m);
    return {
      brand: meta.brand,
      at: 'hq',
      policy: meta.policy,
      stores: meta.stores.filter((s) => ids.includes(s.id)).map((s) => ({
        id: s.id, short: s.short, type: s.type, owner: s.owner,
      })),
    };
  };
  const session = (st, sid, meta, at) => {
    const s = st.staff.find((x) => x.id === sid);
    return {
      me: sid, state: L.visible(st, sid), pinTemp: !!(s && s.pinTemp), ...(meta ? { chain: storeInfo(meta, at) } : {}),
    };
  };
  const hqSession = (meta, states, m) => ({
    me: 'hq', hq: C.view(meta, states, now(), m.id), chain: hqInfo(meta, m), pinTemp: !!m.pinTemp,
  });
  /* ---------- Google 評論：伺服器用 Places API (New) 抓，金鑰只在這裡 ---------- */
  const gKey = () => String(env.GOOGLE_PLACES_API_KEY || '').trim();
  async function places(p, init) {
    let r;
    try {
      r = await fetchImpl(`https://places.googleapis.com/v1/${p}`, {
        ...init, headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': gKey(), ...init.headers }, signal: AbortSignal.timeout(8000),
      });
    } catch (e) { throw new HttpError(502, '連不上 Google，請稍後再試'); }
    const j = await r.json().catch(() => ({}));
    if (r.status === 400 || r.status === 404) throw new HttpError(400, 'Google 找不到這家店：請確認 Place ID，或用「找我的店」重新選');
    if (r.status === 403) throw new HttpError(502, 'Google 金鑰不能用：請確認已開通 Places API (New)，而且金鑰沒有限制成別的服務');
    if (r.status === 429) throw new HttpError(429, 'Google 的查詢額度用完了，請稍後再試');
    if (!r.ok) throw new HttpError(502, `Google 沒有回應（${r.status}），請稍後再試`);
    return j;
  }
  const revOk = (a) => !!a.s && ((L.RANK[a.s.role] || 0) >= 2 || L.revIsCs(a.st, a.s.id));

  /* ---------- 寄信：發布班表時把每個人自己的班寄到信箱（Resend）。金鑰只在伺服器 ---------- */
  const mailKey = () => String(env.RESEND_API_KEY || '').trim();
  const mailFrom = () => String(env.MAIL_FROM || '').trim();
  const MAIL_MAX = 100; // Resend 一次批次最多 100 封；多的留到下一次
  // 把 outbox 裡「等待寄出」的信寄掉，改成已寄出／寄送失敗／沒設定。有改到就回 true（要存檔）
  async function sendMails(st) {
    const q = (st.outbox || []).filter((x) => x.st === 'wait' && x.ch !== 'line');
    if (!q.length) return false;
    if (!mailKey() || !mailFrom()) { q.forEach((x) => { x.st = 'nokey'; }); return true; }
    const list = [];
    q.forEach((x) => {
      const s = L.staffOf(st, x.to);
      if (!s || !s.active || !s.email) x.st = 'noaddr'; else if (list.length < MAIL_MAX) list.push([x, s.email]);
    });
    if (!list.length) return true;
    let err = '';
    try {
      const r = await fetchImpl('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mailKey()}`, 'Content-Type': 'application/json', 'Idempotency-Key': `ros-${st.epoch || ''}-${list.map(([x]) => x.id).join('.')}`.slice(0, 256),
        },
        body: JSON.stringify(list.map(([x, to]) => ({
          from: mailFrom(), to: [to], subject: x.subj, text: x.text,
        }))),
        signal: AbortSignal.timeout(6000), // 在寫入鎖裡面寄，不能等太久
      });
      const why = {
        401: '寄信金鑰不能用', 403: '寄信金鑰不能用', 422: '寄件人或信箱格式不被接受', 429: '寄信額度用完',
      };
      if (!r.ok) err = why[r.status] || `寄信服務回應 ${r.status}`;
    } catch (e) { err = '連不上寄信服務'; }
    list.forEach(([x]) => { x.st = err ? 'fail' : 'sent'; if (err) x.err = err; });
    return true;
  }
  /* ---------- LINE：店的官方帳號（Messaging API）。Token、Secret 只在伺服器 ---------- */
  const lineToken = () => String(env.ROS_LINE_TOKEN || '').trim();
  const lineSecret = () => String(env.ROS_LINE_SECRET || '').trim();
  const lineOn = () => !!(lineToken() && lineSecret());
  const LINE_MAX = 30; // 一次最多送幾則，多的留到下一次
  const cut = (x, n) => { const a = Array.from(String(x || '')); return a.length > n ? `${a.slice(0, n - 1).join('')}…` : a.join(''); };
  async function lineCall(p, body) {
    try {
      return await fetchImpl(`https://api.line.me/v2/bot/${p}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${lineToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(5000), // 在寫入鎖裡面送，不能等太久
      });
    } catch (e) { return null; }
  }
  // 徵人的訊息加上「我可以／這次不行」按鈕（按了 LINE 會打 webhook，postback 帶店和徵人的代號）
  const lineMsg = (x, at) => (x.call ? {
    type: 'template',
    altText: cut(x.text, 390),
    template: {
      type: 'confirm',
      text: cut(x.text, 240),
      actions: [
        {
          type: 'postback', label: '我可以', data: `ros|${at || 's1'}|${x.call}|1`, displayText: '我可以',
        },
        {
          type: 'postback', label: '這次不行', data: `ros|${at || 's1'}|${x.call}|0`, displayText: '這次不行',
        },
      ],
    },
  } : { type: 'text', text: cut(x.text, 4900) });
  const LINE_WHY = {
    400: 'LINE 不接受這則訊息（對方可能沒加好友）', 401: 'LINE 金鑰不能用', 403: 'LINE 帳號沒有傳訊息的權限', 429: 'LINE 本月訊息額度用完，或傳太快',
  };
  async function sendLines(st, at) {
    const q = (st.outbox || []).filter((x) => x.ch === 'line' && x.st === 'wait');
    if (!q.length) return false;
    if (!lineOn()) { q.forEach((x) => { x.st = 'nokey'; }); return true; }
    const list = [];
    q.forEach((x) => {
      const s = L.staffOf(st, x.to);
      if (!s || !s.active || !s.line || !s.line.id) x.st = 'noaddr'; else if (list.length < LINE_MAX) list.push([x, s.line.id]);
    });
    await Promise.all(list.map(async ([x, to]) => {
      const r = await lineCall('message/push', { to, messages: [lineMsg(x, at)] });
      let err = '';
      if (!r) err = '連不上 LINE';
      else if (!r.ok) err = LINE_WHY[r.status] || `LINE 回應 ${r.status}`;
      x.st = err ? 'fail' : 'sent';
      if (err) x.err = err;
    }));
    return true;
  }
  const sendOut = async (st, at) => {
    const a = await sendMails(st);
    const b = await sendLines(st, at);
    return a || b;
  };
  // 時間到了要做的事（每週自動發布、確認班表提醒、徵人到時間結束），再把等待送出的信和 LINE 送掉；有改到就回 true
  const tickStore = async (st, at) => {
    const t = L.tick(st, now());
    const m = await sendOut(st, at);
    return !!t || m;
  };
  const pending = (st) => L.tickDue(st, now()) || (st.outbox || []).some((x) => x.st === 'wait');

  const config = async () => {
    const st = await load();
    const base = {
      ok: true,
      ready: !!st,
      store: st ? st.store.name : '',
      staff: st ? L.loginList(st) : [],
      persistent: store.kind !== 'memory',
      needKey: !st && !!env.RESTAURANT_SETUP_KEY,
      sample: !!st && st.staff.some((s) => s.active && s.pinTemp && s.role !== 'owner'),
      google: !!gKey(), // 伺服器有沒有設定 Google 評論的金鑰（只回有沒有，不回金鑰）
      mail: !!(mailKey() && mailFrom()), // 有沒有設定寄信
      line: lineOn(), // 有沒有設定 LINE 官方帳號
    };
    const meta = st && (await loadMeta());
    if (!meta) return base;
    const states = await loadAll(meta);
    return {
      ...base,
      store: meta.brand,
      chain: {
        brand: meta.brand,
        hq: meta.team.filter((m) => m.active !== false).map((m) => ({
          id: m.id, name: m.name, title: m.title, role: m.role,
        })),
        stores: meta.stores.map((s) => ({
          id: s.id, short: s.short, type: s.type, staff: states[s.id] ? L.loginList(states[s.id]) : [],
        })),
      },
    };
  };

  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const small = express.json({ limit: '20kb' });
  const big = express.json({ limit: '1mb' }); // 還原備份
  const act = express.json({ limit: '300kb' }); // 動作：匯入檔案一次最多 2,000 列
  const hook = express.json({ limit: '200kb', verify: (req, res, buf) => { req.rawBody = buf; } }); // LINE 簽章要原始內容
  const parsers = { '/restore': big, '/line/webhook': hook, '/action': act };
  router.use((req, res, next) => (parsers[req.path] || small)(req, res, next));
  router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    res.status(err && err.type === 'entity.too.large' ? 413 : 400).json({ error: '資料格式不對' });
  });
  const h = (fn) => (req, res) => fn(req, res).catch((e) => {
    if (e instanceof L.Oops) { res.status(400).json({ error: e.message }); return; }
    if (e instanceof HttpError) { res.status(e.status).json({ error: e.message }); return; }
    if (env.NODE_ENV !== 'test') console.error('[restaurant-api]', e);
    res.status(500).json({ error: '伺服器出了點問題，請再試一次' });
  });
  router.use((req, res, next) => {
    // seen：伺服器看到的資料庫相關設定「名稱」（不含值），用來判斷是沒接上、接錯專案還是名稱不同
    // where：這個網址是哪個 Vercel 專案（它的正式網址）、哪種環境、哪一次部署（每次重新部署都會變），都不是機密
    if (noDb) {
      const where = { project: env.VERCEL_PROJECT_PRODUCTION_URL || '', env: env.VERCEL_ENV || '', deployment: String(env.VERCEL_DEPLOYMENT_ID || '').slice(-8) };
      res.status(503).json({
        ok: false, error: 'no_database', seen: databaseEnvNames(env), ...where,
      });
      return;
    }
    next();
  });

  // 回傳 { st, s }（單店）、{ meta, at, st, s }（加盟連鎖的門市）或 { meta, at: 'hq', m }（總部人員）
  async function auth(req) {
    const mm = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    const t = mm && (await tokens()).verify(mm[1]);
    if (!t) throw new HttpError(401, '請重新登入');
    const meta = await loadMeta();
    const gone = () => { throw new HttpError(401, '請重新登入'); };
    if (!meta) {
      if (t.at && t.at !== 's1') gone();
      const st = await load();
      const s = st && st.staff.find((x) => x.id === t.sid && x.active);
      if (!s || (s.tv || 1) !== t.tv || st.epoch !== t.c) gone();
      return { st, s };
    }
    if (meta.epoch !== t.c) gone();
    const at = t.at || 's1';
    if (at === 'hq') {
      const m = meta.team.find((x) => x.id === t.sid && x.active !== false);
      if (!m || (m.tv || 1) !== t.tv) gone();
      return { meta, at, m };
    }
    if (!meta.stores.some((x) => x.id === at)) gone();
    const st = await loadSt(at);
    const s = st && st.staff.find((x) => x.id === t.sid && x.active);
    if (!s || (s.tv || 1) !== t.tv) gone();
    return {
      meta, at, st, s,
    };
  }
  // 限流、PIN 嘗試次數用的「是誰」：第一家店沿用單店時期的寫法
  const whoKey = (at, sid) => (!at || at === 's1' ? sid : `${at}:${sid}`);
  const whoId = (a) => (a.m ? `hq:${a.m.id}` : whoKey(a.at, a.s.id));
  const pinOf = (v) => {
    const p = String(v == null ? '' : v);
    if (!PIN.test(p)) throw new HttpError(400, 'PIN 要 4–8 位數字');
    return p;
  };

  router.get('/config', h(async (req, res) => { res.json(await config()); }));

  router.post('/setup', h(async (req, res) => {
    await limit(`setup:${bucket(req)}`, 10, 3600);
    const b = req.body || {};
    if (env.RESTAURANT_SETUP_KEY && !safeEqual(b.key || '', env.RESTAURANT_SETUP_KEY)) throw new HttpError(403, '開通碼不對');
    const pin = pinOf(b.pin);
    if (!String(b.store || '').trim() || !String(b.name || '').trim()) throw new HttpError(400, '請填門市名稱和你的名字');
    const out = await locked(async () => {
      if (await load()) throw new HttpError(409, '這家店已經開通了，請重新整理後登入');
      const st = L.create({
        store: b.store, ownerName: b.name, ownerPin: await hashPassword(pin), sample: !!b.sample, samplePin: b.sample ? await hashPassword('1234') : '',
      }, now());
      st.epoch = crypto.randomBytes(9).toString('base64url');
      await store.setJson(KEY, st);
      return st;
    });
    res.status(201).json({ token: await issue(out, out.staff[0]), ...session(out, out.staff[0].id) });
  }));

  router.post('/login', h(async (req, res) => {
    const b = req.body || {};
    const sid = String(b.sid || '').slice(0, 12);
    const meta = await loadMeta();
    const at = meta ? String(b.at || 's1').slice(0, 8) : null;
    await limit(`login:${bucket(req)}`, 40, 600);
    await limit(`login-sid:${whoKey(at, sid)}`, 10, 600); // 一個人 10 分鐘最多試 10 次 PIN
    const pin = String(b.pin || '').slice(0, 8);
    if (at === 'hq') {
      const m = meta.team.find((x) => x.id === sid && x.active !== false);
      const ok = await verifyPassword(pin, m ? m.pin : DUMMY_HASH);
      if (!m || !ok) throw new HttpError(401, 'PIN 不對');
      const states = await loadAll(meta);
      res.json({ token: await issue(null, m, meta, 'hq'), ...hqSession(meta, states, m) });
      return;
    }
    let st = null;
    if (!meta) st = await load();
    else if (meta.stores.some((x) => x.id === at)) st = await loadSt(at);
    const s = st && st.staff.find((x) => x.id === sid && x.active);
    const ok = await verifyPassword(pin, s ? s.pin : DUMMY_HASH);
    if (!s || !ok) throw new HttpError(401, 'PIN 不對');
    res.json({ token: await issue(st, s, meta, at), ...session(st, s.id, meta, at) });
  }));

  router.post('/logout', (req, res) => { res.json({ ok: true }); });

  router.get('/state', h(async (req, res) => {
    const a = await auth(req);
    // 每 20 秒自動同步：手上的版本（rev）沒變就只回一行，不用每次下載整份資料
    if (a.m) {
      const rev = C.revOf(a.meta, await store.hgetAllJson(RKEY), a.m.id, now());
      if (req.query.rev != null && rev === String(req.query.rev)) { res.json({ same: true, rev }); return; }
      res.json(hqSession(a.meta, await loadAll(a.meta), a.m));
      return;
    }
    // 每週自動發布的時間到了（或有信還沒寄）：拿鎖、重新讀、執行、存檔，再回整份資料
    if (pending(a.st)) {
      const out = await locked(async () => {
        const b = await auth(req);
        if (await tickStore(b.st, b.at)) await persist(b.meta, b.at, b.st);
        return b;
      });
      res.json(session(out.st, a.s.id, out.meta, out.at));
      return;
    }
    if (req.query.rev != null && String(a.st.rev) === String(req.query.rev)) { res.json({ same: true, rev: a.st.rev }); return; }
    res.json(session(a.st, a.s.id, a.meta, a.at));
  }));

  router.post('/action', h(async (req, res) => {
    const first = await auth(req);
    await limit(`act:${whoId(first)}`, 120, 60);
    const b = req.body || {};
    const type = String(b.type || '').slice(0, 30);
    const arg = b.arg && typeof b.arg === 'object' && !Array.isArray(b.arg) ? { ...b.arg } : {};
    if (arg.pin != null && arg.pin !== '') arg.pinHash = await hashPassword(pinOf(arg.pin));
    delete arg.pin;
    // 總部人員：一次改總部資料和受影響的門市（開店、對帳、巡店、SOP／菜單同步、出貨……）
    if (first.m) {
      if (!/^hq[A-Z]/.test(type)) throw new HttpError(400, '總部不能做門市的操作');
      const out = await locked(async () => {
        const { meta, m } = await auth(req);
        const tv = m.tv || 1;
        const states = await loadAll(meta);
        const r = C.act(meta, states, type, arg, now(), m.id);
        const changed = [...new Set(r.changed || [])].filter((id) => states[id]);
        changed.forEach((id) => { const x = states[id]; if (!x.epoch) x.epoch = meta.epoch; x.rev = (x.rev || 0) + 1; });
        await store.setJson(CKEY, meta);
        await Promise.all(changed.map((id) => saveSt(id, states[id])));
        return {
          meta, states, r, me: meta.team.find((x) => x.id === m.id), tv,
        };
      });
      const extra = out.me && out.me.active !== false && (out.me.tv || 1) !== out.tv ? { token: await issue(null, out.me, out.meta, 'hq') } : {};
      res.json({ msg: out.r.msg, ...extra, ...hqSession(out.meta, out.states, out.me) });
      return;
    }
    if (/^hq[A-Z]/.test(type)) throw new HttpError(403, '這是總部的操作，請用總部人員登入');
    if (type === 'revImport') throw new HttpError(403, '評論要從 Google 同步（評論頁的「立即同步」），不能自己送');
    const out = await locked(async () => {
      const {
        st, s, meta, at,
      } = await auth(req); // 拿到鎖之後重新讀，避免蓋掉別人剛存的
      const tv = s.tv || 1;
      L.tick(st, now()); // 時間到了的事先做（自動發布、提醒、徵人結束），再做這次的操作
      const msg = L.act(st, type, arg, s.id, now());
      await sendOut(st, at); // 發布班表、徵人、提醒……產生的信和 LINE
      if (meta) await saveSt(at, st); else await store.setJson(KEY, st);
      return {
        st, msg, me: st.staff.find((x) => x.id === s.id), tv, meta, at,
      };
    });
    const extra = out.me && out.me.active && (out.me.tv || 1) !== out.tv ? { token: await issue(out.st, out.me, out.meta, out.at) } : {};
    res.json({ msg: out.msg, ...extra, ...session(out.st, first.s.id, out.meta, out.at) });
  }));

  // Google 評論：抓這家店最新的評論（Places API 每次最多 5 則「最相關」的），交給客服同事
  router.post('/reviews/sync', h(async (req, res) => {
    const first = await auth(req);
    if (first.m) throw new HttpError(400, '總部不能同步門市的評論：先切換到一家店');
    if (!revOk(first)) throw new HttpError(403, '只有店長和客服同事可以同步評論');
    if (!gKey()) throw new HttpError(400, '伺服器還沒設定 Google 金鑰（GOOGLE_PLACES_API_KEY）');
    const place = first.st.revs && first.st.revs.cfg && first.st.revs.cfg.place;
    if (!place) throw new HttpError(400, '還沒連結 Google 店家：到「評論」頁的設定貼上 Place ID');
    await limit(`rev:${first.at || 's1'}`, 6, 600); // 一家店 10 分鐘最多抓 6 次
    const j = await places(`places/${encodeURIComponent(place)}?languageCode=zh-TW`, { method: 'GET', headers: { 'X-Goog-FieldMask': 'displayName,rating,userRatingCount,googleMapsUri,reviews' } });
    const txt = (o) => (o && typeof o.text === 'string' ? o.text : '');
    const items = (Array.isArray(j.reviews) ? j.reviews : []).slice(0, 10).map((r) => ({
      gid: String(r.name || ''), stars: r.rating, text: txt(r.text) || txt(r.originalText), author: (r.authorAttribution && r.authorAttribution.displayName) || '', ts: Date.parse(r.publishTime), url: r.googleMapsUri || '',
    }));
    const out = await locked(async () => {
      const {
        st, s, meta, at,
      } = await auth(req);
      const msg = L.act(st, 'revImport', {
        items,
        meta: {
          rating: j.rating, count: j.userRatingCount, url: j.googleMapsUri, name: txt(j.displayName),
        },
        src: 'google',
      }, s.id, now());
      if (meta) await saveSt(at, st); else await store.setJson(KEY, st);
      return {
        st, msg, meta, at,
      };
    });
    res.json({ msg: out.msg, ...session(out.st, first.s.id, out.meta, out.at) });
  }));
  // 用店名找 Place ID（店長、老闆設定時用）
  router.post('/reviews/find', h(async (req, res) => {
    const first = await auth(req);
    if (!first.s || (L.RANK[first.s.role] || 0) < 2) throw new HttpError(403, '只有店長和老闆可以設定');
    if (!gKey()) throw new HttpError(400, '伺服器還沒設定 Google 金鑰（GOOGLE_PLACES_API_KEY）');
    const q = String((req.body || {}).q || '').trim().slice(0, 60);
    if (Array.from(q).length < 2) throw new HttpError(400, '請輸入店名和地區，例如「日日麵飯館 信義」');
    await limit(`revfind:${whoId(first)}`, 10, 600);
    const j = await places('places:searchText', {
      method: 'POST',
      headers: { 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount' },
      body: JSON.stringify({ textQuery: q, languageCode: 'zh-TW', pageSize: 5 }),
    });
    res.json({
      places: (Array.isArray(j.places) ? j.places : []).slice(0, 5).map((p) => ({
        id: String(p.id || ''), name: (p.displayName && p.displayName.text) || '', addr: p.formattedAddress || '', rating: p.rating || null, count: p.userRatingCount || 0,
      })),
    });
  }));

  /* ---------- 每天一次的排程（Vercel Cron） ---------- */
  const cronSecret = () => String(env.ROS_CRON_SECRET || env.CRON_SECRET || '');
  router.get('/cron', h(async (req, res) => {
    const sec = cronSecret();
    const ok = sec ? safeEqual(req.get('authorization') || '', `Bearer ${sec}`) : /vercel-cron/i.test(req.get('user-agent') || '');
    if (!ok) throw new HttpError(401, '這是排程用的網址');
    await limit('cron', 4, 600);
    const ids = await storeIds();
    const did = [];
    for (const id of ids) { // eslint-disable-line no-restricted-syntax
      const x = await loadStore(id); // eslint-disable-line no-await-in-loop
      if (x && pending(x.st)) {
        const msg = await locked(async () => { // eslint-disable-line no-await-in-loop
          const y = await loadStore(id);
          if (!y) return '';
          const t = L.tick(y.st, now());
          const m = await sendOut(y.st, id);
          if (t || m) await persist(y.meta, id, y.st);
          return t || (m ? '送出通知' : '');
        });
        if (msg) did.push({ at: id, msg });
      }
    }
    res.json({ ok: true, stores: ids.length, did });
  }));

  /* ---------- LINE：綁定碼、Webhook ---------- */
  let bot = null;
  async function botInfo() {
    if (bot) return bot;
    const r = await lineCall('info');
    if (r && r.ok) { const j = await r.json().catch(() => ({})); bot = { basicId: String(j.basicId || ''), name: String(j.displayName || '') }; }
    return bot || { basicId: '', name: '' };
  }
  router.post('/line/code', h(async (req, res) => {
    const a = await auth(req);
    if (a.m) throw new HttpError(400, '總部人員沒有班表，不用綁定');
    if (!lineOn()) throw new HttpError(400, '伺服器還沒設定 LINE（ROS_LINE_TOKEN、ROS_LINE_SECRET）');
    await limit(`lcode:${whoId(a)}`, 10, 600);
    let code = '';
    for (let i = 0; i < 6 && !code; i += 1) {
      const c = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      if (!(await store.getJson(`ros:lc:${c}`, now()))) code = c; // eslint-disable-line no-await-in-loop
    }
    if (!code) throw new HttpError(503, '請再試一次');
    await store.setJson(`ros:lc:${code}`, { at: a.at || 's1', sid: a.s.id, c: a.meta ? a.meta.epoch : a.st.epoch }, 600, now());
    const b = await botInfo();
    res.json({
      code, exp: now() + 600e3, name: b.name, basicId: b.basicId, add: b.basicId ? `https://line.me/R/ti/p/${encodeURIComponent(b.basicId)}` : '',
    });
  }));
  const HELP = '這裡是班表通知。要綁定：打開營運中樞的「排班」頁，在「LINE 通知」按「綁定 LINE」，把 6 位數綁定碼傳到這裡。';
  const reply = (token, text) => (token ? lineCall('message/reply', { replyToken: token, messages: [{ type: 'text', text: cut(text, 4900) }] }) : null);
  const uidKey = (uid) => crypto.createHash('sha256').update(`ros:${uid}`).digest('hex').slice(0, 20);
  async function bindCode(uid, code) {
    try { await limit(`lbind:${uidKey(uid)}`, 10, 600); } catch (e) { return '試太多次了，請 10 分鐘後再試'; }
    const key = `ros:lc:${code}`;
    const c = await store.getJson(key, now());
    if (!c) return '綁定碼不對或已經過期（10 分鐘內有效），請在營運中樞重新產生';
    const r = await locked(async () => {
      const x = await loadStore(c.at);
      const s = x && x.epoch === c.c && x.st.staff.find((y) => y.id === c.sid && y.active);
      if (!s) return null;
      L.lineBind(x.st, s.id, uid, now());
      await persist(x.meta, x.at, x.st);
      return { name: s.name, store: x.st.store.name };
    });
    await store.del(key);
    return r ? `綁定完成：${r.name}（${r.store}）。之後班表、徵人和確認提醒會傳到這裡。` : '這個綁定碼已經不能用了，請重新產生';
  }
  async function callFromLine(uid, at, id, ok) {
    try { await limit(`lpost:${uidKey(uid)}`, 30, 600); } catch (e) { return '按太多次了，請稍後再試'; }
    return locked(async () => {
      const x = await loadStore(at);
      const s = x && x.st.staff.find((y) => y.active && y.line && y.line.id === uid);
      if (!s) return '這個 LINE 還沒綁定這家店的帳號';
      L.tick(x.st, now());
      let msg;
      try { msg = L.act(x.st, 'callReply', { id, ok }, s.id, now()); } catch (e) { if (e instanceof L.Oops) return e.message; throw e; }
      await sendOut(x.st, x.at);
      await persist(x.meta, x.at, x.st);
      return msg;
    });
  }
  async function unbindAll(uid) {
    const ids = await storeIds();
    for (const id of ids) { // eslint-disable-line no-restricted-syntax
      await locked(async () => { // eslint-disable-line no-await-in-loop
        const x = await loadStore(id);
        if (x && L.lineUnbind(x.st, uid, now())) await persist(x.meta, x.at, x.st);
      });
    }
  }
  async function onLineEvent(ev) {
    const uid = ev && ev.source && ev.source.type === 'user' ? String(ev.source.userId || '').slice(0, 64) : '';
    if (!uid) return;
    if (ev.type === 'unfollow') { await unbindAll(uid); return; }
    if (ev.type === 'follow') { await reply(ev.replyToken, HELP); return; }
    if (ev.type === 'message' && ev.message && ev.message.type === 'text') {
      const t = String(ev.message.text || '').trim();
      await reply(ev.replyToken, /^\d{6}$/.test(t) ? await bindCode(uid, t) : HELP);
      return;
    }
    if (ev.type === 'postback' && ev.postback) {
      const m = /^ros\|([a-z0-9]{1,8})\|(c\d{1,8})\|([01])$/.exec(String(ev.postback.data || ''));
      if (m) await reply(ev.replyToken, await callFromLine(uid, m[1], m[2], m[3] === '1'));
    }
  }
  router.post('/line/webhook', h(async (req, res) => {
    if (!lineOn()) throw new HttpError(404, '伺服器還沒設定 LINE');
    const want = crypto.createHmac('sha256', lineSecret()).update(req.rawBody || Buffer.alloc(0)).digest('base64');
    if (!safeEqual(req.get('x-line-signature') || '', want)) throw new HttpError(401, '簽章不對');
    const events = Array.isArray(req.body && req.body.events) ? req.body.events.slice(0, 20) : [];
    for (const ev of events) { // eslint-disable-line no-restricted-syntax
      try { await onLineEvent(ev); } catch (e) { if (env.NODE_ENV !== 'test') console.error('[restaurant-api] line', e && e.message); } // eslint-disable-line no-await-in-loop
    }
    res.json({ ok: true });
  }));

  // 單店 → 加盟連鎖：老闆輸入 PIN。這家店變成第一家直營店（資料不動），老闆同時是總部管理（同一組 PIN），回傳總部的登入
  router.post('/upgrade', h(async (req, res) => {
    const a = await auth(req);
    if (a.meta) throw new HttpError(409, '已經是加盟連鎖了');
    if (a.s.role !== 'owner') throw new HttpError(403, '只有老闆可以改成加盟連鎖');
    await limit(`login-sid:${a.s.id}`, 10, 600);
    const b = req.body || {};
    if (!(await verifyPassword(String(b.pin || '').slice(0, 8), a.s.pin))) throw new HttpError(403, 'PIN 不對');
    const out = await locked(async () => {
      if (await loadMeta()) throw new HttpError(409, '已經是加盟連鎖了，請重新整理');
      const st = await load();
      const meta = C.upgrade(st, { brand: b.brand, short: b.short }, now());
      meta.epoch = st.epoch;
      await saveSt('s1', st);
      await store.setJson(CKEY, meta);
      return { meta, st };
    });
    const m = out.meta.team[0];
    res.json({ msg: `已改成加盟連鎖：${out.meta.brand}`, token: await issue(null, m, out.meta, 'hq'), ...hqSession(out.meta, { s1: out.st }, m) });
  }));

  router.post('/restore', h(async (req, res) => {
    const { s, meta } = await auth(req);
    if (meta) throw new HttpError(409, '加盟連鎖不能用單店的備份檔還原（會蓋掉總部的對帳、巡店和 SOP 紀錄）');
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以還原備份');
    const obj = req.body && req.body.state;
    if (!L.validate(obj)) throw new HttpError(400, '這不是這個系統的備份檔');
    const tmp = await hashPassword('1234');
    const out = await locked(async () => {
      const cur = await load();
      if (await loadMeta()) throw new HttpError(409, '加盟連鎖不能用單店的備份檔還原');
      obj.staff.forEach((x) => {
        const old = cur && cur.staff.find((y) => y.id === x.id);
        Object.assign(x, { pin: (old && old.pin) || tmp, tv: (old && old.tv) || 1 });
        if (!old) x.pinTemp = true;
        delete x.hasPin;
      });
      const me = obj.staff.find((x) => x.id === s.id && x.active && x.role === 'owner');
      if (!me) throw new HttpError(400, '備份裡沒有你的老闆帳號，不能用這個帳號還原');
      obj.epoch = cur ? cur.epoch : crypto.randomBytes(9).toString('base64url');
      obj.rev = (cur ? cur.rev : 0) + 1;
      try { L.derive(obj, s.id, now()); } catch (e) { throw new HttpError(400, '備份檔內容有問題，沒有還原'); }
      await store.setJson(KEY, obj);
      return obj;
    });
    res.json(session(out, s.id));
  }));

  router.post('/wipe', h(async (req, res) => {
    const a = await auth(req);
    const pin = String((req.body || {}).pin || '').slice(0, 8);
    if (a.meta) {
      // 加盟連鎖：只有總部管理可以清除，總部和每一家店一起清
      if (!a.m) throw new HttpError(403, '加盟連鎖要由總部管理清除資料');
      if (a.m.role !== 'admin') throw new HttpError(403, '只有總部管理可以清除資料');
      await limit(`login-sid:hq:${a.m.id}`, 10, 600);
      if (!(await verifyPassword(pin, a.m.pin))) throw new HttpError(403, 'PIN 不對');
      await locked(async () => {
        const cur = await loadMeta();
        if (!cur || cur.epoch !== a.meta.epoch) return;
        await Promise.all(cur.stores.map((s) => store.del(stKey(s.id))));
        await store.del(RKEY);
        await store.del(CKEY);
      });
      res.json({ ok: true });
      return;
    }
    const { st, s } = a;
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以清除資料');
    await limit(`login-sid:${s.id}`, 10, 600);
    if (!(await verifyPassword(pin, s.pin))) throw new HttpError(403, 'PIN 不對');
    await locked(async () => {
      const cur = await load();
      if (cur && cur.epoch === st.epoch) await store.del(KEY);
    });
    res.json({ ok: true });
  }));

  return router;
}
