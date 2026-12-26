/* 離線快取：scripts/ros-build.cjs 產生，不要手改。版本 edbdb56dae-30fe9eeeb2 */
const CACHE = 'ros-edbdb56dae-30fe9eeeb2';
const SHELL = ["index.html","js/app.edbdb56dae.js","css/app.css?v=30fe9eeeb2","fonts/barlow-sc-500.woff2","fonts/barlow-sc-600.woff2","fonts/barlow-sc-700.woff2","manual.html","js/features.js"];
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
  if (!/\/(js|css|fonts)\//.test(u.pathname)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok && res.type === 'basic') c.put(req, res.clone()); return res; }))));
});
