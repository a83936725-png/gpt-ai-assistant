/* 餐廳營運中樞：打包（改了 restaurant-os/js 或 css 之後跑 npm run ros:build）
   1. js/ 的原始檔照順序合併、去掉註解和空白，存成一個帶版本號的檔案 js/app.<版本>.js：
      手機只要下載一個檔（原本 28 個），傳輸量約少三成；版本號跟著內容變，所以可以讓瀏覽器長期快取。
   2. index.html 的 <script> 換成這個檔，css 加上 ?v=<版本>。
   3. 產生 sw.js（離線快取）：第二次打開直接用手機裡存的檔案；沒網路也打得開，打卡先記下來、連上網路再補傳。
   原始檔還是在 js/（單元測試直接讀原始檔）；tests/build.test.js 檢查打包檔是不是最新的。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// 只有打包時用（開發用套件），網站和伺服器執行時不需要
// eslint-disable-next-line import/no-extraneous-dependencies
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..', 'restaurant-os');
// 載入順序（後面的檔案用到前面的）
const FILES = [
  'data.js', 'features.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js',
  'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-cal.js', 'live-advice.js',
  'live-views.js', 'live-views-sched.js', 'live-views-biz.js', 'xls.js', 'live-plus-views.js', 'live-cal-views.js', 'live-law-views.js', 'live-habit.js',
  'live-autoanim.js', 'live-chain.js', 'live-chain-ops.js', 'live-hq.js', 'live-hq-ops.js', 'live-app.js', 'live-fx.js',
];
// 離線時也要打得開的檔案（相對於 restaurant-os/）
const FONTS = ['fonts/barlow-sc-500.woff2', 'fonts/barlow-sc-600.woff2', 'fonts/barlow-sc-700.woff2'];
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function build() {
  const src = FILES.map((f) => read(`js/${f}`)).join('\n;\n');
  const { code } = esbuild.transformSync(src, {
    minifyWhitespace: true, minifySyntax: true, charset: 'utf8', target: 'es2020', legalComments: 'none',
  });
  const js = hash(code);
  const css = hash(read('css/app.css'));
  const files = { [`js/app.${js}.js`]: code };
  const tag = `<script src="js/app.${js}.js" defer></script>`;
  const html = read('index.html')
    .replace(/<script src="js\/app\.[0-9a-f]+\.js" defer><\/script>/, tag)
    .replace(/href="css\/app\.css(\?v=[0-9a-f]+)?"/, `href="css/app.css?v=${css}"`);
  const shell = ['index.html', `js/app.${js}.js`, `css/app.css?v=${css}`, ...FONTS, 'manual.html', 'js/features.js'];
  const sw = `/* 離線快取：scripts/ros-build.cjs 產生，不要手改。版本 ${js}-${css} */
const CACHE = 'ros-${js}-${css}';
const SHELL = ${JSON.stringify(shell)};
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('ros-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 網頁：先拿網路上最新的；3 秒內沒拿到（沒網路、太慢）就用手機裡存的那份
async function page(req, key) {
  const c = await caches.open(CACHE);
  const net = fetch(req).then((res) => { if (res.ok && res.type === 'basic') c.put(key, res.clone()); return res; });
  const res = await Promise.race([net.catch(() => null), new Promise((ok) => { setTimeout(ok, 3000, null); })]);
  return res || (await c.match(key)) || net;
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || u.pathname.includes('/api/')) return; // 店裡的資料一律走網路，不快取
  const base = self.registration.scope;
  if (req.mode === 'navigate') {
    const p = u.pathname.slice(new URL(base).pathname.length);
    if (p === '' || p === 'index.html') e.respondWith(page(req, base + 'index.html'));
    else if (p === 'manual.html') e.respondWith(page(req, base + 'manual.html'));
    return;
  }
  // 程式、樣式、字型：檔名或網址帶版本號，存著的就是對的
  if (!/\\/(js|css|fonts)\\//.test(u.pathname)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok && res.type === 'basic') c.put(req, res.clone()); return res; }))));
});
`;
  return {
    js, css, code, html, sw, files,
  };
}

function write() {
  const b = build();
  fs.readdirSync(path.join(ROOT, 'js')).filter((f) => /^app\.[0-9a-f]+\.js$/.test(f) && f !== `app.${b.js}.js`).forEach((f) => fs.unlinkSync(path.join(ROOT, 'js', f)));
  Object.entries(b.files).forEach(([f, s]) => fs.writeFileSync(path.join(ROOT, f), s));
  fs.writeFileSync(path.join(ROOT, 'index.html'), b.html);
  fs.writeFileSync(path.join(ROOT, 'sw.js'), b.sw);
  const raw = FILES.reduce((n, f) => n + Buffer.byteLength(read(`js/${f}`)), 0);
  console.log(`js/app.${b.js}.js：${FILES.length} 個檔 ${Math.round(raw / 1024)} KB → ${Math.round(Buffer.byteLength(b.code) / 1024)} KB；css ?v=${b.css}`);
}

module.exports = { FILES, build, ROOT };
if (require.main === module) write();
