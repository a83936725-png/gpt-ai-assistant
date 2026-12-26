/* 手機版測試（Playwright，真實資料庫與伺服器；建議用正式版 next build && next start 來跑）
 * 從空的資料庫開始，全部在手機畫面上操作：開通、新增一列（尺寸、每公斤價格）、從 LINE 貼上、廠商回覆截圖、修改、
 * 複製給客戶、複製一列、篩選、貨物照片、快捷列與選單；再用 iPhone 8／iPhone SE（320 寬）／Pixel 7／Galaxy S8
 * 把每一頁打開，確認畫面不用左右滑、輸入框和「儲存」都在畫面裡。
 *
 * 用法（先重設本機資料庫）：
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/mobile node tests/e2e/mobile.mjs
 * 注意：這裡用 Chromium 模擬各款手機的螢幕大小與觸控；iPhone 實際的 Safari 引擎要用真手機再看一次。
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const require = createRequire(import.meta.url);
let chromium, devices;
try { ({ chromium, devices } = require('playwright')); } catch { ({ chromium, devices } = await import('playwright')); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const DB = process.env.DATABASE_URL;
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output', 'mobile');
if (!DB) { console.error('請設定 DATABASE_URL（本機資料庫）'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const ok = (c, m) => { if (!c) throw new Error(`檢查失敗：${m}`); console.log(`  ✔ ${m}`); };
const psql = (sql) => execFileSync('psql', [DB, '-Atc', sql], { encoding: 'utf8' }).trim();
const esc = (s) => s.replace(/"/g, '\\"');

const browser = await chromium.launch();
const errors = [];
const watch = (p) => {
  p.on('dialog', (d) => d.accept());
  p.on('pageerror', (e) => errors.push(`${p.url()}：${e.message.slice(0, 200)}`));
  p.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
  p.setDefaultTimeout(30_000);
};
const phoneCtx = async (name, extra = {}) => {
  const c = await browser.newContext({ ...devices[name], locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...extra });
  await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin }).catch(() => {});
  return c;
};

const ctx = await phoneCtx('iPhone 13');
const page = await ctx.newPage();
watch(page);
let n = 0;
const shot = (p, name) => p.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });

const field = (scope, label) => scope.locator(`xpath=.//label[normalize-space(text()[1])="${esc(label)}"]/parent::*`).first();
const textIn = (scope, label) => field(scope, label).locator('input:not([type=radio]), textarea').first();
const pick = (scope, group, option) => scope.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = (p = page) => p.locator('form').filter({ has: p.getByRole('button', { name: '儲存', exact: true }) }).first();
/** 尺寸／材積／件數是選填，平常收起來：要填時先打開 */
const openMore = (f) => f.getByRole('button', { name: '＋ 加尺寸 / 材積 / 件數（選填）', exact: true }).click();
const card = (text, p = page) => p.getByRole('button', { name: new RegExp(text) }).first();
const tabs = (p = page) => p.getByRole('navigation', { name: '快捷列' });
const settle = (p) => p.waitForLoadState('networkidle').catch(() => {});

/** 整個畫面不用左右滑；超出時列出是哪些東西太寬 */
async function fits(p, name) {
  const r = await p.evaluate((w) => {
    // 手機上內容太寬時，瀏覽器會整頁縮小（innerWidth 變大），所以用手機螢幕寬度來比
    const over = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, window.innerWidth) - w;
    const bad = [];
    if (over > 1) {
      for (const el of document.querySelectorAll('body *')) {
        const b = el.getBoundingClientRect();
        if (!b.width || b.right <= w + 1) continue;
        let a = el.parentElement;
        let clipped = false;
        while (a && a !== document.body) {
          const s = getComputedStyle(a);
          if (s.overflowX !== 'visible' && a.getBoundingClientRect().right <= w + 1) { clipped = true; break; }
          a = a.parentElement;
        }
        if (!clipped) bad.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 50)}"> 右邊到 ${Math.round(b.right)}`);
      }
    }
    return { over, w, bad: bad.slice(0, 4) };
  }, p.viewportSize().width);
  ok(r.over <= 1, `${name}：不用左右滑（寬 ${r.w}）${r.over > 1 ? `——超出 ${r.over}px：${r.bad.join('；')}` : ''}`);
}

/** 元素整個在畫面寬度裡（左右沒有被切掉） */
async function inside(p, loc, name) {
  const b = await loc.boundingBox();
  const w = p.viewportSize().width;
  ok(b && b.x >= -1 && b.x + b.width <= w + 1, `${name}在畫面裡（${b ? `${Math.round(b.x)}–${Math.round(b.x + b.width)}` : '找不到'} / ${w}）`);
}

/** 「儲存」固定在畫面下方，看得到、按得到 */
async function saveVisible(p, name) {
  const vh = p.viewportSize().height;
  const b = await btn(editor(p), '儲存').boundingBox();
  ok(b && b.y >= 0 && b.y + b.height <= vh + 1, `${name}：「儲存」固定在畫面下方，不用捲到底`);
}

const png = async (x = 0) => page.screenshot({ clip: { x, y: 0, width: 300, height: 220 } });

try {
  console.log('1. 在手機上開通系統');
  await page.goto(`${BASE}/`);
  await page.waitForURL(/\/setup/);
  await fits(page, '開通頁');
  await textIn(page, '系統名稱').fill('小三通管理系統');
  await textIn(page, '管理者帳號').fill('demo');
  await textIn(page, '姓名').fill('範例管理者');
  await textIn(page, '密碼').fill('Demo1234x');
  await textIn(page, '再輸入一次密碼').fill('Demo1234x');
  await btn(page, '開通系統').click();
  await page.waitForURL((u) => u.pathname === '/');
  await settle(page);
  await tabs().waitFor();
  await fits(page, '首頁');
  ok(await page.getByRole('note', { name: '加到主畫面' }).isVisible(), '首頁提示「加到手機主畫面」');
  await shot(page, 'home');

  console.log('2. 新增一列：尺寸、每公斤價格（快捷列中間的＋）');
  await tabs().getByRole('link', { name: '新增一列' }).click();
  const f = editor();
  await f.waitFor();
  await settle(page);
  await textIn(f, '客戶').fill('大成五金');
  await textIn(f, '品名').fill('五金零件');
  await f.getByRole('button', { name: '明天', exact: true }).first().click();
  await inside(page, f.getByLabel('貨重 KG'), '貨重（預設只要填這個）');
  await openMore(f);
  for (const [label, v] of [['長', '40'], ['寬', '30'], ['高', '30']]) await f.getByLabel(label, { exact: true }).fill(v);
  await f.getByLabel('件數', { exact: true }).first().fill('12');
  await f.getByLabel('貨重 KG').fill('350');
  await f.getByLabel('范范 價格').fill('55');
  await f.getByLabel('小小 價格').fill('52');
  await f.getByLabel('賣價', { exact: true }).fill('70');
  await page.evaluate(() => document.activeElement?.blur()); // 收鍵盤
  await tabs().waitFor();
  await fits(page, '新增一列（填好）');
  for (const l of ['長', '寬', '高']) await inside(page, f.getByLabel(l, { exact: true }), `尺寸「${l}」`);
  await inside(page, f.getByLabel('件數', { exact: true }).first(), '尺寸「件數」');
  await inside(page, f.getByLabel('范范 價格'), '范范 價格');
  await inside(page, f.getByLabel('小小 價格'), '小小 價格');
  await inside(page, f.getByLabel('賣價', { exact: true }), '賣價');
  const et = await f.innerText();
  ok(et.includes('計費重量 350 kg') && et.includes('NT$18,200') && et.includes('NT$24,500'), '手機上一樣即時算好：海運只照實重，計費重量 350 kg、小小約 NT$18,200、賣價約 NT$24,500');
  await f.getByLabel('范范 價格').scrollIntoViewIfNeeded();
  await shot(page, 'new-row-prices');
  await saveVisible(page, '新增一列');
  await btn(f, '儲存').click();
  await f.waitFor({ state: 'detached' });
  const c1 = await card('五金零件').innerText();
  ok(c1.includes('NT$55/kg') && c1.includes('NT$52/kg') && c1.includes('NT$70/kg') && c1.includes('40×30×30 cm ×12') && c1.includes('進口') && c1.includes('海運') && c1.includes('價差'),
    '卡片：進口・海運、尺寸、范范／小小每公斤價格、賣價、價差');
  await fits(page, '快速報價表（卡片）');
  await shot(page, 'quick-cards');

  console.log('3. 從 LINE 貼上 + 廠商回覆截圖');
  await tabs().getByRole('link', { name: '新增一列' }).click();
  const g = editor();
  await g.waitFor();
  await g.getByRole('button', { name: '從 LINE 貼上，自動填' }).click();
  await g.getByLabel('貼上 LINE 訊息').fill('大成五金 品名：布料 出口 海快 60*40*50 8箱 520公斤 後天提貨');
  await btn(g, '自動填入').click();
  await g.getByText('已填入：').waitFor();
  ok(await textIn(g, '客戶').inputValue() === '大成五金' && await textIn(g, '品名').inputValue() === '布料'
    && await g.getByRole('radio', { name: '出口', exact: true }).getAttribute('aria-checked') === 'true'
    && await g.getByRole('radio', { name: '海快', exact: true }).getAttribute('aria-checked') === 'true'
    && await g.getByLabel('長', { exact: true }).inputValue() === '60' && await g.getByLabel('貨重 KG').inputValue() === '520', '貼上 LINE 訊息：客戶、品名、出口、海快、尺寸、重量自動填好');
  await shot(page, 'line-paste');
  await g.getByLabel('范范 價格').fill('10');
  await pick(g, '范范 幣別', '人民幣 CNY');
  ok(await g.getByLabel('范范 匯率').inputValue() === '4.963', '人民幣自動帶預設匯率 4.963（臺灣銀行 12/19 即期賣出）');
  await g.getByLabel('小小 價格').fill('48');
  await g.getByLabel('賣價', { exact: true }).fill('65');
  await g.getByLabel('選 范范 回覆截圖').setInputFiles({ name: 'reply.png', mimeType: 'image/png', buffer: await png() });
  await g.getByRole('button', { name: '拿掉截圖 reply.png' }).waitFor();
  await fits(page, '新增一列（人民幣、截圖）');
  await saveVisible(page, '貼上後的新增一列');
  await btn(g, '儲存').click();
  await g.waitFor({ state: 'detached' });
  for (let i = 0; i < 40 && psql("select count(*) from cargo_attachments where category = 'supplier_reply'") !== '1'; i++) await page.waitForTimeout(250);
  await page.reload();
  await settle(page);
  const c2 = await card('布料').innerText();
  ok(c2.includes('RMB 10/kg') && c2.includes('≈ NT$25,808') && c2.includes('回覆截圖') && c2.includes('出口') && c2.includes('海快'),
    '卡片：RMB 10/kg 約合 NT$25,808（海快照海運算、只照實重：10 × 520 kg × 4.963）、回覆截圖');

  console.log('4. 點卡片修改');
  await card('五金零件').click();
  const h = editor();
  await h.waitFor();
  await h.getByLabel('范范 價格').fill('50');
  await saveVisible(page, '修改');
  await btn(h, '儲存').click();
  await page.waitForFunction(() => document.body.innerText.includes('NT$50/kg'));
  ok(psql("select count(*) from supplier_quotes sq join inquiries i on i.id = sq.inquiry_id where i.product_name = '五金零件'") === '3', '改范范的價格：另存新版本');

  console.log('5. 複製給客戶（LINE）');
  await page.getByRole('button', { name: '複製給客戶 大成五金 五金零件' }).click();
  const dlg = page.getByRole('dialog');
  const box = dlg.getByRole('textbox', { name: '給客戶的報價文字' });
  await box.waitFor();
  await fits(page, '複製給客戶視窗');
  await inside(page, box, '報價文字框');
  await inside(page, dlg.getByRole('button', { name: '複製文字' }), '「複製文字」按鈕');
  await inside(page, dlg.getByRole('link', { name: '用 LINE 傳' }), '「用 LINE 傳」按鈕');
  const lt = await box.inputValue();
  ok(lt.includes('運費：NT$70/kg') && lt.includes('計費重量 350 kg，') && !lt.includes('依材積計') && !/范范|小小/.test(lt), '文字有每公斤賣價、計費重量，沒有廠商和成本');
  await shot(page, 'line-copy');
  await btn(dlg, '複製文字').click();
  await dlg.getByText('已複製').waitFor();
  ok(true, '按「複製文字」→ 已複製');
  await dlg.getByText('已記下今天報給客戶').waitFor();
  ok(psql("select status from inquiries where product_name = '五金零件'") === 'awaiting_customer', '複製後記下「已報給客戶」（幾天沒回會提醒）');
  await btn(dlg, '存成圖片').click();
  const img = dlg.getByRole('img', { name: '報價圖片預覽' });
  await img.waitFor();
  await fits(page, '報價圖片');
  await inside(page, img, '報價圖片預覽');
  await inside(page, dlg.getByRole('link', { name: '下載圖片' }), '「下載圖片」按鈕');
  await img.scrollIntoViewIfNeeded();
  await shot(page, 'line-image');
  await dlg.getByRole('button', { name: '關閉', exact: true }).last().click();
  await box.waitFor({ state: 'detached' });

  console.log('5b. 客戶答應了 → 選廠商 → 成交（手機）');
  await page.getByRole('button', { name: '客戶答應了 大成五金 布料' }).click();
  const deal = page.getByRole('dialog');
  const sup = deal.getByRole('radiogroup', { name: '合作廠商' });
  await sup.waitFor();
  await fits(page, '成交視窗');
  await inside(page, sup, '選合作廠商');
  ok(await btn(deal, '確認成交').isDisabled(), '還沒選廠商不能按「確認成交」');
  await sup.getByRole('radio', { name: '小小' }).click();
  await inside(page, btn(deal, '確認成交'), '「確認成交」按鈕');
  await shot(page, 'deal-dialog');
  await btn(deal, '確認成交').click();
  await deal.getByText('✓ 已成交，成交案件').waitFor();
  await inside(page, deal.getByRole('link', { name: '看成交案件（出貨、請款）' }), '「看成交案件」按鈕');
  ok(psql("select s.name from orders o join suppliers s on s.id = o.supplier_id join inquiries i on i.id = o.inquiry_id where i.product_name = '布料'") === '小小', '手機上也能直接成交（合作廠商小小）');
  await deal.getByRole('button', { name: '關閉', exact: true }).last().click();
  await deal.waitFor({ state: 'detached' });
  await page.getByRole('link', { name: /^成交 ORD-/ }).first().waitFor();
  ok(true, '卡片下面變成「成交 ORD-…」連到成交案件');

  console.log('6. 複製一列');
  await page.getByRole('button', { name: '複製成新的一列 布料' }).click();
  const k = editor();
  await k.waitFor();
  ok(await textIn(k, '品名').inputValue() === '布料' && await k.getByLabel('長', { exact: true }).inputValue() === '60' && await k.getByLabel('范范 價格').inputValue() === '', '客戶、尺寸帶好，廠商價格空白');
  await textIn(k, '品名').fill('布料（第二批）');
  await btn(k, '儲存').click();
  await k.waitFor({ state: 'detached' });
  await card('布料（第二批）').waitFor();
  ok(true, '存成新的一列');

  console.log('7. 篩選、只看我的');
  const chips = page.getByRole('group', { name: '篩選' });
  await inside(page, chips, '篩選列（可以左右滑）');
  await chips.getByRole('button', { name: /^還缺廠商價格/ }).click();
  await page.waitForFunction(() => !document.body.innerText.includes('五金零件'));
  ok(await card('布料（第二批）').isVisible(), '「還缺廠商價格」只剩還沒報價的');
  await chips.getByRole('button', { name: /^全部/ }).click();
  await card('五金零件').waitFor();
  await chips.getByRole('button', { name: /只看我的/ }).click();
  ok(await chips.getByRole('button', { name: /只看我的/ }).getAttribute('aria-pressed') === 'true' && await card('五金零件').isVisible(), '「只看我的」按得到');
  await chips.getByRole('button', { name: /只看我的/ }).click();

  console.log('8. 貨物照片、拍照');
  await card('五金零件').click();
  const ph = editor();
  await ph.waitFor();
  const photoBox = ph.locator('div.rounded-md.border').filter({ hasText: '貨物照片' }).last();
  ok(await photoBox.getByText('拍照', { exact: true }).isVisible(), '貨物照片有「拍照」（直接開相機）');
  await photoBox.locator('input[type=file][multiple][accept="image/*"]').setInputFiles({ name: 'cargo.png', mimeType: 'image/png', buffer: await png(60) });
  await photoBox.locator('img[src*="v=thumb"]').first().waitFor();
  ok(true, '上傳照片後馬上看到縮圖');
  await ph.getByLabel('小小 價格').focus();
  await page.waitForFunction(() => document.documentElement.classList.contains('typing'));
  ok(!(await tabs().isVisible()), '打字時快捷列藏起來，不擋鍵盤');
  await ph.getByLabel('小小 價格').blur();
  await btn(ph, '取消').click();
  await tabs().waitFor();

  console.log('9. 快捷列、選單、每一頁');
  await tabs().getByRole('link', { name: '首頁' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  await settle(page);
  await fits(page, '首頁（有資料）');
  await shot(page, 'home-data');
  await tabs().getByRole('link', { name: '行事曆' }).click();
  await page.waitForURL(/\/calendar/);
  await settle(page);
  await fits(page, '行事曆');
  await shot(page, 'calendar');
  await tabs().getByRole('button', { name: '更多選單' }).click();
  await page.getByRole('link', { name: '報表', exact: true }).click();
  await page.waitForURL(/\/reports/);
  await settle(page);
  await fits(page, '報表');
  // 放入示範資料，讓清單、表格都有資料再檢查
  await page.goto(`${BASE}/settings/general`);
  await btn(page, '放入示範資料').click();
  await page.getByText('目前有 5 筆示範資料', { exact: false }).waitFor({ timeout: 60_000 });
  const supId = psql("select id from suppliers where name = '范范'");
  const inqId = psql("select id from inquiries where product_name = '五金零件' and inquiry_no not like '示範-%'");
  const custId = psql("select id from customers where name = '大成五金'");
  const pages = [
    ['/reports?r=compare', '報表：范范／小小比價'], ['/customers', '客戶'], [`/customers/${custId}`, '客戶明細'], ['/suppliers', '廠商'],
    [`/suppliers/${supId}`, '廠商：范范'], [`/inquiries/${inqId}`, '詳細頁'], ['/search?q=五金', '搜尋'], ['/settings', '系統設定'],
    ['/settings/general', '一般設定'], ['/settings/rules', '計費規則'], ['/settings/reminders', 'Email 提醒'], ['/settings/users', '帳號與權限'],
    ['/settings/account', '我的帳號'], ['/settings/settlement', '結帳規則'], ['/settings/backup', '備份與還原'], ['/settings/audit', '操作紀錄'], ['/settings/trash', '資源回收筒'],
    ['/orders', '成交'], ['/shipments', '出貨'], ['/receivables', '客戶請款'], ['/settlements', '廠商結帳'],
  ];
  for (const [u, name] of pages) {
    await page.goto(`${BASE}${u}`);
    await settle(page);
    await fits(page, name);
    if (['/reports?r=compare', '/settings/general', '/settings/rules', '/settings/reminders', `/suppliers/${supId}`].includes(u)) await shot(page, name.replace(/[／：\s]/g, '-'));
  }
  await page.goto(`${BASE}/settings/general`);
  await settle(page);
  ok(await page.evaluate(() => { const v = [...document.querySelectorAll('input')].map((i) => i.value); return v.includes('4.963') && v.includes('33.175'); }), '一般設定看得到預設匯率：人民幣 4.963、美元 33.175');

  console.log('10. 打開「詢價管理」「報價單」後的手機畫面');
  psql(`insert into system_settings (key, value) values ('features', '{"inquiries": true, "quotations": true}') on conflict (key) do update set value = system_settings.value || excluded.value`);
  for (const [u, name] of [['/inquiries', '詢價管理'], ['/quotations', '報價管理'], [`/quotations/new?inquiry=${inqId}`, '做報價單'], ['/quick', '快速報價表（報價單打開）']]) {
    await page.goto(`${BASE}${u}`);
    await settle(page);
    await fits(page, name);
  }
  await page.goto(`${BASE}/quotations/new?inquiry=${inqId}`);
  await settle(page);
  await page.getByRole('button', { name: '預覽報價單' }).click();
  await page.getByTestId('quote-preview').filter({ visible: true }).first().waitFor();
  await fits(page, '報價單預覽');
  await shot(page, 'quote-preview');
  psql(`update system_settings set value = value || '{"inquiries": false, "quotations": false}' where key = 'features'`);

  console.log('11. 其他手機尺寸');
  const state = await ctx.storageState();
  for (const name of ['iPhone 8', 'iPhone SE', 'Pixel 7', 'Galaxy S8']) {
    const c = await phoneCtx(name, { storageState: state });
    const p = await c.newPage();
    watch(p);
    const w = devices[name].viewport.width;
    for (const [u, label] of [['/', '首頁'], ['/quick', '快速報價表'], ...pages]) {
      await p.goto(`${BASE}${u}`);
      await settle(p);
      await fits(p, `${name}（${w}）${label}`);
    }
    await p.goto(`${BASE}/quick`);
    await settle(p);
    await shot(p, `${name.replace(/\s/g, '')}-quick`);
    await tabs(p).getByRole('link', { name: '新增一列' }).click();
    const e = editor(p);
    await e.waitFor();
    await settle(p);
    await fits(p, `${name}：新增一列`);
    await inside(p, e.getByLabel('貨重 KG'), `${name}：貨重`);
    await openMore(e);
    await fits(p, `${name}：打開尺寸（選填）`);
    for (const l of ['長', '寬', '高']) await inside(p, e.getByLabel(l, { exact: true }), `${name}：尺寸「${l}」`);
    await inside(p, e.getByLabel('件數', { exact: true }).first(), `${name}：尺寸「件數」`);
    await inside(p, e.getByLabel('范范 價格'), `${name}：范范 價格`);
    await inside(p, e.getByLabel('賣價', { exact: true }), `${name}：賣價`);
    await saveVisible(p, name);
    await e.getByLabel('范范 價格').scrollIntoViewIfNeeded();
    await shot(p, `${name.replace(/\s/g, '')}-editor`);
    await btn(e, '取消').click();
    await e.waitFor({ state: 'detached' });
    await p.getByRole('button', { name: '客戶答應了 大成五金 布料（第二批）' }).click();
    const dd = p.getByRole('dialog');
    await dd.getByRole('radiogroup', { name: '合作廠商' }).waitFor();
    await settle(p);
    await fits(p, `${name}：成交視窗`);
    await inside(p, dd.getByRole('radiogroup', { name: '合作廠商' }), `${name}：選合作廠商`);
    await inside(p, btn(dd, '確認成交'), `${name}：「確認成交」`);
    await btn(dd, '取消').click();
    await dd.waitFor({ state: 'detached' });
    if (name === 'Pixel 7') {
      await p.goto(`${BASE}/`);
      await settle(p);
      const tip = p.getByRole('note', { name: '加到主畫面' });
      ok(await tip.isVisible() && (await tip.innerText()).includes('主畫面'), 'Android 首頁也提示怎麼加到主畫面');
    }
    await c.close();
  }

  ok(errors.length === 0, `沒有錯誤${errors.length ? `：${errors.join('；')}` : ''}`);
  console.log(`\n全部通過；截圖在 ${OUT}`);
} catch (e) {
  console.error(`\n✘ ${e.message}`);
  if (errors.length) console.error(errors.join('\n'));
  await page.screenshot({ path: path.join(OUT, 'fail.png'), fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
