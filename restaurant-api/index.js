/* 餐廳營運中樞（正式營運版）的伺服器：全店共用一份資料，員工、店長、老闆各自用「名字＋PIN」登入。
 *   GET  /config   → 門市開通了沒、登入名單（只有 id、名字、職稱；沒登入的人看得到，所以不放角色、不說是不是範例店）
 *   POST /setup    → 第一次開通（建立門市與老闆）；之後一律 409
 *   POST /login    → {sid, pin} → token（30 天）。猜 PIN 的防護見下面 RULES
 *   POST /logout   → 這個 token 立刻失效；{all: true} → 這個人所有裝置的登入都失效
 *   GET  /state    → 我看得到的資料（員工看不到別人的時薪、營收、PIN）
 *   POST /action   → {type, arg}：打卡、任務、排班、請假換班、叫貨、盤點、日結……權限在 live.js 判斷
 *   POST /restore  → 老闆用備份檔還原（PIN 沿用；新出現的人給隨機臨時 PIN，只在回應裡出現一次）
 *   POST /wipe     → 老闆輸入 PIN 後清除全部資料
 * 還原、清除之前，先把原本的整份資料存到 ros:bak:<時間>-<rev>（保留最近 10 份），清單在 ros:baks；
 * 備份存不了就不還原、不清除。救回來的方法見 docs/LIVE.md。
 * 臨時 PIN（範例員工、還原新出現的人、店長幫忙設的 PIN）：登入後只能改 PIN，其他一律 403 pin_temp，
 * /state 也只回名字；改成自己的 PIN 之後才拿得到資料。新設的 PIN 要 6–8 位數字；舊門市的 4–5 位 PIN 還能登入，
 * 但登入後也一樣要先改 PIN（pinShort）。
 * 營運規則全部在 restaurant-os/js/live.js，瀏覽器的單機模式和這裡跑的是同一份程式。
 * Env: KV_REST_API_URL + KV_REST_API_TOKEN（或 UPSTASH_REDIS_REST_URL/TOKEN，或 Vercel 自訂前綴的 *_REST_API_URL/TOKEN）存資料；
 *      RESTAURANT_AUTH_SECRET（≥32 字元；沒有就用 MOM_AUTH_SECRET，再沒有就自動產生一組存在資料庫）；
 *      RESTAURANT_SETUP_KEY（開通時要輸入的開通碼，避免別人搶先開通；正式主機（Vercel／NODE_ENV=production）
 *      一定要設，沒設就不能開通，網頁會用紅色提醒寫出要加在哪個 Vercel 專案；本機開發可以不設）。 */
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
const LOCK = 'ros:lock';
const BAKS = 'ros:baks'; // 自動備份清單（新的在前）：[{ key, at, why, rev, store }]
const BAK_KEEP = 10;
const TTL = 30 * 86400;
const PIN = /^\d{6,8}$/; // 新設的 PIN（開通、改 PIN、店長幫忙設）；登入時舊的 4–5 位數也收，但登入後要先改
// 改版前開通的門市：範例員工（和還原時新出現的人）拿到的臨時 PIN 是寫在文件裡、大家都知道的 1234。
// 還沒改過 PIN 的帳號不能再用它登入，不然誰都能搶先登入、改成自己的 PIN，把那個帳號拿走
const PUBLIC_PINS = ['1234'];
// 猜 PIN 的防護：同一個人＋同一個網路（IP；IPv6 以 /64 算）錯到第 5 次停 1 分鐘，之後每錯一次加倍，最多 60 分鐘，
// 登入成功就歸零——所以在別的網路故意打錯，鎖不到本人。同一個人一天（不分網路）錯到 100 次：接下來 24 小時
// 只能從他登入成功過的網路登入，擋住換很多 IP 的猜法。停 16 分鐘以上、或到了一天的上限，通知店長和老闆。
// 整家店的資料是一個 key：超過 stateSoft 先自動精簡舊紀錄（L.compact），還是超過 stateMax 就不存（413），
// 免得資料庫的單筆上限（Upstash 免費版 1 MB）把整家店存壞
export const RULES = {
  lockAt: 5, lockMaxMin: 60, noteMin: 16, dayMax: 100, stateSoft: 600 * 1024, stateMax: 800 * 1024,
};
const ENGINE = ['data.js', 'engine.js', 'schedule.js', 'live.js'];

// 跟瀏覽器同一份營運規則，在隔離的 context 裡執行
export function loadEngine(dir = path.join(process.cwd(), 'restaurant-os', 'js')) {
  const ctx = vm.createContext({ console });
  ENGINE.forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  return ctx.OS;
}

class HttpError extends Error {
  constructor(status, message, code, extra) {
    super(message); this.status = status; this.code = code; this.extra = extra;
  }
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// 臨時 PIN：每人一組隨機 6 位數。伺服器只存雜湊，明碼只在開通／還原的回應裡給老闆看一次
const tempPin = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');
const tempPins = (n) => Promise.all(Array.from({ length: n }, async () => { const pin = tempPin(); return { pin, hash: await hashPassword(pin) }; }));

export function createRestaurantRouter({
  store = storeFromEnv(), env = process.env, now = () => Date.now(), OS = loadEngine(), rules = {},
} = {}) {
  const L = OS.live;
  const R = { ...RULES, ...rules };
  const warn = (...a) => { if (env.NODE_ENV !== 'test') console.warn('[restaurant-api]', ...a); };
  const router = express.Router();
  const prodLike = env.NODE_ENV === 'production' || !!env.VERCEL;
  // 正式主機沒有接資料庫：每個伺服器副本各存各的，資料會不見。這時回報 no_database，網頁停在紅色提醒和重試，不讓人在會遺失的地方輸入
  const noDb = prodLike && store.kind === 'memory';
  // 正式主機一定要有開通碼：不然新部署（或清除資料後）誰先打開網址誰就成了老闆
  const noKey = prodLike && !env.RESTAURANT_SETUP_KEY;
  // 這個網址是哪個 Vercel 專案（它的正式網址）、哪種環境、哪一次部署（每次重新部署都會變），都不是機密
  const where = () => ({ project: env.VERCEL_PROJECT_PRODUCTION_URL || '', env: env.VERCEL_ENV || '', deployment: String(env.VERCEL_DEPLOYMENT_ID || '').slice(-8) });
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
  // epoch：每次開通都不一樣，清除再重新開通後，舊的 token 全部失效。j：每個 token 自己的編號，登出時只讓這一個失效
  const issue = async (st, s) => (await tokens()).issue({
    sid: s.id, tv: s.tv || 1, c: st.epoch, j: crypto.randomBytes(9).toString('base64url'),
  }, TTL);
  const revoked = (j) => `ros:revoked:${j}`;
  const session = (st, sid) => {
    const s = st.staff.find((x) => x.id === sid);
    // 還在用臨時 PIN（或舊的 4–5 位 PIN）：只給改 PIN 畫面要的名字，資料等改完 PIN 才給
    if (s && s.pinTemp) {
      return {
        me: sid, pinTemp: true, short: !!s.pinShort, who: { name: s.name, title: s.title },
      };
    }
    return { me: sid, state: L.visible(st, sid, now()), pinTemp: false };
  };
  const SHORT = 'PIN 現在至少要 6 位數字，請先改一組 6–8 位數字的新 PIN';
  const config = (st) => ({
    ok: true,
    ready: !!st,
    store: st ? st.store.name : '',
    staff: st ? L.loginList(st) : [],
    persistent: store.kind !== 'memory',
    needKey: !st && (prodLike || !!env.RESTAURANT_SETUP_KEY),
    ...(!st && noKey ? { noKey: true, ...where() } : {}),
  });

  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  const small = express.json({ limit: '20kb' });
  const big = express.json({ limit: '1mb' }); // 還原備份
  router.use((req, res, next) => (req.path === '/restore' ? big : small)(req, res, next));
  router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    res.status(err && err.type === 'entity.too.large' ? 413 : 400).json({ error: '資料格式不對' });
  });
  const h = (fn) => (req, res) => fn(req, res).catch((e) => {
    if (e instanceof L.Oops) { res.status(400).json({ error: e.message }); return; }
    if (e instanceof HttpError) {
      if (e.extra && e.extra.retryAfter) res.set('Retry-After', String(e.extra.retryAfter));
      res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}), ...(e.extra || {}) });
      return;
    }
    if (env.NODE_ENV !== 'test') console.error('[restaurant-api]', e);
    res.status(500).json({ error: '伺服器出了點問題，請再試一次' });
  });
  router.use((req, res, next) => {
    // seen：伺服器看到的資料庫相關設定「名稱」（不含值），用來判斷是沒接上、接錯專案還是名稱不同
    if (noDb) {
      res.status(503).json({
        ok: false, error: 'no_database', seen: databaseEnvNames(env), ...where(),
      });
      return;
    }
    next();
  });

  // 簽章對、沒過期的 token（還沒查有沒有登出、是不是還有效）
  async function bearer(req) {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    return m ? (await tokens()).verify(m[1]) : null;
  }
  // temp：這個請求在臨時 PIN 時也可以用（讀改 PIN 畫面、改 PIN）；其他請求要先改成自己的 PIN
  async function auth(req, temp = false) {
    const t = await bearer(req);
    if (!t || (t.j && (await store.getJson(revoked(t.j))))) throw new HttpError(401, '請重新登入');
    const st = await load();
    const s = st && st.staff.find((x) => x.id === t.sid && x.active);
    if (!s || (s.tv || 1) !== t.tv || st.epoch !== t.c) throw new HttpError(401, '請重新登入');
    if (s.pinTemp && !temp) throw new HttpError(403, s.pinShort ? SHORT : '請先把臨時 PIN 改成你自己的 PIN', 'pin_temp');
    return { st, s, t };
  }
  const kb = (n) => Math.round(n / 1024);
  async function save(st) {
    let size = Buffer.byteLength(JSON.stringify(st));
    if (size > R.stateSoft) {
      const before = size;
      L.compact(st, L.at(st, now()));
      size = Buffer.byteLength(JSON.stringify(st));
      console.warn('[restaurant-api]', `資料 ${kb(before)} KB 超過 ${kb(R.stateSoft)} KB，自動精簡舊紀錄後是 ${kb(size)} KB`);
    }
    if (size > R.stateMax) {
      console.warn('[restaurant-api]', `資料 ${kb(size)} KB 超過上限 ${kb(R.stateMax)} KB，這次沒有存`);
      throw new HttpError(413, `這家店的資料太大了（${kb(size)} KB，上限 ${kb(R.stateMax)} KB），剛才的變更沒有存。請老闆先在「設定」下載備份，再聯絡負責系統的人處理。`, 'state_too_big');
    }
    return store.setJson(KEY, st);
  }
  // 還原、清除之前的安全網：原本的整份資料（含 PIN 雜湊和 epoch）原封不動存一份，只留最近 10 份
  async function backup(cur, why) {
    if (!cur) return;
    const at = now();
    const key = `ros:bak:${at}-${cur.rev}`;
    await store.setJson(key, cur);
    const list = ((await store.getJson(BAKS)) || []).filter((b) => b && b.key !== key);
    list.unshift({
      key, at, why, rev: cur.rev, store: cur.store && cur.store.name,
    });
    await store.setJson(BAKS, list.slice(0, BAK_KEEP));
    await Promise.all(list.slice(BAK_KEEP).map((b) => store.del(b.key)));
  }
  const pinOf = (v) => {
    const p = String(v == null ? '' : v);
    if (!PIN.test(p)) throw new HttpError(400, 'PIN 要 6–8 位數字');
    return p;
  };

  /* ---------- 猜 PIN 的防護（規則見最上面 RULES） ---------- */
  const waitText = (ms) => {
    const sec = Math.max(1, Math.ceil(ms / 1000));
    if (sec < 60) return `${sec} 秒`;
    return sec <= 5400 ? `${Math.ceil(sec / 60)} 分鐘` : `${Math.ceil(sec / 3600)} 小時`;
  };
  const wait429 = (until, msg) => new HttpError(429, msg(waitText(until - now())), 'locked', { retryAfter: Math.max(1, Math.ceil((until - now()) / 1000)) });
  const failKey = (sid, net) => `ros:pin-fail:${sid}:${net}`; // { n 連續錯幾次, until 停到幾點, told 通知過了沒 }
  const dayKey = (sid) => `ros:pin-day:${sid}`; // 一天的上限到了：{ until }
  const netsKey = (sid) => `ros:pin-ok:${sid}`; // 這個人登入成功過的網路（最近 8 個）
  const unlockKey = (sid) => `ros:pin-unlock:${sid}`; // 店長幫他重設 PIN 的記號 { id }：記號不同的錯誤次數和停用全部不算
  // 店長或老闆幫某人重設 PIN：解除他在每個網路的停用和一天的上限（例如有人在店裡共用的 Wi-Fi 故意一直猜）
  async function unlockPin(sid) {
    await store.setJson(unlockKey(sid), { id: crypto.randomBytes(6).toString('hex'), at: now() }, 86400, now());
    await store.del(dayKey(sid));
    await store.del(`ros:rl:pin-day:${sid}`);
  }
  const knownNet = async (sid, net) => ((await store.getJson(netsKey(sid), now())) || []).includes(net);
  async function rememberNet(sid, net) {
    const list = ((await store.getJson(netsKey(sid), now())) || []).filter((x) => x !== net);
    list.unshift(net);
    await store.setJson(netsKey(sid), list.slice(0, 8), 60 * 86400, now());
  }
  // 寫通知給店長和老闆（同一種、同一個人一小時／一天最多一則，免得被灌爆）；寫不進去也不影響登入
  async function securityNote(sid, notes) {
    try {
      const keep = (await Promise.all(notes.map(async ([kind, text]) => ((await store.claimOnce(`ros:pin-note:${kind}:${sid}`, kind === 'day' ? 86400 : 3600, now())) ? text : '')))).filter(Boolean);
      if (!keep.length) return;
      await locked(async () => {
        const cur = await load();
        if (!cur) return;
        keep.forEach((text) => L.systemNote(cur, text, now()));
        await save(cur);
      });
    } catch (e) { warn('安全通知沒有寫進去：', e.message); }
  }
  // 記一次 PIN 錯誤，回傳這次要停幾分鐘（0＝不用停）
  async function pinFailed(s, sid, net, fail) {
    fail.n += 1;
    const lockMin = fail.n >= R.lockAt ? Math.min(R.lockMaxMin, 2 ** (fail.n - R.lockAt)) : 0;
    fail.until = lockMin ? now() + lockMin * 60e3 : 0;
    const notes = [];
    if (s && lockMin >= R.noteMin && !fail.told) {
      fail.told = true;
      notes.push(['lock', `【安全】有人在同一個網路連續輸錯 ${s.name} 的 PIN ${fail.n} 次，那個網路先停止登入 ${lockMin} 分鐘。如果不是本人，請他換一組新的 PIN，或到「人員」幫他重設。`]);
    }
    await store.setJson(failKey(sid, net), fail, 86400, now());
    const day = await store.hit(`ros:rl:pin-day:${sid}`, 86400, now());
    if (day >= R.dayMax && !(await store.getJson(dayKey(sid), now()))) {
      await store.setJson(dayKey(sid), { until: now() + 86400e3 }, 86400, now());
      warn(`${sid} 的 PIN 一天錯了 ${day} 次，24 小時內只接受登入成功過的網路`);
      if (s) notes.push(['day', `【安全】${s.name} 的 PIN 今天已經輸錯 ${day} 次（來自不同網路），接下來 24 小時只能從他登入成功過的網路登入。如果不是本人在試，請他換一組新的 PIN。`]);
    }
    if (notes.length) await securityNote(sid, notes);
    return lockMin;
  }

  router.get('/config', h(async (req, res) => { res.json(config(await load())); }));

  router.post('/setup', h(async (req, res) => {
    await limit(`setup:${bucket(req)}`, 10, 3600);
    const b = req.body || {};
    if (noKey) {
      const w = where();
      throw new HttpError(403, `正式主機還沒設定開通碼，為了不讓別人搶先開通，現在不能開通。請到 Vercel 上${w.project ? `網域是 ${w.project} 的` : '這個'}專案 → Settings → Environment Variables 新增 RESTAURANT_SETUP_KEY（值自己訂一組不好猜的開通碼），環境勾 ${w.env === 'preview' ? 'Preview' : 'Production'}，重新部署後再開通。`, 'no_setup_key');
    }
    if (env.RESTAURANT_SETUP_KEY && !safeEqual(b.key || '', env.RESTAURANT_SETUP_KEY)) throw new HttpError(403, '開通碼不對');
    const pin = pinOf(b.pin);
    if (!String(b.store || '').trim() || !String(b.name || '').trim()) throw new HttpError(400, '請填門市名稱和你的名字');
    const sample = b.sample ? await tempPins(OS.SEED.staff.length) : [];
    const ownerPin = await hashPassword(pin);
    const out = await locked(async () => {
      if (await load()) throw new HttpError(409, '這家店已經開通了，請重新整理後登入');
      const st = L.create({
        store: b.store, ownerName: b.name, ownerPin, sample: !!b.sample, samplePins: sample.map((x) => x.hash),
      }, now());
      st.epoch = crypto.randomBytes(9).toString('base64url');
      await save(st);
      return st;
    });
    const temp = out.staff.slice(1).map((s, i) => ({
      id: s.id, name: s.name, title: s.title, pin: sample[i].pin,
    }));
    res.status(201).json({ token: await issue(out, out.staff[0]), ...session(out, out.staff[0].id), tempPins: temp });
  }));

  router.post('/login', h(async (req, res) => {
    const b = req.body || {};
    const sid = String(b.sid || '').slice(0, 12);
    const pin = String(b.pin == null ? '' : b.pin).slice(0, 8);
    const net = bucket(req);
    await limit(`login:${net}`, 40, 600);
    // 同一個人、同一個網路一次只檢查一個 PIN：同時送一堆也是一個一個算，停用時間不會被繞過
    const busy = `ros:pin-busy:${sid}:${net}`;
    if (!(await store.claimOnce(busy, 15, now()))) throw new HttpError(429, '上一次登入還在檢查，請等一下再按', 'busy', { retryAfter: 2 });
    try {
      const unlocked = await store.getJson(unlockKey(sid), now());
      const mark = unlocked ? unlocked.id : '';
      let fail = (await store.getJson(failKey(sid, net), now())) || { n: 0, until: 0, u: mark };
      if ((fail.u || '') !== mark) fail = { n: 0, until: 0, u: mark }; // 店長重設 PIN 之前的錯誤不算
      if (fail.until > now()) throw wait429(fail.until, (w) => `PIN 錯太多次，請 ${w}後再試`);
      const ban = await store.getJson(dayKey(sid), now());
      if (ban && ban.until > now() && !(await knownNet(sid, net))) {
        throw wait429(ban.until, (w) => `這個帳號今天 PIN 錯太多次，為了安全，${w}內不能從新的網路登入；在平常登入的地方（例如店裡的網路）還是可以登入`);
      }
      const st = await load();
      const s = st && st.staff.find((x) => x.id === sid && x.active);
      // 找不到這個人也照樣算一次雜湊，回應時間一樣
      const ok = await verifyPassword(pin, s ? s.pin : DUMMY_HASH);
      if (!s || !ok) {
        const lockMin = await pinFailed(s, sid, net, fail);
        const left = R.lockAt - fail.n;
        let msg = 'PIN 不對';
        if (lockMin) msg = `PIN 不對。錯太多次，請 ${lockMin} 分鐘後再試`;
        else if (left <= 2) msg = `PIN 不對（再錯 ${left} 次要等 1 分鐘）`;
        throw new HttpError(401, msg);
      }
      if (s.pinTemp && PUBLIC_PINS.includes(pin)) {
        throw new HttpError(403, '這組 PIN 是以前公開的範例 PIN，為了安全不能再用來登入。請店長或老闆到「人員」→ 編輯 → 重設 PIN，給你一組新的。', 'pin_public');
      }
      await store.del(failKey(sid, net));
      await rememberNet(sid, net);
      let cur = st;
      if (pin.length < 6 && !s.pinShort) {
        // 舊門市的 4–5 位 PIN：還能登入，但跟臨時 PIN 一樣，先改成 6–8 位數才能用（這個人所有裝置都一樣）
        cur = await locked(async () => {
          const x = await load();
          const p = x && x.staff.find((y) => y.id === sid && y.active);
          if (p && p.pin === s.pin) { p.pinTemp = true; p.pinShort = true; await save(x); }
          return x;
        });
      }
      const me = cur && cur.staff.find((x) => x.id === sid && x.active);
      if (!me) throw new HttpError(401, '請重新登入');
      res.json({ token: await issue(cur, me), ...session(cur, me.id) });
    } finally { await store.clearFlag(busy); }
  }));

  // 登出：這個 token 記成已登出（保留到它本來過期的時候）。all：這個人的 token 版本加一，所有裝置都要重新登入
  router.post('/logout', h(async (req, res) => {
    const t = await bearer(req);
    if (!t) { res.json({ ok: true }); return; }
    if ((req.body || {}).all) {
      const first = await auth(req, true);
      await locked(async () => {
        const { st } = await auth(req, true);
        L.act(st, 'logoutAll', {}, first.s.id, now());
        await save(st);
      });
      res.json({ ok: true, all: true });
      return;
    }
    if (t.j) await store.setJson(revoked(t.j), 1, Math.max(60, t.exp - Math.floor(Date.now() / 1000)));
    res.json({ ok: true });
  }));

  router.get('/state', h(async (req, res) => {
    const { st, s } = await auth(req, true);
    res.json(session(st, s.id));
  }));

  router.post('/action', h(async (req, res) => {
    const b = req.body || {};
    const type = String(b.type || '');
    if (type === 'logoutAll') throw new HttpError(400, '請用「登出所有裝置」');
    const first = await auth(req, type === 'setPin');
    await limit(`act:${first.s.id}`, 120, 60);
    const arg = b.arg && typeof b.arg === 'object' && !Array.isArray(b.arg) ? { ...b.arg } : {};
    delete arg.pinHash; // PIN 雜湊只在這裡算；外面送來的一律不收
    if (arg.pin != null && arg.pin !== '') arg.pinHash = await hashPassword(pinOf(arg.pin));
    delete arg.pin;
    const out = await locked(async () => {
      const { st, s } = await auth(req, type === 'setPin'); // 拿到鎖之後重新讀，避免蓋掉別人剛存的
      const tv = s.tv || 1;
      const msg = L.act(st, type, arg, s.id, now());
      await save(st);
      return {
        st, msg, me: st.staff.find((x) => x.id === s.id), tv,
      };
    });
    if (type === 'staffSave' && arg.id && arg.pinHash) await unlockPin(String(arg.id).slice(0, 12));
    const extra = out.me && out.me.active && (out.me.tv || 1) !== out.tv ? { token: await issue(out.st, out.me) } : {};
    res.json({ msg: out.msg, ...extra, ...session(out.st, first.s.id) });
  }));

  router.post('/restore', h(async (req, res) => {
    const { s } = await auth(req);
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以還原備份');
    const obj = req.body && req.body.state;
    const bad = L.checkBackup(obj);
    if (bad) throw new HttpError(400, `這不是這個系統的備份檔，或檔案不完整（${bad}），沒有還原`);
    // 備份裡新出現的人：先在鎖外把臨時 PIN 雜湊好（雜湊很慢）；拿到鎖之後真的是新的人才用
    const before = await load();
    const isNew = (cur, x) => !(cur && cur.staff.some((y) => y.id === x.id));
    const fresh = await tempPins(obj.staff.filter((x) => isNew(before, x)).length);
    const given = [];
    const out = await locked(async () => {
      const cur = await load();
      const more = await tempPins(Math.max(0, obj.staff.filter((x) => isNew(cur, x)).length - fresh.length));
      const pool = fresh.concat(more);
      obj.staff.forEach((x) => {
        const old = cur && cur.staff.find((y) => y.id === x.id);
        delete x.hasPin;
        if (old) {
          Object.assign(x, { pin: old.pin, tv: old.tv || 1, pinTemp: !!old.pinTemp });
          if (old.pinShort) x.pinShort = true; else delete x.pinShort;
          return;
        }
        const t = pool.shift();
        Object.assign(x, { pin: t.hash, tv: 1, pinTemp: true });
        delete x.pinShort;
        if (x.active) {
          given.push({
            id: x.id, name: x.name, title: x.title, pin: t.pin,
          });
        }
      });
      const me = obj.staff.find((x) => x.id === s.id && x.active && x.role === 'owner');
      if (!me) throw new HttpError(400, '備份裡沒有你的老闆帳號，不能用這個帳號還原');
      delete obj.demo; // 試用模式匯出的範例資料：還原成正式資料
      obj.epoch = cur ? cur.epoch : crypto.randomBytes(9).toString('base64url');
      obj.rev = (cur ? cur.rev : 0) + 1;
      try { L.derive(obj, s.id, now()); } catch (e) { throw new HttpError(400, '備份檔內容有問題，沒有還原'); }
      await backup(cur, 'restore');
      await save(obj);
      return obj;
    });
    res.json({ ...session(out, s.id), tempPins: given });
  }));

  router.post('/wipe', h(async (req, res) => {
    const { st, s } = await auth(req);
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以清除資料');
    await limit(`wipe:${s.id}`, 5, 600);
    if (!(await verifyPassword(String((req.body || {}).pin || '').slice(0, 8), s.pin))) throw new HttpError(403, 'PIN 不對');
    await locked(async () => {
      const cur = await load();
      if (cur && cur.epoch === st.epoch) {
        await backup(cur, 'wipe');
        await store.del(KEY);
      }
    });
    res.json({ ok: true });
  }));

  return router;
}
