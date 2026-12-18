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
  res.send(image.buffer);
});

// 易家做媽媽：member API (mounted before the global JSON parser so its own 20 kb limit applies)
// + the static web app (on Vercel the static files are served by the CDN first)
app.use('/mom-app/api', createMomRouter());
// only the app itself is public: tests, internal docs and notes stay private (.vercelignore keeps them out of the
// Vercel deployment as well)
app.use('/mom-app', (req, res, next) => {
  if (/^\/(tests|docs)(\/|$)|\.(md|cjs|mjs)$|(^|\/)\./i.test(req.path)) { res.sendStatus(404); return; }
  next();
});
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
app.use('/restaurant-os', (req, res, next) => {
  if (/^\/(tests|docs)(\/|$)|\.(md|cjs|mjs)$|(^|\/)\./i.test(req.path)) { res.sendStatus(404); return; }
  next();
});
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
  const latestVersion = await fetchVersion();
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

if (config.APP_PORT) {
  app.listen(config.APP_PORT);
}

export default app;
