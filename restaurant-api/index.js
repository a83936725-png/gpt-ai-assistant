/* 餐廳營運中樞（正式營運版）的伺服器：全店共用一份資料，員工、店長、老闆各自用「名字＋PIN」登入。
 *   GET  /config   → 門市開通了沒、登入名單（只有 id、名字、職稱；沒登入的人看得到，所以不放角色、不說是不是範例店）
 *   POST /setup    → 第一次開通（建立門市與老闆）；之後一律 409
 *   POST /login    → {sid, pin} → token（30 天）
 *   GET  /state    → 我看得到的資料（員工看不到別人的時薪、營收、PIN）
 *   POST /action   → {type, arg}：打卡、任務、排班、請假換班、叫貨、盤點、日結……權限在 live.js 判斷
 *   POST /restore  → 老闆用備份檔還原（PIN 沿用；新出現的人給隨機臨時 PIN，只在回應裡出現一次）
 *   POST /wipe     → 老闆輸入 PIN 後清除全部資料
 * 還原、清除之前，先把原本的整份資料存到 ros:bak:<時間>-<rev>（保留最近 10 份），清單在 ros:baks；
 * 備份存不了就不還原、不清除。救回來的方法見 docs/LIVE.md。
 * 臨時 PIN（範例員工、還原新出現的人、店長幫忙設的 PIN）：登入後只能改 PIN，其他一律 403 pin_temp，
 * /state 也只回名字；改成自己的 PIN 之後才拿得到資料。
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
const PIN = /^\d{4,8}$/;
const ENGINE = ['data.js', 'engine.js', 'schedule.js', 'live.js'];

// 跟瀏覽器同一份營運規則，在隔離的 context 裡執行
export function loadEngine(dir = path.join(process.cwd(), 'restaurant-os', 'js')) {
  const ctx = vm.createContext({ console });
  ENGINE.forEach((f) => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  return ctx.OS;
}

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// 臨時 PIN：每人一組隨機 6 位數。伺服器只存雜湊，明碼只在開通／還原的回應裡給老闆看一次
const tempPin = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');
const tempPins = (n) => Promise.all(Array.from({ length: n }, async () => { const pin = tempPin(); return { pin, hash: await hashPassword(pin) }; }));

export function createRestaurantRouter({
  store = storeFromEnv(), env = process.env, now = () => Date.now(), OS = loadEngine(),
} = {}) {
  const L = OS.live;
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
  // epoch：每次開通都不一樣，清除再重新開通後，舊的 token 全部失效
  const issue = async (st, s) => (await tokens()).issue({ sid: s.id, tv: s.tv || 1, c: st.epoch }, TTL);
  const session = (st, sid) => {
    const s = st.staff.find((x) => x.id === sid);
    // 還在用臨時 PIN：只給改 PIN 畫面要的名字，資料等改完 PIN 才給
    if (s && s.pinTemp) return { me: sid, pinTemp: true, who: { name: s.name, title: s.title } };
    return { me: sid, state: L.visible(st, sid), pinTemp: false };
  };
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
    if (e instanceof HttpError) { res.status(e.status).json(e.code ? { error: e.message, code: e.code } : { error: e.message }); return; }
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

  // temp：這個請求在臨時 PIN 時也可以用（讀改 PIN 畫面、改 PIN）；其他請求要先改成自己的 PIN
  async function auth(req, temp = false) {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    const t = m && (await tokens()).verify(m[1]);
    if (!t) throw new HttpError(401, '請重新登入');
    const st = await load();
    const s = st && st.staff.find((x) => x.id === t.sid && x.active);
    if (!s || (s.tv || 1) !== t.tv || st.epoch !== t.c) throw new HttpError(401, '請重新登入');
    if (s.pinTemp && !temp) throw new HttpError(403, '請先把臨時 PIN 改成你自己的 PIN', 'pin_temp');
    return { st, s };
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
    if (!PIN.test(p)) throw new HttpError(400, 'PIN 要 4–8 位數字');
    return p;
  };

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
      await store.setJson(KEY, st);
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
    await limit(`login:${bucket(req)}`, 40, 600);
    await limit(`login-sid:${sid}`, 10, 600); // 一個人 10 分鐘最多試 10 次 PIN
    const st = await load();
    const s = st && st.staff.find((x) => x.id === sid && x.active);
    const ok = await verifyPassword(String(b.pin || '').slice(0, 8), s ? s.pin : DUMMY_HASH);
    if (!s || !ok) throw new HttpError(401, 'PIN 不對');
    res.json({ token: await issue(st, s), ...session(st, s.id) });
  }));

  router.post('/logout', (req, res) => { res.json({ ok: true }); });

  router.get('/state', h(async (req, res) => {
    const { st, s } = await auth(req, true);
    res.json(session(st, s.id));
  }));

  router.post('/action', h(async (req, res) => {
    const b = req.body || {};
    const type = String(b.type || '');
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
      await store.setJson(KEY, st);
      return {
        st, msg, me: st.staff.find((x) => x.id === s.id), tv,
      };
    });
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
          return;
        }
        const t = pool.shift();
        Object.assign(x, { pin: t.hash, tv: 1, pinTemp: true });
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
      await store.setJson(KEY, obj);
      return obj;
    });
    res.json({ ...session(out, s.id), tempPins: given });
  }));

  router.post('/wipe', h(async (req, res) => {
    const { st, s } = await auth(req);
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以清除資料');
    await limit(`login-sid:${s.id}`, 10, 600);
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
