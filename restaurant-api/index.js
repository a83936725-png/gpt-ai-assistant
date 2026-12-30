/* 餐廳營運中樞（正式營運版）的伺服器：全店共用一份資料，員工、店長、老闆各自用「名字＋PIN」登入。
 *   GET  /config   → 門市開通了沒、登入名單（只有名字、職稱、角色）；不說有沒有人還在用臨時 PIN
 *   GET  /health   → 監控用（.github/workflows/monitor.yml 每小時打一次）：資料庫連得上就 200 { ok, persistent }，
 *                    連不上 503；不用登入，只讀一個不存在的小鍵（1 個指令、0 位元組），不讀整家店
 *   POST /setup    → 第一次開通（建立門市與老闆）；之後一律 409。正式主機一定要開通碼（RESTAURANT_SETUP_KEY）
 *   POST /login    → {sid, pin} → token（30 天）。猜 PIN 的防護見下面 RULES
 *   POST /logout   → 這個 token 立刻失效；{all: true} → 這個人所有裝置的登入都失效
 *   GET  /state    → 我看得到的資料（員工看不到別人的時薪、營收、成本、打卡細節、PIN）；?rev= 手上的版本沒變只回 { same }，
 *                    只讀 ros:fast:<店>（存檔和完整檢查時寫入，2 分鐘過期），不讀整家店
 *   POST /action   → {type, arg}：打卡、任務、排班、請假換班、叫貨、盤點、日結……權限在 live.js 判斷
 *   POST /restore  → 老闆用備份檔還原（PIN 沿用；新出現的人給隨機臨時 PIN，只在回應裡出現一次）
 *   GET  /backups  → 老闆：伺服器上的自動備份（每天第一次存檔時一份留 7 天；還原、清除、從自動備份還原之前各一份留 30 天）
 *   POST /backups/restore → {key, pin}：老闆輸入 PIN，把這家店換回那一份（換之前先備份現在的）
 *   POST /wipe     → 老闆輸入 PIN 後清除全部資料（清除前先備份，30 天內可以找負責系統的人救回來，見 docs/LIVE.md）
 *   GET  /arc?m=YYYY-MM,YYYY-MM… → 讀回已經分開存的舊月份每月紀錄（一次最多 12 個月；照 L.visible 過濾，員工只拿到自己的）
 *                  st.arcCold = { 'YYYY-MM': { n: 大小, s: [有紀錄的人] } }；員工拿到的只有自己有紀錄的月份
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
 * 臨時 PIN（範例員工、還原時新出現的人、店長或總部幫忙設的 PIN）：登入後只能改 PIN（setPin、hqMyPin）和看資料，
 * 其他請求一律 403 pin_temp。新設的 PIN 要 6–8 位數字；改版前的 4–5 位 PIN 還能登入，但登入後一樣要先改（pinShort）。
 * 改版前範例員工的公開 PIN 1234：還沒改過的帳號不能再用它登入（403 pin_public），要店長重設。
 * 營運規則全部在 restaurant-os/js/live*.js，瀏覽器的單機／試用模式和這裡跑的是同一份程式。
 * Env: KV_REST_API_URL + KV_REST_API_TOKEN（或 UPSTASH_REDIS_REST_URL/TOKEN，或 Vercel 自訂前綴的 *_REST_API_URL/TOKEN）存資料；
 *      RESTAURANT_AUTH_SECRET（≥32 字元；沒有就用 MOM_AUTH_SECRET，再沒有就自動產生一組存在資料庫）；
 *      RESTAURANT_SETUP_KEY（正式主機必要：開通時要輸入的開通碼，避免別人搶先開通；本機開發可以不設）；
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
// 自動備份：ros:bak:<店>:<時間>-<版本> 是那時候整份資料（含 PIN 雜湊，跟資料庫裡一樣），清單在 ros:baks:<店>（新的在前）。
// 每天第一次存檔時一份（daily，留 7 份）；還原、清除、從自動備份還原之前各一份（留 10 份）；每份都有到期時間，清單漏刪也會自己消失
const BAK = { daily: { keep: 7, days: 8 }, other: { keep: 10, days: 30 } };
const RKEY = 'ros:revs'; // 各店的資料版本（總部同步時先比這個，沒變就不用讀每一家店）
// 每月紀錄分開存：L.ARC_HOT 個月以前的月份從那家店的資料搬到 ros:arc:<ns>（每個月一欄），月份清單和大小在 ros:arcix:<ns>，
// 那家店的資料只留 st.arcNs（放哪裡）和 st.arcCold（有哪些月、各多大）。ns 每家店各自一個、跟著備份走：
// 從備份還原時舊月份還找得到；清除資料後 30 天（跟清除前的備份一樣久）才真的刪（ros:arcgone，每天排程處理）
const ARC = (ns) => `ros:arc:${ns}`;
const ARCIX = (ns) => `ros:arcix:${ns}`;
const ARCGONE = 'ros:arcgone';
const NS_RE = /^[A-Za-z0-9_-]{8,24}$/;
const LOCK = 'ros:lock';
const TTL = 30 * 86400;
const PIN = /^\d{6,8}$/; // 新設的 PIN（開通、改 PIN、店長或總部幫忙設）；登入時舊的 4–5 位數也收，但登入後要先改
// 改版前開通的門市：範例員工（和還原時新出現的人）拿到的臨時 PIN 是寫在程式裡、大家都知道的 1234。
// 還沒改過 PIN 的帳號不能再用它登入，不然誰都能搶先登入、改成自己的 PIN，把那個帳號拿走
const PUBLIC_PINS = ['1234'];
// 猜 PIN 的防護：同一個人＋同一個網路（IP；IPv6 以 /64 算）錯到第 5 次停 1 分鐘，之後每錯一次加倍，最多 60 分鐘，
// 登入成功就歸零——所以在別的網路故意打錯，鎖不到本人。同一個人一天（不分網路）錯到 100 次：接下來 24 小時
// 只能從他登入成功過的網路登入，擋住換很多 IP 的猜法。停 16 分鐘以上、或到了一天的上限，通知那家店的店長和老闆。
// 店長、老闆（或總部）幫他重設 PIN 時，這些停用全部解除。
// 一家店的資料是資料庫裡的一筆：超過 stateSoft 先自動精簡不重要的舊紀錄（L.compact）並通知老闆，
// 還是超過 stateMax 就不存（413）——Vercel 一次回應最多 4.5 MB，再大老闆連資料都打不開
// fastSec：自動同步時，這家店多久內檢查過「時間到了要做的事」就只比版本、不讀整份資料
export const RULES = {
  lockAt: 5, lockMaxMin: 60, noteMin: 16, dayMax: 100, stateSoft: 3 * 1024 * 1024, stateMax: 4 * 1024 * 1024, fastSec: 120,
};
const ENGINE = ['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-chain.js', 'live-chain-ops.js', 'live-cal.js'];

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
  store = storeFromEnv(), env = process.env, now = () => Date.now(), OS = loadEngine(), fetchImpl = (...a) => fetch(...a), rules = {},
} = {}) {
  const L = OS.live;
  const R = { ...RULES, ...rules };
  const warn = (...a) => { if (env.NODE_ENV !== 'test') console.warn('[restaurant-api]', ...a); };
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
  // 備份一家店（id：門市代號，總部是 hq）。why：daily、restore、wipe、undo
  const baksKey = (id) => `ros:baks:${id}`;
  async function backup(id, st, why) {
    if (!st) return null;
    const at = now();
    const rule = why === 'daily' ? BAK.daily : BAK.other;
    const key = `ros:bak:${id}:${at}-${st.rev || 0}`;
    const size = Buffer.byteLength(JSON.stringify(st));
    await store.setJson(key, st, rule.days * 86400, now());
    const all = ((await store.getJson(baksKey(id), now())) || []).filter((b) => b && b.key !== key && b.at > at - (b.why === 'daily' ? BAK.daily : BAK.other).days * 86400e3);
    all.unshift({
      key, at, why, rev: st.rev || 0, size, name: st.store ? st.store.name : st.brand || '',
    });
    const keep = [];
    const drop = [];
    const n = { daily: 0, other: 0 };
    all.forEach((b) => { const k = b.why === 'daily' ? 'daily' : 'other'; n[k] += 1; (n[k] <= BAK[k].keep ? keep : drop).push(b); });
    await store.setJson(baksKey(id), keep, BAK.other.days * 86400, now());
    await Promise.all(drop.map((b) => store.del(b.key)));
    return key;
  }
  // 存一家店（單店就是 s1）：先看大小，再存，再記下版本（RKEY：自動同步、總部同步先比這個）
  // 這家店現在的版本，而且 fastSec 秒內檢查過「時間到了要做的事」（自動發布、提醒、問卷……）：
  // 自動同步時手上的版本跟它一樣，就只回「沒變」
  const fastKey = (id) => `ros:fast:${id}`;
  const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
  // 每月紀錄：太舊的月份搬出去（先寫到 ros:arc，成功了才從主資料拿掉；中途失敗下次再搬，合併不會重複）；超過 5 年的刪掉
  async function arcMove(id, st) {
    const t = L.clock(now());
    const hot = L.arcHotFrom(t.date);
    const keep = L.arcKeepFrom(t.date);
    const inline = L.arcMonths(st).filter((ym) => ym < hot);
    const cold = st.arcCold && typeof st.arcCold === 'object' ? st.arcCold : {};
    const prune = Object.keys(cold).filter((ym) => ym < keep);
    if (!inline.length && !prune.length) return 0;
    if (!NS_RE.test(st.arcNs || '')) st.arcNs = crypto.randomBytes(12).toString('base64url');
    const ns = st.arcNs;
    const move = inline.filter((ym) => ym >= keep);
    if (move.length) {
      const pk = L.arcPick(st, move);
      const cur = await store.hmgetJson(ARC(ns), move);
      const rows = move.map((ym, i) => [ym, L.arcMergePk(cur[i] || {}, pk[ym])]);
      const sizes = rows.map(([ym, m]) => [ym, { n: Buffer.byteLength(JSON.stringify(m)), s: L.arcSids(m) }]); // 多大、有誰的紀錄
      await store.hsetManyJson(ARC(ns), rows);
      await store.hsetManyJson(ARCIX(ns), sizes);
      st.arcCold = { ...cold, ...Object.fromEntries(sizes) };
    }
    L.arcDrop(st, inline); // 超過 5 年還在主資料裡的（例如舊的備份檔）直接拿掉，跟 L.recPrune 一樣
    if (prune.length) {
      await Promise.all(prune.map((ym) => Promise.all([store.hdel(ARC(ns), ym), store.hdel(ARCIX(ns), ym)])));
      st.arcCold = { ...(st.arcCold || cold) };
      prune.forEach((ym) => { delete st.arcCold[ym]; });
    }
    if (move.length) warn(`門市 ${id} 的每月紀錄 ${move.join('、')} 分開存`);
    return move.length;
  }
  // 從備份還原後：月份清單以 ros:arcix 為準（備份之後才搬出去的月份也找得到）；這個 ns 不用再刪
  async function arcSync(st) {
    delete st.arcHave; // 瀏覽器讀回舊月份時的記號
    if (!NS_RE.test(st.arcNs || '')) { delete st.arcNs; delete st.arcCold; return; }
    const ix = await store.hgetAllJson(ARCIX(st.arcNs));
    st.arcCold = Object.fromEntries(Object.entries(ix || {}).filter(([ym, v]) => /^\d{4}-\d{2}$/.test(ym) && v && Number.isFinite(+v.n)).map(([ym, v]) => [ym, { n: +v.n, s: Array.isArray(v.s) ? v.s.map(String) : [] }]));
    await store.hdel(ARCGONE, st.arcNs);
  }
  // 清除資料：舊月份 30 天後才刪（這段時間內從清除前的備份還原，舊月份還在）
  async function arcForget(st) {
    if (st && NS_RE.test(st.arcNs || '')) await store.hsetJson(ARCGONE, st.arcNs, now() + BAK.other.days * 86400e3);
  }
  async function saveSt(id, st) {
    try { await arcMove(id, st); } catch (e) { warn(`門市 ${id} 每月紀錄分開存失敗（這次先留在原處）`, e && e.message); }
    let size = Buffer.byteLength(JSON.stringify(st));
    if (size > R.stateSoft) {
      const before = size;
      const t = L.clock(now());
      const cut = L.compact(st, t);
      size = Buffer.byteLength(JSON.stringify(st));
      warn(`門市 ${id} 的資料 ${kb(before)} 超過 ${kb(R.stateSoft)}，自動精簡後 ${kb(size)}`, cut);
      // 一天通知一次老闆和店長
      if (size > R.stateSoft && (await store.claimOnce(`ros:big:${id}:${t.date}`, 2 * 86400, now()))) {
        L.systemNote(st, `【系統】這家店的資料已經 ${kb(size)}，舊的操作紀錄、通知已經自動精簡；到 ${kb(R.stateMax)} 就存不進去。請老闆先到「設定」下載備份，再聯絡負責系統的人。`, now());
      }
    }
    if (size > R.stateMax) {
      warn(`門市 ${id} 的資料 ${kb(size)} 超過上限 ${kb(R.stateMax)}，這次沒有存`);
      throw new HttpError(413, `這家店的資料太大了（${kb(size)}，上限 ${kb(R.stateMax)}），剛才的變更沒有存。請老闆先在「設定」下載備份，再聯絡負責系統的人處理。`, 'state_too_big');
    }
    await store.setJson(stKey(id), st);
    await store.hsetJson(RKEY, id, st.rev || 0);
    await store.setJson(fastKey(id), st.rev || 0, R.fastSec, now());
    // 每天第一次存檔：留一份每日備份（存不了只記警告，不影響這次的操作）
    try {
      if (await store.claimOnce(`ros:bakday:${id}:${L.clock(now()).date}`, 2 * 86400, now())) await backup(id, st, 'daily');
    } catch (e) { warn(`門市 ${id} 每日備份失敗`, e && e.message); }
  }
  const persist = (meta, at, st) => saveSt(at || 's1', st);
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
  async function arcGc() {
    const gone = await store.hgetAllJson(ARCGONE);
    const due = Object.entries(gone || {}).filter(([, at]) => +at <= now()).map(([ns]) => ns);
    if (!due.length) return 0;
    const ids = await storeIds();
    const used = new Set((await Promise.all(ids.map((id) => loadSt(id)))).map((x) => x && x.arcNs).filter(Boolean));
    await Promise.all(due.map(async (ns) => {
      if (!used.has(ns)) await Promise.all([store.del(ARC(ns)), store.del(ARCIX(ns))]);
      await store.hdel(ARCGONE, ns);
    }));
    return due.length;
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
  // j：每個 token 自己的編號，登出時只讓這一個失效
  const issue = async (st, s, meta, at) => {
    const j = crypto.randomBytes(9).toString('base64url');
    return (await tokens()).issue(meta ? {
      sid: s.id, tv: s.tv || 1, c: meta.epoch, at, j,
    } : {
      sid: s.id, tv: s.tv || 1, c: st.epoch, j,
    }, TTL);
  };
  const revoked = (j) => `ros:revoked:${j}`;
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
      me: sid, state: L.visible(st, sid, now()), pinTemp: !!(s && s.pinTemp), ...(s && s.pinShort ? { short: true } : {}), ...(meta ? { chain: storeInfo(meta, at) } : {}),
    };
  };
  const hqSession = (meta, states, m) => ({
    me: 'hq', hq: C.view(meta, states, now(), m.id), chain: hqInfo(meta, m), pinTemp: !!m.pinTemp, ...(m.pinShort ? { short: true } : {}),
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

  // 這個網址是哪個 Vercel 專案（它的正式網址）、哪種環境、哪一次部署（每次重新部署都會變），都不是機密
  const whereInfo = () => ({ project: env.VERCEL_PROJECT_PRODUCTION_URL || '', env: env.VERCEL_ENV || '', deployment: String(env.VERCEL_DEPLOYMENT_ID || '').slice(-8) });
  const setupKey = () => String(env.RESTAURANT_SETUP_KEY || '');
  const config = async () => {
    const st = await load();
    // 正式主機沒設開通碼：不能開通（誰先打開網址誰就變老闆），網頁改成提醒要去哪裡設定
    const noKey = !st && prodLike && !setupKey();
    const base = {
      ok: true,
      ready: !!st,
      store: st ? st.store.name : '',
      staff: st ? L.loginList(st) : [],
      persistent: store.kind !== 'memory',
      needKey: !st && !!setupKey(),
      ...(noKey ? { noKey: true, ...whereInfo() } : {}),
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
  // 還原備份：下載的備份檔包含分開存的 5 年每月紀錄，會比 1 MB 大；Vercel 一次請求最多 4.5 MB
  const big = express.json({ limit: '4mb' });
  const act = express.json({ limit: '300kb' }); // 動作：匯入檔案一次最多 2,000 列
  const hook = express.json({ limit: '200kb', verify: (req, res, buf) => { req.rawBody = buf; } }); // LINE 簽章要原始內容
  const parsers = { '/restore': big, '/line/webhook': hook, '/action': act };
  router.use((req, res, next) => (parsers[req.path] || small)(req, res, next));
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
    // where：這個網址是哪個 Vercel 專案（它的正式網址）、哪種環境、哪一次部署（每次重新部署都會變），都不是機密
    if (noDb) {
      res.status(503).json({
        ok: false, error: 'no_database', seen: databaseEnvNames(env), ...whereInfo(),
      });
      return;
    }
    next();
  });

  // 簽章對、沒過期的 token（還沒查有沒有登出、是不是還有效）
  async function bearer(req) {
    const mm = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    return mm ? (await tokens()).verify(mm[1]) : null;
  }
  const SHORT = 'PIN 現在至少要 6 位數字，請先改一組 6–8 位數字的新 PIN';
  // 還在用臨時 PIN（或舊的 4–5 位 PIN）：只能看資料、改 PIN
  const tempGate = (x, temp) => {
    if (x.pinTemp && !temp) throw new HttpError(403, x.pinShort ? SHORT : '請先把臨時 PIN 改成你自己的 PIN', 'pin_temp');
  };
  // 回傳 { st, s, t }（單店）、{ meta, at, st, s, t }（加盟連鎖的門市）或 { meta, at: 'hq', m, t }（總部人員）
  // temp：這個請求在臨時 PIN 時也可以用（看資料、改 PIN、登出所有裝置）
  async function auth(req, temp = false) {
    const t = await bearer(req);
    if (!t || (t.j && (await store.getJson(revoked(t.j), now())))) throw new HttpError(401, '請重新登入');
    const meta = await loadMeta();
    const gone = () => { throw new HttpError(401, '請重新登入'); };
    if (!meta) {
      if (t.at && t.at !== 's1') gone();
      const st = await load();
      const s = st && st.staff.find((x) => x.id === t.sid && x.active);
      if (!s || (s.tv || 1) !== t.tv || st.epoch !== t.c) gone();
      tempGate(s, temp);
      return { st, s, t };
    }
    if (meta.epoch !== t.c) gone();
    const at = t.at || 's1';
    if (at === 'hq') {
      const m = meta.team.find((x) => x.id === t.sid && x.active !== false);
      if (!m || (m.tv || 1) !== t.tv) gone();
      tempGate(m, temp);
      return {
        meta, at, m, t,
      };
    }
    if (!meta.stores.some((x) => x.id === at)) gone();
    const st = await loadSt(at);
    const s = st && st.staff.find((x) => x.id === t.sid && x.active);
    if (!s || (s.tv || 1) !== t.tv) gone();
    tempGate(s, temp);
    return {
      meta, at, st, s, t,
    };
  }
  // 限流、PIN 嘗試次數用的「是誰」：第一家店沿用單店時期的寫法
  const whoKey = (at, sid) => (!at || at === 's1' ? sid : `${at}:${sid}`);
  const whoId = (a) => (a.m ? `hq:${a.m.id}` : whoKey(a.at, a.s.id));
  const pinOf = (v) => {
    const p = String(v == null ? '' : v);
    if (!PIN.test(p)) throw new HttpError(400, 'PIN 要 6–8 位數字');
    return p;
  };

  /* ---------- 猜 PIN 的防護（規則見最上面 RULES）。who：whoKey(at, sid)，總部人員是 hq:<id> ---------- */
  const waitText = (ms) => {
    const sec = Math.max(1, Math.ceil(ms / 1000));
    if (sec < 60) return `${sec} 秒`;
    return sec <= 5400 ? `${Math.ceil(sec / 60)} 分鐘` : `${Math.ceil(sec / 3600)} 小時`;
  };
  const wait429 = (until, msg) => new HttpError(429, msg(waitText(until - now())), 'locked', { retryAfter: Math.max(1, Math.ceil((until - now()) / 1000)) });
  const failKey = (who, net) => `ros:pin-fail:${who}:${net}`; // { n 連續錯幾次, until 停到幾點, told 通知過了沒, u 重設記號 }
  const dayKey = (who, u) => `ros:pin-day:${who}:${u}`; // 一天的上限到了：{ until }
  const netsKey = (who) => `ros:pin-ok:${who}`; // 這個人登入成功過的網路（最近 8 個）
  const unlockKey = (who) => `ros:pin-unlock:${who}`; // 重設 PIN 的記號 { id }：記號不同的錯誤次數、停用、一天的上限全部不算
  async function unlockPin(who) {
    await store.setJson(unlockKey(who), { id: crypto.randomBytes(6).toString('hex'), at: now() }, 2 * 86400, now());
  }
  const knownNet = async (who, net) => ((await store.getJson(netsKey(who), now())) || []).includes(net);
  async function rememberNet(who, net) {
    const list = ((await store.getJson(netsKey(who), now())) || []).filter((x) => x !== net);
    list.unshift(net);
    await store.setJson(netsKey(who), list.slice(0, 8), 60 * 86400, now());
  }
  // 寫通知給那家店的店長和老闆（同一種、同一個人一小時／一天最多一則，免得被灌爆）；寫不進去也不影響登入。總部人員不寫
  async function securityNote(at, who, notes) {
    if (at === 'hq') return;
    try {
      const keep = (await Promise.all(notes.map(async ([kind, text]) => ((await store.claimOnce(`ros:pin-note:${kind}:${who}`, kind === 'day' ? 86400 : 3600, now())) ? text : '')))).filter(Boolean);
      if (!keep.length) return;
      await locked(async () => {
        const x = await loadStore(at || 's1');
        if (!x) return;
        keep.forEach((text) => L.systemNote(x.st, text, now()));
        await persist(x.meta, x.at, x.st);
      });
    } catch (e) { warn('安全通知沒有寫進去：', e.message); }
  }
  // 記一次 PIN 錯誤，回傳這次要停幾分鐘（0＝不用停）
  async function pinFailed(acct, at, who, net, fail) {
    fail.n += 1;
    const lockMin = fail.n >= R.lockAt ? Math.min(R.lockMaxMin, 2 ** (fail.n - R.lockAt)) : 0;
    fail.until = lockMin ? now() + lockMin * 60e3 : 0;
    const notes = [];
    if (acct && lockMin >= R.noteMin && !fail.told) {
      fail.told = true;
      notes.push(['lock', `【安全】有人在同一個網路連續輸錯 ${acct.name} 的 PIN ${fail.n} 次，那個網路先停止登入 ${lockMin} 分鐘。如果不是本人，請他換一組新的 PIN，或到「人員」幫他重設。`]);
    }
    await store.setJson(failKey(who, net), fail, 86400, now());
    const day = await store.hit(`ros:rl:pin-day:${who}:${fail.u || ''}`, 86400, now());
    if (day >= R.dayMax && !(await store.getJson(dayKey(who, fail.u || ''), now()))) {
      await store.setJson(dayKey(who, fail.u || ''), { until: now() + 86400e3 }, 86400, now());
      warn(`${who} 的 PIN 一天錯了 ${day} 次，24 小時內只接受登入成功過的網路`);
      if (acct) notes.push(['day', `【安全】${acct.name} 的 PIN 今天已經輸錯 ${day} 次（來自不同網路），接下來 24 小時只能從他登入成功過的網路登入。如果不是本人在試，請他換一組新的 PIN，或到「人員」幫他重設。`]);
    }
    if (notes.length) await securityNote(at, who, notes);
    return lockMin;
  }

  router.get('/config', h(async (req, res) => { res.json(await config()); }));

  router.get('/health', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      await store.getJson('ros:ping', now());
      res.json({ ok: true, persistent: store.kind !== 'memory' });
    } catch (e) {
      console.warn('[ros] health:', e && e.message);
      res.status(503).json({ ok: false, error: 'db' });
    }
  });

  router.post('/setup', h(async (req, res) => {
    await limit(`setup:${bucket(req)}`, 10, 3600);
    const b = req.body || {};
    // 正式主機一定要開通碼：沒設的話，新部署或清除資料後誰先打開網址誰就變老闆
    if (prodLike && !setupKey()) throw new HttpError(403, '伺服器還沒設定開通碼（RESTAURANT_SETUP_KEY），暫時不能開通', 'no_setup_key', whereInfo());
    if (setupKey() && !safeEqual(String(b.key || ''), setupKey())) throw new HttpError(403, '開通碼不對');
    const pin = pinOf(b.pin);
    if (!String(b.store || '').trim() || !String(b.name || '').trim()) throw new HttpError(400, '請填門市名稱和你的名字');
    const sample = b.sample ? await tempPins(L.SAMPLE_N) : [];
    const out = await locked(async () => {
      if (await load()) throw new HttpError(409, '這家店已經開通了，請重新整理後登入');
      const st = L.create({
        store: b.store, ownerName: b.name, ownerPin: await hashPassword(pin), sample: !!b.sample, samplePins: sample.map((x) => x.hash),
      }, now());
      st.epoch = crypto.randomBytes(9).toString('base64url');
      await saveSt('s1', st);
      return st;
    });
    // 範例員工的臨時 PIN：只在這次回應給老闆看一次，伺服器只存雜湊
    const temp = out.staff.slice(1).map((s, i) => ({
      id: s.id, name: s.name, title: s.title, pin: sample[i] && sample[i].pin,
    })).filter((x) => x.pin);
    res.status(201).json({ token: await issue(out, out.staff[0]), ...session(out, out.staff[0].id), tempPins: temp });
  }));

  router.post('/login', h(async (req, res) => {
    const b = req.body || {};
    const sid = String(b.sid || '').slice(0, 12);
    const meta = await loadMeta();
    const at = meta ? String(b.at || 's1').slice(0, 8) : null;
    const pin = String(b.pin == null ? '' : b.pin).slice(0, 8);
    const net = bucket(req);
    await limit(`login:${net}`, 40, 600);
    const who = at === 'hq' ? `hq:${sid}` : whoKey(at, sid);
    // 同一個人、同一個網路一次只檢查一個 PIN：同時送一堆也是一個一個算，停用時間不會被繞過
    const busy = `ros:pin-busy:${who}:${net}`;
    if (!(await store.claimOnce(busy, 15, now()))) throw new HttpError(429, '上一次登入還在檢查，請等一下再按', 'busy', { retryAfter: 2 });
    try {
      const unlocked = await store.getJson(unlockKey(who), now());
      const u = unlocked ? unlocked.id : '';
      let fail = (await store.getJson(failKey(who, net), now())) || { n: 0, until: 0, u };
      if ((fail.u || '') !== u) fail = { n: 0, until: 0, u }; // 重設 PIN 之前的錯誤不算
      if (fail.until > now()) throw wait429(fail.until, (w) => `PIN 錯太多次，請 ${w}後再試`);
      const ban = await store.getJson(dayKey(who, u), now());
      if (ban && ban.until > now() && !(await knownNet(who, net))) {
        throw wait429(ban.until, (w) => `這個帳號今天 PIN 錯太多次，為了安全，${w}內不能從新的網路登入；在平常登入的地方（例如店裡的網路）還是可以登入`);
      }
      let st = null;
      let acct = null;
      if (at === 'hq') acct = meta.team.find((x) => x.id === sid && x.active !== false) || null;
      else {
        if (!meta) st = await load();
        else if (meta.stores.some((x) => x.id === at)) st = await loadSt(at);
        acct = (st && st.staff.find((x) => x.id === sid && x.active)) || null;
      }
      // 找不到這個人也照樣算一次雜湊，回應時間一樣
      const ok = await verifyPassword(pin, acct ? acct.pin : DUMMY_HASH);
      if (!acct || !ok) {
        const lockMin = await pinFailed(acct, at, who, net, fail);
        const left = R.lockAt - fail.n;
        let msg = 'PIN 不對';
        if (lockMin) msg = `PIN 不對。錯太多次，請 ${lockMin} 分鐘後再試`;
        else if (left <= 2) msg = `PIN 不對（再錯 ${left} 次要等 1 分鐘）`;
        throw new HttpError(401, msg);
      }
      if (acct.pinTemp && PUBLIC_PINS.includes(pin)) {
        throw new HttpError(403, '這組 PIN 是以前公開的範例 PIN，為了安全不能再用來登入。請店長或老闆到「人員」→ 編輯 → 重設 PIN，給你一組新的。', 'pin_public');
      }
      await store.del(failKey(who, net));
      await rememberNet(who, net);
      // 改版前的 4–5 位 PIN：還能登入，但跟臨時 PIN 一樣，先改成 6–8 位數才能用（這個人所有裝置都一樣）
      const short = pin.length < 6 && !acct.pinShort;
      if (at === 'hq') {
        let cur = meta;
        if (short) {
          cur = await locked(async () => {
            const x = await loadMeta();
            const p = x && x.team.find((y) => y.id === sid && y.active !== false);
            if (p && p.pin === acct.pin) { Object.assign(p, { pinTemp: true, pinShort: true }); await store.setJson(CKEY, x); }
            return x;
          });
        }
        const m = cur && cur.team.find((x) => x.id === sid && x.active !== false);
        if (!m) throw new HttpError(401, '請重新登入');
        res.json({ token: await issue(null, m, cur, 'hq'), ...hqSession(cur, await loadAll(cur), m) });
        return;
      }
      let cur = st;
      if (short) {
        cur = await locked(async () => {
          const x = meta ? await loadSt(at) : await load();
          const p = x && x.staff.find((y) => y.id === sid && y.active);
          if (p && p.pin === acct.pin) { Object.assign(p, { pinTemp: true, pinShort: true }); await persist(meta, at, x); }
          return x;
        });
      }
      const s = cur && cur.staff.find((x) => x.id === sid && x.active);
      if (!s) throw new HttpError(401, '請重新登入');
      res.json({ token: await issue(cur, s, meta, at), ...session(cur, s.id, meta, at) });
    } finally { await store.clearFlag(busy); }
  }));

  // 登出：這個 token 記成已登出（保留到它本來過期的時候）。all：這個人的 token 版本加一，所有裝置都要重新登入
  router.post('/logout', h(async (req, res) => {
    const t = await bearer(req);
    if (!t) { res.json({ ok: true }); return; }
    if ((req.body || {}).all) {
      const first = await auth(req, true);
      await locked(async () => {
        const a = await auth(req, true);
        if (a.m) {
          const m = a.meta.team.find((x) => x.id === a.m.id);
          m.tv = (m.tv || 1) + 1;
          await store.setJson(CKEY, a.meta);
          return;
        }
        const s = a.st.staff.find((x) => x.id === a.s.id);
        s.tv = (s.tv || 1) + 1;
        L.logIt(a.st, now(), s.name, `${s.name} 登出所有裝置`, ['每一台裝置都要重新登入']);
        a.st.rev = (a.st.rev || 0) + 1;
        await persist(a.meta, a.at, a.st);
      });
      res.json({ ok: true, all: true, who: first.m ? first.m.id : first.s.id });
      return;
    }
    if (t.j) await store.setJson(revoked(t.j), 1, Math.max(60, t.exp - Math.floor(Date.now() / 1000)), now());
    res.json({ ok: true });
  }));

  router.get('/state', h(async (req, res) => {
    // 每 20 秒自動同步、手上的版本沒變：只讀一個很小的版本號（資料庫一個指令），不用每台裝置每次都把整家店讀出來。
    // 這裡只回「沒變」，不給任何資料；被停用、改 PIN 都會讓版本變，下一次就走完整檢查（回 401）
    if (req.query.rev != null) {
      const t = await bearer(req);
      const id = t && t.at !== 'hq' ? t.at || 's1' : '';
      if (id) {
        const rev = await store.getJson(fastKey(id), now());
        if (rev != null && String(rev) === String(req.query.rev)) { res.json({ same: true, rev }); return; }
      }
    }
    const a = await auth(req, true); // 臨時 PIN 也看得到資料（畫面會先要他改 PIN）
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
        const b = await auth(req, true);
        if (await tickStore(b.st, b.at)) await persist(b.meta, b.at, b.st);
        return b;
      });
      res.json(session(out.st, a.s.id, out.meta, out.at));
      return;
    }
    await store.setJson(fastKey(a.at || 's1'), a.st.rev || 0, R.fastSec, now());
    if (req.query.rev != null && String(a.st.rev) === String(req.query.rev)) { res.json({ same: true, rev: a.st.rev }); return; }
    res.json(session(a.st, a.s.id, a.meta, a.at));
  }));

  // 臨時 PIN 時只能做的操作：改自己的 PIN
  const TEMP_OK = ['setPin', 'hqMyPin'];
  router.post('/action', h(async (req, res) => {
    const b = req.body || {};
    const type = String(b.type || '').slice(0, 30);
    const temp = TEMP_OK.includes(type);
    const first = await auth(req, temp);
    await limit(`act:${whoId(first)}`, 120, 60);
    const arg = b.arg && typeof b.arg === 'object' && !Array.isArray(b.arg) ? { ...b.arg } : {};
    // PIN 雜湊一律在伺服器算：外面送來的 pinHash 直接丟掉（不然可以把別人的 PIN 換成自己知道的雜湊）
    delete arg.pinHash;
    if (arg.pin != null && arg.pin !== '') arg.pinHash = await hashPassword(pinOf(arg.pin));
    delete arg.pin;
    // 總部人員：一次改總部資料和受影響的門市（開店、對帳、巡店、SOP／菜單同步、出貨……）
    if (first.m) {
      if (!/^hq[A-Z]/.test(type)) throw new HttpError(400, '總部不能做門市的操作');
      const out = await locked(async () => {
        const { meta, m } = await auth(req, temp);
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
      // 總部幫人重設 PIN：解除他在每個網路的停用
      if (arg.pinHash && type === 'hqTeam' && arg.id) await unlockPin(`hq:${String(arg.id).slice(0, 12)}`);
      if (arg.pinHash && type === 'hqOwnerPin' && arg.store) {
        const x = out.states[String(arg.store)];
        const o = x && x.staff.find((y) => y.role === 'owner' && y.active);
        if (o) await unlockPin(whoKey(String(arg.store), o.id));
      }
      const extra = out.me && out.me.active !== false && (out.me.tv || 1) !== out.tv ? { token: await issue(null, out.me, out.meta, 'hq') } : {};
      res.json({ msg: out.r.msg, ...extra, ...hqSession(out.meta, out.states, out.me) });
      return;
    }
    if (/^hq[A-Z]/.test(type)) throw new HttpError(403, '這是總部的操作，請用總部人員登入');
    if (type === 'revImport') throw new HttpError(403, '評論要從 Google 同步（評論頁的「立即同步」），不能自己送');
    const out = await locked(async () => {
      const {
        st, s, meta, at,
      } = await auth(req, temp); // 拿到鎖之後重新讀，避免蓋掉別人剛存的
      const tv = s.tv || 1;
      L.tick(st, now()); // 時間到了的事先做（自動發布、提醒、徵人結束），再做這次的操作
      const msg = L.act(st, type, arg, s.id, now());
      await sendOut(st, at); // 發布班表、徵人、提醒……產生的信和 LINE
      await persist(meta, at, st);
      return {
        st, msg, me: st.staff.find((x) => x.id === s.id), tv, meta, at,
      };
    });
    // 店長或老闆幫某人重設 PIN：解除他在每個網路的停用和一天的上限（店裡共用 Wi-Fi 有人一直猜時用）
    if (type === 'staffSave' && arg.id && arg.pinHash) await unlockPin(whoKey(out.at, String(arg.id).slice(0, 12)));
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
      await persist(meta, at, st);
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
    try { const n = await arcGc(); if (n) did.push({ at: 'arc', msg: `清除資料 30 天後刪掉 ${n} 家店的舊月份` }); } catch (e) { warn('舊月份清理失敗', e && e.message); }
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
    await limit(`upgrade:${a.s.id}`, 5, 600);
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

  // 把單店換成 obj（備份檔或自動備份）：換之前先備份現在的；PIN 沿用現在的帳號，新出現的人給隨機臨時 PIN
  async function replaceWith(obj, s, why) {
    // 備份裡新出現的人：每人一組隨機臨時 PIN（明碼只在這次回應裡給老闆看一次）
    const pool = await tempPins(Math.min(obj.staff.filter((x) => x.active).length, 200));
    const given = [];
    const out = await locked(async () => {
      const cur = await load();
      if (await loadMeta()) throw new HttpError(409, '加盟連鎖不能用單店的備份檔還原');
      obj.staff.forEach((x) => {
        const old = cur && cur.staff.find((y) => y.id === x.id);
        delete x.hasPin;
        // PIN、登入版本、還要不要改 PIN 都跟著現在的帳號，不採用備份檔裡的
        if (old) {
          Object.assign(x, { pin: old.pin, tv: old.tv || 1, pinTemp: !!old.pinTemp });
          if (old.pinShort) x.pinShort = true; else delete x.pinShort;
          return;
        }
        const t = pool.shift() || { pin: '', hash: DUMMY_HASH };
        Object.assign(x, { pin: t.hash, tv: 1, pinTemp: true });
        delete x.pinShort;
        if (x.active && t.pin) {
          given.push({
            id: x.id, name: x.name, title: x.title, pin: t.pin,
          });
        }
      });
      const me = obj.staff.find((x) => x.id === s.id && x.active && x.role === 'owner');
      if (!me) throw new HttpError(400, '備份裡沒有你的老闆帳號，不能用這個帳號還原');
      obj.epoch = cur ? cur.epoch : crypto.randomBytes(9).toString('base64url');
      obj.rev = (cur ? cur.rev : 0) + 1;
      try { L.derive(obj, s.id, now()); } catch (e) { throw new HttpError(400, '備份檔內容有問題，沒有還原'); }
      // 安全網：現在的資料先存一份，存不了就不換
      await backup('s1', cur, why);
      await arcSync(obj);
      // 換成另一份資料（下載的備份檔另外有一份完整的舊月份）：現在的舊月份 30 天後刪；這段時間內按「從自動備份還原」換回來還找得到
      if (cur && cur.arcNs && cur.arcNs !== obj.arcNs) await arcForget(cur);
      await saveSt('s1', obj);
      return obj;
    });
    return { out, given };
  }

  // 讀回分開存的舊月份（紀錄下載選到舊月份、看更早的薪資單、老闆下載備份）
  router.get('/arc', h(async (req, res) => {
    const a = await auth(req, true);
    if (a.m) throw new HttpError(400, '總部沒有每月紀錄，請用門市的帳號');
    await limit(`arc:${whoId(a)}`, 60, 600);
    // 指定哪幾個月（不用起訖：中間有已經讀過的月份時，一段起訖可能超過 12 個月，多的會被切掉）
    const want = String(req.query.m || '').split(',').filter(Boolean);
    if (!want.length || want.length > 12 || want.some((m) => !/^\d{4}-\d{2}$/.test(m))) throw new HttpError(400, '月份不對（一次 1–12 個月，例如 2024-03）');
    const yms = [...new Set(want)].filter((m) => a.st.arcCold && a.st.arcCold[m]).sort(); // 沒有的月份（例如超過 5 年刪掉了）不回
    if (!yms.length || !NS_RE.test(a.st.arcNs || '')) { res.json({ yms: [], months: {} }); return; }
    const got = await store.hmgetJson(ARC(a.st.arcNs), yms);
    const full = { ...a.st };
    L.ARC_KEYS.forEach((k) => { full[k] = JSON.parse(JSON.stringify(a.st[k] || {})); });
    yms.forEach((m, i) => L.arcPut(full, m, got[i]));
    const vis = L.visible(full, a.s.id, now()); // 跟主資料一樣的規則：員工只看得到自己的打卡、請假、薪資單，看不到進貨
    res.json({ yms, months: L.arcPick(vis, yms) });
  }));

  router.post('/restore', h(async (req, res) => {
    const { s, meta } = await auth(req);
    if (meta) throw new HttpError(409, '加盟連鎖不能用單店的備份檔還原（會蓋掉總部的對帳、巡店和 SOP 紀錄）');
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以還原備份');
    const obj = req.body && req.body.state;
    const bad = L.checkBackup(obj);
    if (bad) throw new HttpError(400, `這不是這個系統的備份檔，或檔案不完整（${bad}），沒有還原`);
    delete obj.demo; // 試用模式下載的範例資料：還原成正式資料
    const { out, given } = await replaceWith(obj, s, 'restore');
    res.json({ ...session(out, s.id), tempPins: given });
  }));

  // 自動備份清單（老闆）
  router.get('/backups', h(async (req, res) => {
    const { s, meta } = await auth(req);
    if (meta) throw new HttpError(409, '加盟連鎖的自動備份請聯絡負責系統的人還原');
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以看自動備份');
    const list = (await store.getJson(baksKey('s1'), now())) || [];
    res.json({
      list: list.map((b) => ({
        key: b.key, at: b.at, why: b.why, rev: b.rev, size: b.size,
      })),
    });
  }));
  // 從自動備份還原：老闆再輸入一次 PIN
  router.post('/backups/restore', h(async (req, res) => {
    const { s, meta } = await auth(req);
    if (meta) throw new HttpError(409, '加盟連鎖的自動備份請聯絡負責系統的人還原');
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以還原');
    await limit(`bakrestore:${s.id}`, 5, 600);
    const b = req.body || {};
    if (!(await verifyPassword(String(b.pin || '').slice(0, 8), s.pin))) throw new HttpError(403, 'PIN 不對');
    const list = (await store.getJson(baksKey('s1'), now())) || [];
    const hit = list.find((x) => x.key === String(b.key || ''));
    const obj = hit ? await store.getJson(hit.key, now()) : null;
    if (!obj) throw new HttpError(404, '找不到這份備份（可能已經過期）');
    const { out, given } = await replaceWith(obj, s, 'undo');
    res.json({ ...session(out, s.id), tempPins: given });
  }));

  router.post('/wipe', h(async (req, res) => {
    const a = await auth(req);
    const pin = String((req.body || {}).pin || '').slice(0, 8);
    if (a.meta) {
      // 加盟連鎖：只有總部管理可以清除，總部和每一家店一起清
      if (!a.m) throw new HttpError(403, '加盟連鎖要由總部管理清除資料');
      if (a.m.role !== 'admin') throw new HttpError(403, '只有總部管理可以清除資料');
      await limit(`wipe:hq:${a.m.id}`, 5, 600);
      if (!(await verifyPassword(pin, a.m.pin))) throw new HttpError(403, 'PIN 不對');
      await locked(async () => {
        const cur = await loadMeta();
        if (!cur || cur.epoch !== a.meta.epoch) return;
        // 安全網：總部和每一家店先各存一份（存不了就不清）
        await backup('hq', cur, 'wipe');
        await Promise.all(cur.stores.map(async (s) => { const x = await loadSt(s.id); await backup(s.id, x, 'wipe'); await arcForget(x); }));
        await Promise.all(cur.stores.map((s) => Promise.all([store.del(stKey(s.id)), store.del(fastKey(s.id))])));
        await store.del(RKEY);
        await store.del(CKEY);
      });
      res.json({ ok: true });
      return;
    }
    const { st, s } = a;
    if (s.role !== 'owner') throw new HttpError(403, '只有老闆可以清除資料');
    await limit(`wipe:${s.id}`, 5, 600);
    if (!(await verifyPassword(pin, s.pin))) throw new HttpError(403, 'PIN 不對');
    await locked(async () => {
      const cur = await load();
      if (cur && cur.epoch === st.epoch) {
        await backup('s1', cur, 'wipe'); // 安全網：存不了就不清
        await arcForget(cur);
        await Promise.all([store.del(KEY), store.del(RKEY), store.del(fastKey('s1'))]);
      }
    });
    res.json({ ok: true });
  }));

  return router;
}
