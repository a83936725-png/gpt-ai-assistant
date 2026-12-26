/* 重新截「系統操作畫面」和「每張資料表在系統裡的樣子」，存成 event-os/guide/img/*.webp。
 * 畫面改版後跑一次，營運總彙整網站、圖文版、公司藍圖的截圖就會跟著更新。
 *
 * 1. 開一個空的開發伺服器（記憶體資料庫，關掉就清空）：
 *      APP_PORT=3999 NODE_ENV=development node api/index.js
 * 2. 另開一個終端機：
 *      node event-os/tools/screens.cjs [http://localhost:3999/event-os/]
 *
 * 需要 Playwright 和 Chromium。截哪些畫面照 js/diagrams.js 的 SCREENS 和 js/tables.js 的 TABLES，
 * 兩邊有新的項目但這裡沒寫怎麼截，會直接報錯。 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:3999/event-os/';
const OUT = path.join(__dirname, '..', 'guide', 'img');
const ROOT = path.join(__dirname, '..');
const EV = 'e13'; // 示範資料裡「已簽約」的抓周派對：需求單、報價、物資、流程表、跟期都有
const EV_PHOTOS = 'e11'; // 已辦完、有照片的那一場
const TPL = 'tpl-zz';

// 讀 SCREENS 和 TABLES，確定每一項都有截圖方式
const ctx = { console, TextEncoder };
ctx.globalThis = ctx;
vm.createContext(ctx);
['js/core.js', 'js/seed.js', 'js/tables.js', 'js/diagrams.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
const { SCREENS } = ctx.EOS.D;
const TABLES = ctx.EOS.TABLES;

const card = (h) => ({ card: h });
const TABS = 'nav.tabs'; // 活動頁：捲到分頁列，畫面上看得到這一頁的內容
// 每個畫面：網址（#/...）或動作
const SHOT = {
  login: { setup: true },
  dash: { go: '#/' },
  'new-event': { go: '#/events', act: async (p) => { await p.click('[data-act=newEvent]'); await p.fill('#modal [name=title]', '陳家 抓周派對'); await p.waitForTimeout(250); } },
  'ev-info': { go: `#/event/${EV}/info` },
  'ev-form': { go: `#/event/${EV}/form`, at: TABS },
  'ev-money': { go: `#/event/${EV}/money`, at: TABS },
  'ev-tasks': { go: `#/event/${EV}/tasks`, at: TABS },
  'ev-crew': { go: `#/event/${EV}/crew`, at: TABS },
  'ev-supplies': { go: `#/event/${EV}/supplies`, at: TABS },
  'ev-rundown': { go: `#/event/${EV}/rundown`, at: TABS },
  calendar: { go: '#/calendar' },
  print: { go: `#/print/${EV}` },
  'ev-photos': { go: `#/event/${EV_PHOTOS}/photos`, at: TABS },
  reports: { go: '#/reports' },
  gallery: { go: '#/gallery' },
  events: { go: '#/events' },
  clients: { go: '#/clients' },
  vendors: { go: '#/vendors' },
  supplies: { go: '#/supplies' },
  purchases: { go: '#/supplies/buy' },
  templates: { go: '#/templates' },
  template: { go: `#/template/${TPL}` },
  staff: { go: '#/staff' },
  perms: { go: '#/perms' },
  settings: { go: '#/settings' },
  phone: { go: '#/', phone: true },
};
// 每張表：到哪一頁、截哪一塊（card＝標題開頭是這幾個字的卡片；沒寫就截畫面上方）
const TABLE = {
  clients: { go: '#/clients', el: '.table-wrap' },
  events: { go: '#/events', el: '.table-wrap' },
  event_form: { go: `#/event/${EV}/form`, ...card('客戶需求單') },
  event_quote: { go: `#/event/${EV}/money`, ...card('報價單') },
  event_costs: { go: `#/event/${EV}/money`, ...card('成本') },
  event_payments: { go: `#/event/${EV}/money`, ...card('收款紀錄') },
  event_supplies: { go: `#/event/${EV}/supplies`, ...card('物資清單') },
  event_crew: { go: `#/event/${EV}/crew`, ...card('外部廠商') },
  event_rundown: { go: `#/event/${EV}/rundown`, ...card('活動當天流程表') },
  event_tasks: { go: `#/event/${EV}/tasks`, el: 'section.card.phase', n: 2 },
  event_photos: { go: `#/event/${EV_PHOTOS}/photos`, ...card('照片') },
  vendors: { go: '#/vendors' },
  supplies: { go: '#/supplies', el: '.table-wrap' },
  purchases: { go: '#/supplies/buy', el: '.table-wrap' },
  templates: { go: '#/templates' },
  template_supplies: { go: `#/template/${TPL}`, ...card('物資清單') },
  template_rundown: { go: `#/template/${TPL}`, ...card('流程表') },
  template_quote: { go: `#/template/${TPL}`, ...card('報價項目') },
  template_costs: { go: `#/template/${TPL}`, ...card('預估成本') },
  staff: { go: '#/staff' },
  schedule: { go: '#/calendar' },
  fixed_costs: { go: '#/settings', ...card('每月固定成本') },
};
const missing = SCREENS.filter((s) => !SHOT[s.id]).map((s) => s.id).concat(TABLES.filter((t) => !TABLE[t.key]).map((t) => t.key));
if (missing.length) { console.error('這些還沒寫怎麼截：', missing.join(', ')); process.exit(1); }

const MAX_W = 1600; // 存檔寬度上限
const MAX_H = 1000; // 表格太長時只截上面這段

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch({
    env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    ...(proxy ? { proxy: { server: proxy, bypass: 'localhost,127.0.0.1' } } : {}),
  });
  // PNG 轉 WebP：交給瀏覽器的 canvas，不用另外裝套件
  const enc = await (await browser.newContext()).newPage();
  const save = async (name, png, maxW = MAX_W) => {
    const b64 = await enc.evaluate(async ([src, mw]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${src}`;
      await img.decode();
      const k = Math.min(1, mw / img.width);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.8).split(',')[1];
    }, [png.toString('base64'), maxW]);
    const buf = Buffer.from(b64, 'base64');
    fs.writeFileSync(path.join(OUT, `${name}.webp`), buf);
    console.log(`${name}.webp`, `${Math.round(buf.length / 1024)} KB`);
  };
  const errors = [];
  const open = async (opts) => {
    const c = await browser.newContext(opts);
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const settle = async (p) => { await p.waitForTimeout(400); await p.evaluate(() => document.fonts.ready); };
  const go = async (p, hash) => { await p.evaluate((h) => { location.hash = h; window.scrollTo(0, 0); }, hash); await settle(p); };
  const login = async (p) => {
    await p.waitForSelector('#loginForm');
    await p.selectOption('[name=sid]', 'st-owner');
    await p.fill('[name=pin]', '2468');
    await p.click('#loginForm button.primary');
    await p.waitForFunction(() => window.EOS.S.loggedIn());
  };

  // 開通（空的伺服器才看得到開通畫面），順便放示範資料
  const desk = { viewport: { width: 1240, height: 800 }, deviceScaleFactor: 1.5 };
  const page = await open(desk);
  if (!(await page.evaluate(() => window.EOS.S.ready))) {
    await page.fill('[name=company]', '小日子活動企劃');
    await page.fill('[name=name]', '王小美');
    await page.fill('[name=pin]', '2468');
    const demo = page.locator('[name=demo]');
    if (await demo.count() && !(await demo.isChecked())) await demo.check();
    await save('s-login', await page.screenshot());
    await page.click('#setupForm button.primary');
    await page.waitForFunction(() => window.EOS.S.loggedIn());
  } else {
    console.log('伺服器已經開通過，開通畫面改截登入畫面');
    await save('s-login', await page.screenshot());
    await login(page);
  }
  await settle(page);

  for (const s of SCREENS) {
    const r = SHOT[s.id];
    if (r.setup || r.phone) continue;
    await go(page, r.go);
    if (r.at) await page.evaluate((sel) => { const el = document.querySelector(sel); const top = document.getElementById('top'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - (top ? top.offsetHeight : 0) - 12); }, r.at);
    if (r.act) await r.act(page);
    await save(`s-${s.id}`, await page.screenshot());
    if (r.act) { await page.click('#modal [data-close]'); await page.waitForTimeout(300); }
  }

  for (const t of TABLES) {
    const r = TABLE[t.key];
    await go(page, r.go);
    let box;
    if (r.card || r.el) {
      const loc = r.card
        ? page.locator('section.card').filter({ has: page.locator('h3', { hasText: new RegExp(`^${r.card}`) }) }).first()
        : page.locator(r.el);
      const n = r.n || 1;
      const bb = [];
      for (let i = 0; i < n; i += 1) {
        const el = r.card ? loc : loc.nth(i);
        if (await el.count()) bb.push(await el.evaluate((e) => { const q = e.getBoundingClientRect(); return { x: q.left + window.scrollX, y: q.top + window.scrollY, width: q.width, height: q.height }; }));
      }
      if (!bb.length) throw new Error(`${t.key}：找不到 ${r.card || r.el}`);
      const x = Math.min(...bb.map((b) => b.x)) - 8;
      const y = Math.min(...bb.map((b) => b.y)) - 8;
      const r2 = Math.max(...bb.map((b) => b.x + b.width)) + 8;
      const b2 = Math.max(...bb.map((b) => b.y + b.height)) + 8;
      box = { x: Math.max(0, x), y: Math.max(0, y), width: r2 - Math.max(0, x), height: Math.min(MAX_H, b2 - Math.max(0, y)) };
    } else {
      const m = await page.locator('#main').boundingBox();
      box = { x: m.x, y: m.y, width: m.width, height: Math.min(760, m.height) };
    }
    await save(`t-${t.key}`, await page.screenshot({ clip: box, fullPage: true }), 1400);
  }

  // 手機
  const ph = await open({ ...devices['iPhone 13'] });
  await login(ph);
  await settle(ph);
  await save('s-phone', await ph.screenshot(), 780);

  await browser.close();
  console.log(errors.length ? `頁面錯誤：${errors.join(' | ')}` : '完成，沒有頁面錯誤');
  process.exit(errors.length ? 1 : 0);
})();
