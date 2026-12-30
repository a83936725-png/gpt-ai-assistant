import express from 'express';
import path from 'path';
import { handleEvents, printPrompts } from '../app/index.js';
import { exportKnowledge } from '../app/knowledge/index.js';
import config from '../config/index.js';
import { validateLineSignature } from '../middleware/index.js';
import storage from '../storage/index.js';
import { fetchVersion, getVersion } from '../utils/index.js';
import { getStoredImage, setPublicOrigin } from '../utils/upload-image.js';
import { createMomRouter } from '../mom-api/index.js';
import { createRestaurantRouter } from '../restaurant-api/index.js';
import { createEventRouter } from '../event-api/index.js';
import { createVoiceRouter } from '../voice-api/index.js';
import instagram from '../instagram/index.js';
import ikigai, { sendPage, servesHome } from '../web/ikigai.js';

const app = express();

app.get('/images/:name', (req, res) => {
  const image = getStoredImage(req.params.name);
  if (!image) {
    res.sendStatus(404);
    return;
  }
  res.set('Content-Type', image.contentType);
  res.set('Cache-Control', 'public, max-age=3600');
  // AI-made SVGs are served from the same site as the web apps: never let one run script or load anything here
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
  res.send(image.buffer);
});

// 易家做媽媽：member API (mounted before the global JSON parser so its own 20 kb limit applies)
// + the static web app (on Vercel the static files are served by the CDN first)
// 載入失敗只關掉這個 API，不影響 LINE bot 與其他服務（和餐廳 API 一樣）
let momApi;
try {
  momApi = createMomRouter();
} catch (err) {
  console.error('[mom-api] disabled:', err && err.message);
  momApi = (req, res) => res.status(503).json({ error: 'unavailable' });
}
app.use('/mom-app/api', momApi);
// only the app itself is public: tests, internal docs and notes stay private (.vercelignore keeps them out of the
// Vercel deployment as well). The path is checked decoded, as express.static will read it (%64ocs = docs).
const PRIVATE_PATH = /^\/(tests|docs)(\/|$)|\.(md|cjs|mjs)$|(^|\/)\./i;
const hidePrivate = (req, res, next) => {
  let decoded;
  try { decoded = decodeURIComponent(req.path); } catch (err) { decoded = null; }
  if (decoded === null || PRIVATE_PATH.test(decoded)) { res.sendStatus(404); return; }
  next();
};
app.use('/mom-app', hidePrivate);
app.use('/mom-app', express.static(path.join(process.cwd(), 'mom-app')));

// 餐廳營運中樞：正式營運版的 API（全店共用一份資料，掛在全域 JSON parser 之前，用它自己的大小限制）
// + 靜態網站（正式營運版 index.html），測試與文件不公開
// 載入失敗（例如部署時少了檔案）只關掉這個 API，不影響 LINE bot 與其他服務
let restaurantApi;
try {
  restaurantApi = createRestaurantRouter();
} catch (err) {
  console.error('[restaurant-api] disabled:', err && err.message);
  restaurantApi = (req, res) => res.status(503).json({ ok: false, error: 'unavailable' });
}
app.use('/restaurant-os/api', restaurantApi);
app.use('/restaurant-os', hidePrivate);
app.use('/restaurant-os', express.static(path.join(process.cwd(), 'restaurant-os')));

// 活動企劃營運系統：全公司共用一份資料的 API（掛在全域 JSON parser 之前，用它自己的大小限制）
// + 靜態網站；測試與文件不公開。載入失敗只關掉這個 API，不影響 LINE bot 與其他服務
let eventApi;
try {
  eventApi = createEventRouter();
} catch (err) {
  console.error('[event-api] disabled:', err && err.message);
  eventApi = (req, res) => res.status(503).json({ ok: false, error: 'unavailable' });
}
// 防護：別的網站不能把系統嵌進去（防點擊詐騙）、瀏覽器不亂猜檔案類型、連到外面不帶完整網址。
// Vercel 上的靜態檔由 vercel.json 加同樣的標頭
app.use('/event-os', (req, res, next) => {
  res.set({
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "frame-ancestors 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});
app.use('/event-os/api', eventApi);
// 營運總彙整（有成本和價格）要登入才看得到；API 沒載入時網頁一律不給看
app.use('/event-os/guide', eventApi.guide || ((req, res, next) => {
  if (/^\/(?:[\w-]+\.html)?$/i.test(req.path)) { res.sendStatus(503); return; }
  next();
}));
app.use('/event-os', (req, res, next) => {
  if (/^\/(tests|docs)(\/|$)|\.(md|cjs|mjs)$|(^|\/)\./i.test(req.path)) { res.sendStatus(404); return; }
  next();
});
app.use('/event-os', express.static(path.join(process.cwd(), 'event-os')));

// 語音剪輯：用講的剪影片。影片在瀏覽器裡剪，伺服器只負責（預設關閉的）自動字幕辨識
app.use('/voice-cut/api', createVoiceRouter());
app.use('/voice-cut', (req, res, next) => {
  if (/^\/(tests|docs)(\/|$)|\.(md|cjs|mjs)$|(^|\/)\./i.test(req.path)) { res.sendStatus(404); return; }
  next();
});
app.use('/voice-cut', express.static(path.join(process.cwd(), 'voice-cut')));

// The customer service knowledge base, for the staff Q&A page on the expo SOP site. It holds only
// what the bot already tells customers, so any site may read it.
app.get('/knowledge.json', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Cache-Control', 'public, max-age=300');
  res.json(exportKnowledge());
});

app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf.toString();
  },
}));

app.use('/ikigai', ikigai);

// Instagram comment-to-DM auto reply (see docs/INSTAGRAM-AUTOREPLY.zh-TW.md).
app.use('/instagram', instagram);

app.get('/', async (req, res) => {
  if (servesHome(req)) {
    sendPage(req, res);
    return;
  }
  if (config.APP_URL) {
    res.redirect(config.APP_URL);
    return;
  }
  const currentVersion = getVersion();
  // GitHub 連不上時照樣回 OK，不讓首頁卡住
  const latestVersion = await fetchVersion().catch(() => null);
  res.status(200).send({ status: 'OK', currentVersion, latestVersion });
});

app.post(config.APP_WEBHOOK_PATH, validateLineSignature, async (req, res) => {
  try {
    const protocol = (req.get('x-forwarded-proto') || req.protocol).split(',')[0].trim();
    setPublicOrigin(`${protocol}://${req.get('host')}`);
    await storage.initialize();
    await handleEvents(req.body.events);
    res.sendStatus(200);
  } catch (err) {
    console.error(err.message);
    res.sendStatus(500);
  }
  if (config.APP_DEBUG) printPrompts();
});

// 最後一道防線：任何路由沒接住的錯誤都在這裡記下來，回簡短的 JSON，不把錯誤細節送到瀏覽器
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number.isInteger(err && err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(`[${req.method} ${req.path}]`, err && (err.stack || err.message));
  if (res.headersSent) return;
  res.status(status).json({ error: status >= 500 ? 'server_error' : 'bad_request' });
});

// Express 4 does not catch errors thrown in async routes: log them instead of letting one request end the process
// (on Docker that would take the LINE bot and every other service down with it).
if (!process.listenerCount('unhandledRejection')) {
  process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err && (err.stack || err.message || err)));
}

if (config.APP_PORT) {
  app.listen(config.APP_PORT);
}

export default app;
