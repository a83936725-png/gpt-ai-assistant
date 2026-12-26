/* 快速報價表＋左側選單測試（Playwright，真實資料庫與伺服器）
 * 仿「小三通報價.xlsx」：一列一筆貨，同一列並排填范范、小小的價格，系統標出比較便宜的那家（只標示、不自動選）。
 * 價格是「一公斤多少錢」（NT$55/kg），乘上計費重量（依系統設定的計費規則）得到約合總金額；也可以選「整筆」。
 * 也測：長寬高尺寸、進口／出口、海運／海快、價差、複製給客戶（LINE）、複製一列、從 LINE 貼上、廠商回覆截圖、
 * 只看我的、等回價提醒、范范／小小比價報表、加到手機主畫面。
 * 預設只記成本：詢價管理、報價單藏起來（系統設定 → 一般設定 → 功能開關）。
 *
 * 用法（請先重設「本機」資料庫並啟動伺服器）：
 *   DATABASE_URL=postgres://postgres@localhost:5433/tradeos node scripts/reset-local-db.mjs --yes
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/quick node tests/e2e/quick-sheet.mjs
 * 會在 E2E_OUT 存下截圖（含範例資料），可以拿來當操作範例。
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const require = createRequire(import.meta.url);
let chromium, devices;
try { ({ chromium, devices } = require('playwright')); } catch { ({ chromium, devices } = await import('playwright')); }
const ExcelJS = require('exceljs');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const DB = process.env.DATABASE_URL;
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output', 'quick');
if (!DB) { console.error('請設定 DATABASE_URL（本機資料庫）'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const ok = (c, m) => { if (!c) throw new Error(`檢查失敗：${m}`); console.log(`  ✔ ${m}`); };
const psql = (sql) => execFileSync('psql', [DB, '-Atc', sql], { encoding: 'utf8' }).trim();

const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
page.setDefaultTimeout(30_000);

const esc = (s) => s.replace(/"/g, '\\"');
const field = (scope, label) => scope.locator(`xpath=.//label[normalize-space(text()[1])="${esc(label)}"]/parent::*`).first();
const fill = (scope, label, v) => field(scope, label).locator('input:not([type=radio]), textarea').first().fill(String(v));
const pick = (scope, group, option) => scope.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const see = (t, scope = page) => scope.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor();
let n = 0;
const shot = (name, opts = {}) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`), ...opts });
const sheet = () => page.locator('table').first();
const rowOf = (text) => sheet().locator('tbody tr', { hasText: text }).first();
const editor = () => page.locator('form').filter({ has: page.getByRole('button', { name: '儲存', exact: true }) }).first();
/** 尺寸／材積／件數是選填，平常收起來：要填時先打開 */
const MORE = '＋ 加尺寸 / 材積 / 件數（選填）';
async function openMore(f) {
  const b = f.getByRole('button', { name: MORE, exact: true });
  if (await b.count()) await b.click();
}
/** 表格第 i 欄（0 起算）；欄位：客戶、品名、詢價、提貨、尺寸/貨重/材積、進出口 運輸、范范、小小、ETA、賣價、操作 */
const cell = (text, i) => rowOf(text).locator('td').nth(i);
const FAN = 6;
const XIAO = 7;
const isCheaper = async (text, i) => (await cell(text, i).getAttribute('class')).includes('bg-green-50') && (await cell(text, i).innerText()).startsWith('✓');
const SELL = 9;
const waitText = (t) => page.waitForFunction((t) => document.querySelector('table')?.innerText.includes(t), t);
const tomorrow = () => { const d = new Date(Date.now() + 8 * 3600e3 + 86400e3); return d.toISOString().slice(0, 10); };
const png = async (x = 0) => page.screenshot({ clip: { x, y: 0, width: 320, height: 240 } });

/** 一家廠商的價格（預設每公斤；kind＝'整筆' 改成整筆）；cur/rate 不填就是台幣 */
async function price(f, name, amount, cur, rate, kind) {
  if (kind) await pick(f, `${name} 計價`, kind);
  await f.getByLabel(`${name} 價格`, { exact: true }).fill(amount);
  if (cur) await pick(f, `${name} 幣別`, cur);
  if (rate) await f.getByLabel(`${name} 匯率`, { exact: true }).fill(rate);
}

async function addRow(r) {
  await btn(page, '新增一列').click();
  const f = editor();
  await fill(f, '客戶', r.customer);
  await fill(f, '品名', r.product);
  if (r.pickup) await f.getByRole('button', { name: r.pickup, exact: true }).first().click();
  if (r.dims || r.cbm || r.pieces) await openMore(f);
  if (r.dims) {
    const [l, w, h, q] = r.dims;
    await f.getByLabel('長', { exact: true }).fill(l);
    await f.getByLabel('寬', { exact: true }).fill(w);
    await f.getByLabel('高', { exact: true }).fill(h);
    await f.getByLabel('件數', { exact: true }).first().fill(q);
  }
  await f.getByLabel('貨重 KG').fill(r.kg);
  if (r.cbm) await f.getByLabel('材積 CBM').fill(r.cbm);
  if (r.pieces) await f.getByLabel('件數', { exact: true }).last().fill(r.pieces);
  await pick(f, '進口／出口', r.dir);
  if (r.mode) await pick(f, '運輸方式', r.mode);
  if (r.fan) await price(f, '范范', ...r.fan);
  if (r.xiao) await price(f, '小小', ...r.xiao);
  if (r.eta) await f.getByRole('button', { name: r.eta, exact: true }).click();
  if (r.sellFixed) await pick(f, '賣價計價', '整筆');
  if (r.sell) await f.getByLabel('賣價', { exact: true }).fill(r.sell);
  if (r.check) await r.check(f);
  if (r.shot) await shot(r.shot);
  await btn(f, '儲存').click();
  await rowOf(r.product).waitFor();
}

try {
  console.log('1. 開通');
  await page.goto(`${BASE}/`);
  await page.waitForURL(/\/setup/);
  await fill(page, '系統名稱', '小三通管理系統');
  await fill(page, '管理者帳號', 'demo');
  await fill(page, '姓名', '範例管理者');
  await fill(page, '密碼', 'Demo1234x');
  await fill(page, '再輸入一次密碼', 'Demo1234x');
  await btn(page, '開通系統').click();
  await page.waitForURL((u) => u.pathname === '/');

  console.log('2. 左側選單（預設只記成本，沒有詢價、報價）');
  const nav = page.locator('aside');
  await see('快速報價表', nav);
  for (const g of ['成交／出貨', '請款／結帳', '客戶／廠商']) await nav.getByRole('button', { name: g }).waitFor();
  ok(await nav.getByRole('button', { name: /詢價|報價/ }).count() === 0 && await nav.getByRole('link', { name: '詢價管理' }).count() === 0,
    '選單沒有「詢價管理」「報價管理」：首頁、快速報價表、成交／出貨、請款／結帳、客戶／廠商、行事曆、報表');
  const top = page.locator('header').first();
  ok(await top.getByRole('link', { name: '新增詢價' }).count() === 0 && await top.getByRole('link', { name: '新增報價' }).count() === 0,
    '上方沒有「新增詢價」「新增報價」，改成「新增一列」');
  ok(await page.getByRole('link', { name: '＋ 新增一列（記成本）' }).isVisible(), '首頁的大按鈕是「新增一列（記成本）」');
  await nav.getByRole('button', { name: '客戶／廠商' }).click();
  await nav.getByRole('link', { name: '范范' }).waitFor();
  ok(await nav.getByRole('link', { name: '小小' }).isVisible(), '點「客戶／廠商」展開子項目：客戶、范范、小小、其他廠商');

  console.log('3. 首頁按「新增一列」直接開始填');
  await page.getByRole('link', { name: '＋ 新增一列（記成本）' }).click();
  await page.waitForURL(/\/quick/);
  await editor().waitFor();
  await page.waitForURL((u) => !u.search.includes('new=1'));
  ok(await editor().getByLabel('范范 價格').isVisible() && await editor().getByLabel('小小 價格').isVisible(), '直接打開空白列，范范、小小的價格放在一起填');
  ok(await editor().getByRole('radiogroup', { name: '范范 計價' }).getByRole('radio', { name: '每公斤' }).getAttribute('aria-checked') === 'true'
    && await editor().getByRole('radiogroup', { name: '賣價計價' }).getByRole('radio', { name: '每公斤' }).getAttribute('aria-checked') === 'true', '廠商價格、賣價預設都是「每公斤」');
  ok(JSON.stringify(await editor().getByRole('radiogroup', { name: '運輸方式' }).getByRole('radio').allInnerTexts()) === JSON.stringify(['海運', '海快', '快遞']), '運輸方式按鈕：海運、海快、快遞');
  await btn(editor(), '取消').click();
  await see('這個月還沒有資料');
  ok(await page.getByText('第一次用？先放幾筆示範資料看看').isVisible() && await btn(page, '放入示範資料').isVisible(), '第一次用（還沒有任何資料）時，提示可以「放入示範資料」');
  const head = await sheet().locator('thead tr').nth(1).innerText();
  ok(['客戶', '品名', '貨重', '進出口', '運輸', '范范', '小小', 'ETA', '賣價'].every((h) => head.includes(h)), '表頭：客戶、品名…尺寸、進出口／運輸、范范、小小並排，後面是 ETA、賣價');
  ok((await sheet().locator('thead tr').first().innerText()).includes('范范／小小 價格'), '表格標題「范范／小小 價格（N 月）」');

  console.log('4. 一列同時填兩家（一公斤多少錢）');
  await addRow({
    customer: '大成五金', product: '五金零件', pickup: '明天', kg: '350', cbm: '0.3', pieces: '12', dir: '進口',
    fan: ['55'], xiao: ['52'], eta: '+5 天', sell: '70',
    check: async (f) => {
      ok(await f.getByText('✓ 比較便宜').isVisible(), '還沒存，填的時候就標出比較便宜的那家');
      const t = await f.innerText();
      ok(t.includes('計費重量 350 kg') && t.includes('依「'), '海運依計費規則算計費重量：只照實重 350 kg');
      ok(t.includes('× 計費 350 kg ≈ NT$19,250') && t.includes('× 計費 350 kg ≈ NT$18,200') && t.includes('× 計費 350 kg ≈ NT$24,500'), '每公斤單價 × 計費重量，馬上看到約合總金額');
      ok(await f.getByRole('list', { name: '價差' }).innerText().then((x) => x.includes('比小小多 NT$18/kg')), '賣價旁邊直接看到價差：比小小多 NT$18/kg');
    },
    shot: 'quick-add-row',
  });
  const t1 = await rowOf('五金零件').innerText();
  ok(t1.includes('大成五金') && t1.includes('350 KG / 0.3 CBM') && t1.includes('12 件') && t1.includes('進口') && t1.includes('海運'),
    '同一列：客戶、品名、貨重／材積、件數、進口、海運');
  ok(t1.includes('NT$55/kg') && t1.includes('≈ NT$19,250') && t1.includes('NT$52/kg') && t1.includes('≈ NT$18,200') && t1.includes('NT$70/kg') && t1.includes('≈ NT$24,500'),
    '價格顯示成「NT$55/kg」，下面小字是約合總金額；賣價也是每公斤');
  ok(t1.includes('價差 +NT$18/kg'), '賣價下面顯示價差：+NT$18/kg（跟比較便宜的小小比）');
  ok(await isCheaper('五金零件', XIAO) && !(await isCheaper('五金零件', FAN)), '小小比較便宜 → 小小那格綠色打勾');
  const inqId = psql("select id from inquiries where product_name = '五金零件'");
  ok(psql(`select count(*) from supplier_quotes where inquiry_id = '${inqId}' and superseded_at is null and deleted_at is null`) === '2', '兩家的價格各存一筆');
  ok(psql(`select string_agg(pricing_method || ' ' || unit_price::numeric(10,0) || ' ' || charge_qty::numeric(10,0) || ' ' || estimated_total, ',' order by unit_price) from supplier_quotes where inquiry_id = '${inqId}'`) === 'per_kg 52 350 18200.00,per_kg 55 350 19250.00',
    '資料庫存的是每公斤單價和計費重量（52 × 350、55 × 350）');
  ok(psql(`select sell_pricing || ' ' || sell_unit_price::numeric(10,0) || ' ' || sell_price from inquiries where id = '${inqId}'`) === 'per_kg 70 24500.00', '賣價存每公斤 70，約合 24,500');
  ok(psql('select count(*) from orders') === '0' && psql('select count(*) from quotations') === '0', '只是標示，不會自動選廠商、不會自動建報價單或成交');

  await addRow({
    customer: '新光貿易', product: '布料', pickup: '後天', dims: ['60', '40', '50', '8'], kg: '520', dir: '出口', fan: ['10', '人民幣 CNY', '4.5'], xiao: ['48'], eta: '+7 天', sell: '65',
    check: async (f) => {
      ok(await f.getByLabel('材積 CBM').inputValue() === '0.96' && await f.getByLabel('件數', { exact: true }).last().inputValue() === '8', '填長寬高、件數 → 材積 0.96、件數 8 自動算好');
      const t = await f.innerText();
      ok(t.includes('計費重量 520 kg') && t.includes('只照實重，不算材積') && !t.includes('比實重大'), '材積 0.96 CBM 也照實重 520 kg 計費（海運、海快只照實重）');
    },
    shot: 'quick-add-dims',
  });
  const t2 = await rowOf('布料').innerText();
  ok(t2.includes('520 KG / 0.96 CBM') && t2.includes('60×40×50 cm ×8') && t2.includes('出口'), '表上看得到長寬高尺寸：60×40×50 cm ×8');
  ok(t2.includes('RMB 10/kg') && t2.includes('≈ RMB 5,200') && t2.includes('≈ NT$23,400') && t2.includes('NT$48/kg') && t2.includes('≈ NT$24,960'),
    '范范報人民幣每公斤 10，另外顯示約合 RMB 5,200 ≈ NT$23,400；幣別不混在一起');
  ok(await isCheaper('布料', FAN), '換算台幣後比較：范范（約 NT$45/kg）比小小（NT$48/kg）便宜');
  ok(t2.includes('NT$65/kg') && t2.includes('≈ NT$33,800') && t2.includes('價差 +NT$20/kg'), '賣價 NT$65/kg ≈ NT$33,800，價差 +NT$20/kg');
  await addRow({ customer: '大成五金', product: '塑膠外殼', kg: '80', cbm: '0.06', dir: '進口', sellFixed: true, sell: '900' });
  ok(await cell('塑膠外殼', FAN).innerText() === '—' && await cell('塑膠外殼', XIAO).innerText() === '—', '還沒有價格的那家顯示「—」');
  ok((await cell('塑膠外殼', SELL).innerText()).replace(/\s+/g, ' ') === 'NT$900 整筆', '賣價也可以選「整筆」');
  await addRow({
    customer: '大成五金', product: '電子零件', pickup: '今天', kg: '120', cbm: '0.08', dir: '進口', mode: '海快', fan: ['900', null, null, '整筆'], xiao: ['6'], eta: '+3 天', sell: '10',
    check: async (f) => {
      const t = await f.innerText();
      ok(t.includes('依「海快預設（待確認）」') && t.includes('計費重量 120 kg'), '海快照海運的算法（只照實重）：計費重量 120 kg');
    },
  });
  const t4 = await rowOf('電子零件').innerText();
  ok(t4.includes('海快') && t4.includes('NT$900') && t4.includes('整筆') && t4.includes('NT$6/kg') && t4.includes('≈ NT$720'), '一家報整筆、一家報每公斤也能並排');
  ok(await isCheaper('電子零件', XIAO), '整筆 NT$900 和每公斤 6 × 120 kg ≈ NT$720 比 → 小小比較便宜');
  ok((await sheet().locator('tbody tr').count()) === 4, '四筆貨都在同一張表');
  await shot('quick-sheet', { fullPage: true });

  console.log('5. 修改');
  await rowOf('五金零件').click();
  await editor().getByLabel('賣價', { exact: true }).fill('68');
  await btn(editor(), '儲存').click();
  await waitText('NT$68/kg');
  ok(psql(`select count(*) from supplier_quotes where inquiry_id = '${inqId}'`) === '2', '只改賣價時，廠商價格不會多一個版本');
  await rowOf('五金零件').click();
  ok((await editor().innerText()).includes('建立：範例管理者'), '編輯時看得到誰建立、誰最後修改');
  await shot('quick-edit-row');
  await editor().getByLabel('范范 價格', { exact: true }).fill('50');
  await btn(editor(), '儲存').click();
  await waitText('NT$50/kg');
  const fanId = psql("select id from suppliers where name = '范范'");
  const xiaoId = psql("select id from suppliers where name = '小小'");
  ok(psql(`select count(*) || '/' || count(*) filter (where superseded_at is null) from supplier_quotes where inquiry_id = '${inqId}' and supplier_id = '${fanId}'`) === '2/1',
    '改范范的價格會另存新版本，舊版本保留');
  ok(await isCheaper('五金零件', FAN) && !(await isCheaper('五金零件', XIAO)), '范范降到每公斤 50 → 改成范范比較便宜');
  await rowOf('五金零件').click();
  await editor().getByLabel('貨重 KG').fill('400');
  await btn(editor(), '儲存').click();
  await waitText('400 KG');
  const act = (sid) => psql(`select charge_qty::numeric(10,0) || ' ' || estimated_total from supplier_quotes where inquiry_id = '${inqId}' and supplier_id = '${sid}' and superseded_at is null and deleted_at is null`);
  ok(act(fanId) === '400 20000.00' && act(xiaoId) === '400 20800.00', '貨重改成 400 kg：兩家的每公斤價格自動重算總金額（50 × 400、52 × 400）');
  const t1b = await rowOf('五金零件').innerText();
  ok(t1b.includes('≈ NT$20,000') && t1b.includes('≈ NT$20,800') && t1b.includes('≈ NT$27,200'), '表上的約合金額跟著更新，賣價約合 NT$27,200');

  const elecId = psql("select id from inquiries where product_name = '電子零件'");
  await rowOf('電子零件').click();
  await editor().getByLabel('范范 價格', { exact: true }).fill('');
  await btn(editor(), '儲存').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('table tbody tr')].some((r) => r.innerText.includes('電子零件') && r.innerText.includes('整筆') && r.innerText.includes('NT$900')));
  ok(await cell('電子零件', FAN).innerText() === '—' && !(await isCheaper('電子零件', XIAO)), '清空范范的價格：那格變「—」，只剩一家就不標便宜');
  ok(psql(`select count(*) from supplier_quotes where inquiry_id = '${elecId}' and deleted_at is not null`) === '1', '清空的價格移到資源回收筒（可以復原），不是直接刪掉');

  console.log('5b. 篩選：還缺廠商價格、哪家比較便宜');
  const chips = page.getByRole('group', { name: '篩選' });
  const chip = (name) => chips.getByRole('button', { name: new RegExp(`^${name}`) });
  const rowsNow = () => sheet().locator('tbody tr').count();
  ok((await chip('全部').innerText()).includes('4') && (await chip('還缺廠商價格').innerText()).includes('2') && (await chip('范范比較便宜').innerText()).includes('2')
    && (await chip('小小比較便宜').innerText()).includes('0') && (await chip('還沒填賣價').innerText()).includes('0'), '篩選按鈕上有筆數：全部 4、還缺廠商價格 2、范范比較便宜 2、小小比較便宜 0');
  await chip('還缺廠商價格').click();
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 2);
  const missingText = await sheet().locator('tbody').innerText();
  ok(missingText.includes('塑膠外殼') && missingText.includes('電子零件') && !missingText.includes('五金零件'), '「還缺廠商價格」只留下還沒報齊的 2 筆');
  await shot('quick-filter-missing');
  await chip('范范比較便宜').click();
  await page.waitForFunction(() => [...document.querySelectorAll('table tbody tr')].map((r) => r.innerText).join('|').includes('布料'));
  const fanText = await sheet().locator('tbody').innerText();
  ok(await rowsNow() === 2 && fanText.includes('五金零件') && fanText.includes('布料'), '「范范比較便宜」：五金零件、布料（只是篩選，不會選廠商）');
  await chip('小小比較便宜').click();
  await page.getByText('沒有「小小比較便宜」的資料').waitFor();
  await btn(page, '看全部').click();
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 4);
  ok((await chip('全部').getAttribute('aria-pressed')) === 'true', '沒有資料時按「看全部」回到全部');

  console.log('5c. 首頁：本月快速報價表');
  await page.goto(`${BASE}/`);
  const qcard = page.locator('div', { has: page.getByRole('heading', { name: /本月快速報價表/ }) }).last();
  await qcard.waitFor();
  const tile = (label) => page.getByRole('link', { name: new RegExp(`^${label}`) }).first();
  ok((await tile('本月筆數').innerText()).includes('4') && (await tile('還缺廠商價格').innerText()).includes('2') && (await tile('范范比較便宜').innerText()).includes('2'),
    '首頁看得到本月筆數、還缺廠商價格、哪家比較便宜');
  ok(await page.getByText('等開始成交後會自動出現在這裡').isVisible() && !(await page.getByText('待出貨', { exact: true }).isVisible()),
    '只記成本、還沒成交時，首頁不放一堆 0（成交、出貨、請款先收起來）');
  ok((await page.getByRole('link', { name: /布料/ }).first().innerText()).includes('NT$65/kg'), '首頁「最近幾筆」也是每公斤價格');
  await shot('home-quick-card');
  await tile('還缺廠商價格').click();
  await page.waitForURL(/\/quick/);
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 2);
  ok((await chips.getByRole('button', { name: /^還缺廠商價格/ }).getAttribute('aria-pressed')) === 'true', '點「還缺廠商價格」直接打開篩選好的報價表');
  await page.goto(`${BASE}/`);
  await page.getByRole('link', { name: /布料/ }).first().click();
  await page.waitForURL(/\/quick/);
  await editor().waitFor();
  ok(await editor().getByLabel('賣價', { exact: true }).inputValue() === '65' && (await field(editor(), '品名').locator('input').first().inputValue()) === '布料', '點首頁的「最近幾筆」直接打開那一列');
  ok(await editor().getByLabel('長', { exact: true }).inputValue() === '60' && await editor().getByLabel('件數', { exact: true }).first().inputValue() === '8', '打開時尺寸也帶回來');
  await page.waitForURL((u) => !u.search.includes('edit='));
  ok(await editor().isVisible(), '網址的 edit= 會拿掉（重新整理不會一直打開），那一列還開著');
  await btn(editor(), '取消').click();

  console.log('5d. 廠商回覆截圖放在價格旁邊');
  await rowOf('五金零件').click();
  const fanBox = editor().locator('div.rounded-md.border', { has: page.getByRole('radiogroup', { name: '范范 計價' }) }).first();
  await fanBox.locator('label', { hasText: '范范 截圖' }).locator('input[type=file]').setInputFiles({ name: 'fan-reply.png', mimeType: 'image/png', buffer: await png() });
  await fanBox.locator('img[alt^="fan-reply"]').waitFor(); // 照片會壓縮成 JPEG（檔名變 .jpg）
  ok(psql("select category || ' ' || (supplier_quote_id is not null) || ' ' || (inquiry_id is null) from cargo_attachments where file_name like 'fan-reply%'") === 'supplier_reply true true',
    '截圖存在范范這次的報價底下（不是貨物照片，沒有成本權限的人看不到）');
  await btn(editor(), '取消').click();
  ok((await cell('五金零件', FAN).innerText()).includes('回覆截圖') && !(await cell('五金零件', XIAO).innerText()).includes('回覆截圖'), '表上范范的價格下面多一個「回覆截圖」，點了就看得到');
  ok((await cell('五金零件', FAN).locator('a', { hasText: '回覆截圖' }).getAttribute('href')).startsWith('/api/files/'), '「回覆截圖」連到截圖檔案');

  console.log('6. 詳細頁');
  await page.goto(`${BASE}/inquiries/${inqId}`);
  await see('從快速報價表直接填整批');
  const detail = await page.locator('body').innerText();
  ok(detail.includes('400') && detail.includes('0.3') && detail.includes('27,200'), '詳細頁顯示整批貨重材積、提貨時間、ETA、賣價');
  ok(detail.includes('20,000') && detail.includes('20,800'), '詳細頁的價格紀錄看得到范范、小小的價格');
  ok(!detail.includes('建立客戶報價'), '報價單藏起來時，詳細頁沒有「建立客戶報價」');
  ok(await page.locator('main').getByRole('link', { name: '← 快速報價表' }).isVisible(), '返回連結回到快速報價表');

  console.log('7. 下載 Excel（版面同小三通報價.xlsx，范范、小小並排）');
  const res = await page.request.get(`${BASE}/api/export/quick`);
  ok(res.status() === 200, 'Excel 下載成功');
  const buf = await res.body();
  fs.writeFileSync(path.join(OUT, '快速報價表-範例.xlsx'), buf);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  const XHEAD = ['客戶', '品名', '詢價時間', '提貨時間', '尺寸（公分）', '貨重 / 材積', '計費重量 KG', '進／出口', '海運／海快', '范范（每公斤）', '小小（每公斤）', 'ETA', '賣價', '賣價約合'];
  const xhead = XHEAD.map((_, i) => ws.getCell(2, i + 1).value);
  ok(String(ws.getCell(1, 1).value).startsWith('范范／小小') && ws.getCell(1, 1).isMerged, '第一列是合併置中的「范范／小小 價格」');
  ok(JSON.stringify(xhead) === JSON.stringify(XHEAD), `第二列欄位：${xhead.join('、')}`);
  ok(ws.rowCount === 6 && ws.getColumn(2).width === 30, `資料 4 列、品名欄夠寬（共 ${ws.rowCount} 列）`);
  const xr = [3, 4, 5, 6].find((r) => ws.getCell(r, 2).value === '五金零件');
  const fc = ws.getCell(xr, 10);
  ok(fc.value === 50 && String(fc.numFmt).includes('/kg') && fc.font?.bold && String(fc.fill?.fgColor?.argb).endsWith('DCFCE7') && !ws.getCell(xr, 11).font?.bold,
    'Excel 裡是每公斤單價（數字可以計算，顯示 NT$50/kg），比較便宜的那格綠底粗體');
  ok(ws.getCell(xr, 7).value === 400 && ws.getCell(xr, 13).value === 68 && ws.getCell(xr, 14).value === 27200, 'Excel 有計費重量 400、賣價每公斤 68、約合 27,200');
  const br = [3, 4, 5, 6].find((r) => ws.getCell(r, 2).value === '布料');
  ok(ws.getCell(br, 5).value === '60×40×50 cm ×8' && ws.getCell(br, 8).value === '出口' && ws.getCell(br, 9).value === '海運', 'Excel 有尺寸、進／出口、海運／海快');

  console.log('8. 沒有成本權限的帳號');
  psql(`update users set role = 'staff', can_view_cost = false where username = 'demo'`);
  try {
    const html = await (await page.request.get(`${BASE}/quick`)).text();
    ok(!/NT\$52\/kg|20,800|20800\.00|52\.0000|fan-reply/.test(html), '傳到瀏覽器的資料沒有廠商價格、沒有回覆截圖');
    const dhtml = await (await page.request.get(`${BASE}/inquiries/${inqId}`)).text();
    ok(!/fan-reply|20,800/.test(dhtml), '詳細頁也看不到廠商價格和回覆截圖');
    await page.goto(`${BASE}/quick`);
    await rowOf('五金零件').waitFor();
    ok(await cell('五金零件', FAN).innerText() === '✓ 已報價' && await cell('塑膠外殼', FAN).innerText() === '—', '只看得到「✓ 已報價」，看不到金額');
    ok(!(await rowOf('五金零件').innerText()).includes('價差'), '也看不到價差');
    await rowOf('塑膠外殼').click();
    ok(await editor().getByLabel('范范 價格').count() === 0, '編輯時也沒有廠商價格欄');
    await btn(editor(), '取消').click();
    await rowOf('電子零件').click();
    await editor().getByLabel('貨重 KG').fill('150');
    await btn(editor(), '儲存').click();
    await waitText('150 KG');
    ok(psql(`select charge_qty::numeric(10,0) || ' ' || estimated_total from supplier_quotes where inquiry_id = '${elecId}' and supplier_id = '${xiaoId}' and superseded_at is null and deleted_at is null`) === '150 900.00',
      '沒有成本權限的人改了貨重，廠商的每公斤價格一樣自動重算（6 × 150 = 900）');
  } finally {
    psql(`update users set role = 'admin', can_view_cost = true where username = 'demo'`);
  }

  console.log('9. 功能開關（系統設定 → 一般設定）');
  await page.goto(`${BASE}/settings/general`);
  const sw = page.getByRole('switch', { name: '詢價管理' });
  ok((await sw.getAttribute('aria-checked')) === 'false' && (await page.getByRole('switch', { name: '報價單' }).getAttribute('aria-checked')) === 'false', '詢價管理、報價單預設是「隱藏」');
  await sw.click();
  await sw.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await nav.getByRole('button', { name: '詢價' }).waitFor();
  await nav.getByRole('button', { name: '詢價' }).click();
  await nav.getByRole('link', { name: '詢價管理' }).click();
  await page.waitForURL(/\/inquiries$/);
  ok((await page.locator('body').innerText()).includes('五金零件'), '打開「詢價管理」：選單回來，快速報價表的資料都在');
  ok(await page.locator('header').first().getByRole('link', { name: '新增詢價' }).isVisible(), '上方的「新增詢價」也回來');
  ok(psql(`select value::text from system_settings where key = 'features'`).includes('"inquiries": true'), '設定存好了');
  await page.goto(`${BASE}/settings/general`);
  await sw.click();
  await sw.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await page.waitForFunction(() => !document.querySelector('aside')?.innerText.includes('詢價'));
  ok(true, '關掉後又藏起來');

  console.log('10. 選單收合');
  await page.goto(`${BASE}/quick`);
  await nav.getByRole('button', { name: '客戶／廠商' }).click();
  await shot('sidebar-expanded');
  await nav.getByRole('button', { name: '收合選單' }).dispatchEvent('click');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await nav.waitFor();
  ok((await nav.boundingBox()).width < 80, '選單可以縮成只有圖示，重新整理後保持');
  await nav.getByRole('button', { name: '客戶／廠商' }).hover();
  await nav.getByRole('link', { name: '小小' }).waitFor();
  ok(true, '縮起來時，滑過圖示會跳出子選單');
  await shot('sidebar-mini');
  await nav.getByTitle('展開選單').dispatchEvent('click'); // 開發模式左下角的 Next.js 標誌會擋住，正式環境沒有
  await page.reload();
  await page.waitForLoadState('networkidle');
  await nav.waitFor();
  ok((await nav.boundingBox()).width > 200, '可以再展開');

  console.log('10b. 儲存，再新增一筆（同一個客戶連續記好幾筆貨）');
  await page.goto(`${BASE}/quick`);
  await btn(page, '新增一列').click();
  await fill(editor(), '客戶', '新光貿易');
  await fill(editor(), '品名', '玻璃瓶');
  await pick(editor(), '進口／出口', '出口');
  await price(editor(), '范范', '45');
  await btn(editor(), '儲存，再新增一筆').click();
  await page.getByText('已儲存「玻璃瓶」').waitFor();
  ok(await field(editor(), '客戶').locator('input').first().inputValue() === '新光貿易' && await field(editor(), '品名').locator('input').first().inputValue() === '', '下一筆已帶好客戶，品名空白');
  ok(await editor().getByRole('radio', { name: '出口', exact: true }).getAttribute('aria-checked') === 'true', '進口／出口也跟上一筆一樣');
  await rowOf('玻璃瓶').waitFor();
  await fill(editor(), '品名', '紙箱');
  await price(editor(), '小小', '42');
  await shot('quick-save-and-next');
  await btn(editor(), '儲存').click();
  await rowOf('紙箱').waitFor();
  ok(psql("select count(*) from inquiries i join customers c on c.id = i.customer_id where c.name = '新光貿易' and i.product_name in ('玻璃瓶', '紙箱') and i.direction = 'export'") === '2',
    '連續存了兩筆：玻璃瓶、紙箱');
  await editor().waitFor({ state: 'detached' });
  ok(true, '最後按「儲存」就收起來');

  console.log('11. 手機');
  const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-TW', timezoneId: 'Asia/Taipei', storageState: await ctx.storageState() });
  const mp = await phone.newPage();
  await mp.goto(`${BASE}/quick`);
  await mp.locator('table').waitFor({ state: 'detached' }); // 手機先畫桌機表格、再換成卡片
  const card = mp.getByRole('button', { name: /五金零件/ }).first();
  await card.waitFor();
  const ct = await card.innerText();
  ok(ct.includes('范范') && ct.includes('小小') && ct.includes('NT$50/kg') && ct.includes('NT$52/kg') && ct.includes('進口') && ct.includes('海運') && ct.includes('價差'),
    '手機卡片：進口・海運、范范、小小的每公斤價格並排，下面是價差');
  ok(await mp.getByRole('button', { name: '複製給客戶 大成五金 五金零件' }).isVisible() && await mp.getByRole('button', { name: '複製成新的一列 五金零件' }).isVisible(),
    '手機卡片下面有「複製給客戶」「複製一列」按鈕');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-quick.png`) });
  const tabs = mp.getByRole('navigation', { name: '快捷列' });
  ok(await tabs.isVisible() && await tabs.getByRole('link', { name: '報價表' }).getAttribute('aria-current') === 'page', '手機下方有快捷列：首頁、報價表、新增、行事曆、選單');
  await tabs.getByRole('link', { name: '新增一列' }).click();
  await mp.getByLabel('小小 價格').waitFor();
  await mp.waitForTimeout(300);
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-new-row.png`) });
  ok(true, '手機快捷列中間的「＋新增」直接打開空白列');
  const vh = mp.viewportSize().height;
  const saveBox = await mp.getByRole('button', { name: '儲存', exact: true }).boundingBox();
  ok(saveBox && saveBox.y + saveBox.height <= vh && saveBox.y > vh - 200, '「儲存」固定在畫面下方（快捷列上面），表單很長也不用捲到底');
  await mp.getByLabel('小小 價格').focus();
  await mp.waitForFunction(() => document.documentElement.classList.contains('typing'));
  ok(!(await tabs.isVisible()), '打字時快捷列先藏起來，不擋鍵盤');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-typing.png`) });
  await mp.getByLabel('小小 價格').blur();
  await tabs.waitFor();
  ok(true, '打完字快捷列就回來');
  await mp.goto(`${BASE}/quick`);
  await tabs.getByRole('button', { name: '更多選單' }).click();
  await mp.getByRole('button', { name: '關閉選單' }).click();
  await mp.getByRole('button', { name: '開啟選單' }).click();
  await mp.getByRole('button', { name: '客戶／廠商' }).click();
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-menu.png`) });
  ok(await mp.getByRole('link', { name: '范范' }).isVisible(), '手機選單一樣可以展開子項目');
  await mp.goto(`${BASE}/`);
  const tip = mp.getByRole('note', { name: '加到主畫面' });
  await tip.waitFor();
  ok((await tip.innerText()).includes('「分享」') && (await tip.innerText()).includes('加入主畫面'), 'iPhone 首頁教怎麼「加入主畫面」（分享 → 加入主畫面）');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-install-tip.png`) });
  await tip.getByRole('button', { name: '不用了，不再提示' }).click();
  await tip.waitFor({ state: 'detached' });
  await mp.reload();
  await mp.getByRole('navigation', { name: '快捷列' }).waitFor();
  await mp.waitForTimeout(800);
  ok(await tip.count() === 0, '按「不用了」之後就不再出現');
  await phone.close();

  console.log('12. 複製給客戶（LINE）');
  await page.goto(`${BASE}/quick`);
  await rowOf('布料').waitFor();
  await page.getByRole('button', { name: '複製給客戶 新光貿易 布料' }).click();
  const lineBox = page.getByRole('textbox', { name: '給客戶的報價文字' });
  await lineBox.waitFor();
  const lt = await lineBox.inputValue();
  ok(lt.includes('新光貿易 您好') && lt.includes('品名：布料') && lt.includes('出口・海運') && lt.includes('尺寸：60×40×50 cm ×8'), '給客戶的文字：品名、出口・海運、長寬高尺寸');
  ok(lt.includes('運費：NT$65/kg') && lt.includes('計費重量 520 kg，合計約 NT$33,800') && !lt.includes('依材積計'), '運費寫一公斤多少錢，再附計費重量和合計（只照實重，不寫「依材積計」）');
  ok(!/范范|小小|RMB|NT\$48|NT\$45/.test(lt), '文字裡沒有廠商名稱、沒有成本');
  await shot('line-copy');
  await btn(page, '複製文字').click();
  await page.getByText('已複製，打開 LINE 貼上就可以了').waitFor();
  ok((await page.evaluate(() => navigator.clipboard.readText())) === lt, '按「複製文字」就複製好了，到 LINE 貼上');
  const share = await page.getByRole('link', { name: '用 LINE 傳' }).getAttribute('href');
  ok(share.startsWith('https://line.me/R/share?text=') && decodeURIComponent(share.split('text=')[1]) === lt, '手機可以按「用 LINE 傳」直接分享');
  await page.getByRole('dialog').getByRole('button', { name: '關閉', exact: true }).last().click();
  await lineBox.waitFor({ state: 'detached' });

  console.log('12b. 複製成新的一列（在「更多」裡面）');
  await page.getByRole('button', { name: /^更多 .* 布料$/ }).click();
  await page.getByRole('button', { name: '複製成新的一列 布料' }).click();
  await page.getByText('已複製「新光貿易｜布料」').waitFor();
  const df = editor();
  ok(await field(df, '客戶').locator('input').first().inputValue() === '新光貿易' && await field(df, '品名').locator('input').first().inputValue() === '布料'
    && await df.getByLabel('長', { exact: true }).inputValue() === '60' && await df.getByLabel('件數', { exact: true }).first().inputValue() === '8'
    && await df.getByLabel('貨重 KG').inputValue() === '520' && await df.getByLabel('賣價', { exact: true }).inputValue() === '65', '客戶、品名、尺寸、貨重、賣價都帶好');
  ok(await df.getByLabel('范范 價格').inputValue() === '' && await df.getByRole('radiogroup', { name: '范范 幣別' }).getByRole('radio', { name: '人民幣 CNY' }).getAttribute('aria-checked') === 'true'
    && await df.getByRole('radio', { name: '出口', exact: true }).getAttribute('aria-checked') === 'true', '廠商價格空白要重新問（幣別先照上次選好）；出口也跟著帶');
  await fill(df, '品名', '布料（第二批）');
  await btn(df, '儲存').click();
  await rowOf('布料（第二批）').waitFor();
  ok(psql("select jsonb_array_length(bulk_dims) || ' ' || bulk_cbm::numeric(10,2) || ' ' || direction || ' ' || sell_unit_price::numeric(10,0) from inquiries where product_name = '布料（第二批）'") === '1 0.96 export 65',
    '改個品名就存成新的一列（尺寸、出口、賣價每公斤 65 都在）');

  console.log('12c. 從 LINE 貼上，自動填');
  await btn(page, '新增一列').click();
  const nf = editor();
  await nf.getByRole('button', { name: '從 LINE 貼上，自動填' }).click();
  await nf.getByLabel('貼上 LINE 訊息').fill('新光貿易 品名：玻璃杯 出口 海快 50*40*30 10箱 共200公斤 明天提貨');
  await btn(nf, '自動填入').click();
  await nf.getByText('已填入：').waitFor();
  await shot('line-paste');
  ok(await field(nf, '客戶').locator('input').first().inputValue() === '新光貿易' && await field(nf, '品名').locator('input').first().inputValue() === '玻璃杯', '客戶、品名自動填好');
  ok(await nf.getByRole('radio', { name: '出口', exact: true }).getAttribute('aria-checked') === 'true' && await nf.getByRole('radio', { name: '海快', exact: true }).getAttribute('aria-checked') === 'true', '出口、海快自動選好');
  ok(await nf.getByLabel('長', { exact: true }).inputValue() === '50' && await nf.getByLabel('寬', { exact: true }).inputValue() === '40' && await nf.getByLabel('高', { exact: true }).inputValue() === '30'
    && await nf.getByLabel('件數', { exact: true }).first().inputValue() === '10' && await nf.getByLabel('貨重 KG').inputValue() === '200' && await nf.getByLabel('材積 CBM').inputValue() === '0.6',
    '尺寸 50×40×30 × 10 箱、貨重 200 公斤、材積 0.6 自動填好');
  ok(await nf.locator('input[aria-label="提貨時間"]').inputValue() === tomorrow(), '「明天提貨」→ 提貨時間填明天');
  await price(nf, '范范', '30');
  await nf.getByLabel('選 范范 回覆截圖').setInputFiles({ name: 'glass-reply.png', mimeType: 'image/png', buffer: await png(320) });
  ok(await nf.getByRole('button', { name: '拿掉截圖 glass-reply.png' }).isVisible(), '新的一列也可以先選廠商回覆截圖，儲存後自動上傳');
  await btn(nf, '儲存').click();
  await rowOf('玻璃杯').waitFor();
  await nf.waitFor({ state: 'detached' });
  ok(psql("select transport_mode || ' ' || direction || ' ' || bulk_weight_kg::numeric(10,0) || ' ' || bulk_cbm::numeric(10,2) || ' ' || bulk_pieces || ' ' || pickup_date from inquiries where product_name = '玻璃杯'") === `海快 export 200 0.60 10 ${tomorrow()}`,
    '存好：海快、出口、200 kg、0.6 CBM、10 件、明天提貨');
  ok(psql("select notes from inquiries where product_name = '玻璃杯'").includes('50*40*30 10箱'), 'LINE 原文放進備註');
  ok(psql("select category || ' ' || (supplier_quote_id is not null) || ' ' || (inquiry_id is null) from cargo_attachments where file_name like 'glass-reply%'") === 'supplier_reply true true', '回覆截圖跟著范范的價格存好');
  await page.reload();
  await waitText('回覆截圖');
  ok((await cell('玻璃杯', FAN).innerText()).includes('回覆截圖'), '表上范范價格下面有「回覆截圖」');

  console.log('12d. 只看我的');
  psql("update inquiries set created_by = null where product_name = '塑膠外殼'");
  await page.reload();
  await rowOf('塑膠外殼').waitFor();
  const mineBtn = chips.getByRole('button', { name: /只看我的/ });
  ok(await mineBtn.getAttribute('aria-pressed') === 'false' && (await chip('全部').innerText()).includes('8'), '一開始看全部（8 筆）');
  await mineBtn.click();
  await page.waitForFunction(() => !document.querySelector('table tbody')?.innerText.includes('塑膠外殼'));
  ok(await mineBtn.getAttribute('aria-pressed') === 'true' && (await chip('全部').innerText()).includes('7') && (await sheet().locator('tbody').innerText()).includes('五金零件'),
    '按「只看我的」：別人建立的（塑膠外殼）先藏起來，筆數也跟著變');
  await shot('quick-only-mine');
  await page.reload();
  await rowOf('五金零件').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="篩選"] button[aria-pressed="true"]')].some((b) => b.textContent.includes('只看我的')));
  await page.waitForFunction(() => !document.querySelector('table tbody')?.innerText.includes('塑膠外殼'));
  ok(true, '重新整理後還是「只看我的」（記在這台裝置）');
  await mineBtn.click();
  await rowOf('塑膠外殼').waitFor();
  ok(true, '再按一次就看全部');
  psql("update inquiries set created_by = (select id from users where username = 'demo') where product_name = '塑膠外殼'");

  console.log('12e. 報表：范范／小小比價');
  await page.goto(`${BASE}/reports?r=compare`);
  await see('合計');
  const rep = await page.locator('main').innerText();
  ok(rep.includes('范范 報價') && rep.includes('小小 報價') && rep.includes('兩家都有報') && rep.includes('范范 比較便宜') && rep.includes('平均每公斤'), '月底比價報表：兩家各報幾筆、誰比較便宜、平均每公斤多少');
  await shot('report-compare', { fullPage: true });

  console.log('12f. 加到手機主畫面（網頁 App）');
  const mf = await page.request.get(`${BASE}/manifest.webmanifest`);
  const mj = await mf.json();
  ok(mf.status() === 200 && mj.short_name === '小三通' && mj.display === 'standalone' && mj.start_url === '/', '有 App 設定檔：名稱「小三通」、全螢幕打開');
  for (const ic of mj.icons) {
    const r = await page.request.get(new URL(ic.src, BASE).href);
    ok(r.status() === 200 && r.headers()['content-type'] === 'image/png', `圖示 ${ic.src} ${ic.sizes}`);
  }
  const headHtml = await page.content();
  ok(headHtml.includes('rel="manifest"') && headHtml.includes('apple-touch-icon'), '網頁有連到 App 設定檔和 iPhone 圖示');
  // 沒登入看得到的東西（App 說明、登入頁和它的程式）不能出現廠商名稱
  const anonCtx = await browser.newContext();
  const anon = anonCtx.request;
  const loginHtml = await (await anon.get(`${BASE}/login`)).text();
  const pubTexts = [JSON.stringify(mj), loginHtml];
  for (const src of new Set(loginHtml.match(/\/_next\/static\/[^"']+\.js/g) ?? [])) pubTexts.push(await (await anon.get(`${BASE}${src}`)).text());
  const leaks = pubTexts.filter((t) => /范范|小小/.test(t)).length;
  ok(pubTexts.length > 3 && leaks === 0, `沒登入看得到的 App 說明、登入頁和它的 ${pubTexts.length - 2} 個程式檔都沒有廠商名稱（范范、小小）`);
  await anonCtx.close();

  console.log('13. 還缺廠商價格的提醒（今日待辦、每天的 Email）');
  psql("update inquiries set inquiry_date = (now() at time zone 'Asia/Taipei')::date - 3 where product_name = '塑膠外殼'");
  await page.goto(`${BASE}/`);
  const todo = page.getByText('等回價：大成五金｜塑膠外殼').first();
  await todo.waitFor();
  ok((await page.locator('body').innerText()).includes('范范、小小還沒報價（詢價 3 天）'), '詢價超過 1 天還沒報齊 → 首頁「今日待辦」出現「等回價」，寫清楚哪幾家還沒報');
  ok(!(await page.locator('body').innerText()).includes('等回價：大成五金｜電子零件'), '今天才問的不會馬上提醒');
  await shot('home-quote-missing');
  await todo.click();
  await page.waitForURL(/\/quick/);
  await editor().waitFor();
  ok(await field(editor(), '品名').locator('input').first().inputValue() === '塑膠外殼', '點一下直接打開那一列去填價格');
  psql(`insert into system_settings (key, value) values ('notify', '{"emails":["e2e@example.com"],"app_url":null}') on conflict (key) do update set value = excluded.value`);
  await page.goto(`${BASE}/settings/reminders`);
  ok(await page.getByText('還缺廠商價格').first().isVisible(), '提醒設定多了「還缺廠商價格（范范、小小還沒回價）」，可以改天數、關掉');
  await btn(page, '立即執行今天的提醒').click();
  await page.getByText('已執行：').waitFor();
  const nrow = psql("select status || '|' || subject || '|' || item_count from notifications where rule_type = 'quote_missing'");
  ok(nrow.startsWith('skipped|') && nrow.includes('還有 1 筆貨等廠商回價') && nrow.endsWith('|1'), `每天的提醒信多一封「還有 1 筆貨等廠商回價」（本機沒設寄信，所以記成未寄出）：${nrow}`);

  console.log('14. 計費規則改了：還沒報價、沒成交的「每公斤」價格自動重算');
  const xiaoNow = () => psql(`select charge_qty::numeric(10,0) || ' ' || estimated_total || ' ' || coalesce(notes, '') from supplier_quotes where inquiry_id = '${elecId}' and supplier_id = '${xiaoId}' and superseded_at is null and deleted_at is null`);
  const sellNow = () => psql(`select sell_price from inquiries where id = '${elecId}'`);
  const flag = (reason) => psql(`insert into system_settings (key, value) values ('rules_recalc', '{"modes":["海快"],"reason":"${reason}"}') on conflict (key) do update set value = excluded.value`);
  // 海快只照實重：材積填 0.3 CBM 也還是 150 kg
  psql(`update inquiries set bulk_cbm = 0.3 where id = '${elecId}'`);
  // 模擬以前的規則（實重、材積重取大：0.3 × 1000 = 300 kg）算好的價格
  psql(`update charge_rules set chargeable_basis = 'max' where transport_mode = '海快' and deleted_at is null`);
  flag('測試：海快照材積算');
  await page.goto(`${BASE}/quick`);
  await rowOf('電子零件').waitFor();
  ok(xiaoNow() === '300 1800.00 測試：海快照材積算，依新的計費重量重算' && sellNow() === '3000.00', `（模擬以前「實重、材積重取大」）重算成 300 kg：小小 6 × 300 = 1,800、賣價 3,000（${xiaoNow()}）`);
  // 這次的系統更新：海運、海快改成只照實重 → 還沒報價、沒成交的自動重算回 150 kg
  psql(`update charge_rules set chargeable_basis = 'actual' where transport_mode = '海快' and deleted_at is null`);
  flag('測試：海快只照實重');
  await page.goto(`${BASE}/quick`);
  await rowOf('電子零件').waitFor();
  ok(xiaoNow() === '150 900.00 測試：海快只照實重，依新的計費重量重算' && sellNow() === '1500.00', `系統更新改成只照實重 → 打開報價表時重算回 150 kg：小小 900、賣價 1,500，另存新版本（${xiaoNow()}）`);
  ok(psql("select count(*) from system_settings where key = 'rules_recalc'") === '0' && psql("select count(*) from audit_logs where summary like '測試：海快只照實重：重算%'") === '1', '只重算一次，操作紀錄有寫');
  const t14 = await rowOf('電子零件').innerText();
  ok(t14.includes('≈ NT$900') && t14.includes('≈ NT$1,500'), '表上的約合金額跟著更新');
  await page.goto(`${BASE}/settings/rules`);
  const seaX = page.locator('tbody tr', { hasText: '海快預設' }).first();
  const seaXText = await seaX.innerText();
  ok(seaXText.includes('只用實際重量') && seaXText.includes('照海運的算法') && seaXText.includes('待確認'), '計費規則「海快預設」：只用實際重量、照海運的算法、待確認');
  ok((await page.locator('tbody tr', { hasText: '海運預設' }).first().innerText()).includes('只用實際重量') && (await page.locator('tbody tr', { hasText: '快遞預設' }).first().innerText()).includes('實重與材積重取大'),
    '海運也是只用實際重量；快遞照舊（實重與材積重取大）');
  await shot('rules-sea-express');
  const editRule = async (fn) => {
    await btn(seaX, '編輯').click();
    const dlg = page.getByRole('dialog');
    await fn(dlg);
    await btn(dlg, '儲存').click();
    await dlg.waitFor({ state: 'detached' });
  };
  const basis = (label) => (dlg) => dlg.getByRole('radiogroup', { name: '計費重量取法' }).getByRole('radio', { name: label }).click();
  await editRule(basis('實重與材積重取大'));
  ok(xiaoNow().startsWith('300 1800.00') && sellNow() === '3000.00', `在計費規則把海快改成「實重與材積重取大」→ 0.3 CBM × 1000 = 300 kg：小小 1,800、賣價 3,000 自動重算（${xiaoNow()}）`);
  await editRule((dlg) => dlg.getByLabel('CBM 係數').fill('600'));
  ok(xiaoNow().startsWith('180 1080.00') && sellNow() === '1800.00', `再把 1 CBM 改成 600 kg → 0.3 × 600 = 180 kg：小小 1,080、賣價 1,800（${xiaoNow()}）`);
  await editRule(async (dlg) => { await dlg.getByLabel('CBM 係數').fill('1000'); await basis('只用實際重量')(dlg); });
  ok(xiaoNow().startsWith('150 900.00') && sellNow() === '1500.00', '改回「只用實際重量」→ 又回到 150 kg');

  console.log('15. 價差太低的提醒（只提醒，不擋）');
  // 電子零件：賣價 NT$10/kg、小小 NT$6/kg → 每公斤只多 NT$4（預設至少要多 NT$10/kg、毛利率 15%）
  await page.goto(`${BASE}/quick`);
  await rowOf('電子零件').waitFor();
  ok((await chip('價差太低').innerText()).includes('1'), '篩選多一個「價差太低」：1 筆');
  ok((await cell('電子零件', SELL).getAttribute('class')).includes('bg-amber-50') && (await cell('電子零件', SELL).innerText()).includes('⚠'), '價差太低的賣價那格標黃色、有 ⚠');
  ok(!(await cell('五金零件', SELL).getAttribute('class')).includes('bg-amber-50'), '價差夠的（每公斤多 NT$18）不會標');
  await chip('價差太低').click();
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 1);
  ok((await sheet().locator('tbody').innerText()).includes('電子零件'), '按「價差太低」只留下電子零件');
  await chip('全部').click();
  await rowOf('電子零件').click();
  const lowN = editor().getByRole('note').filter({ hasText: '價差偏低' });
  await lowN.waitFor();
  ok((await lowN.innerText()).includes('每公斤只多 NT$4/kg（設定至少多 NT$10/kg）') && (await lowN.innerText()).includes('可以照樣儲存'), '編輯時賣價下面提醒：每公斤只多 NT$4/kg（設定至少多 NT$10/kg），可以照樣儲存');
  await editor().getByLabel('賣價', { exact: true }).fill('20');
  await lowN.waitFor({ state: 'detached' });
  ok(true, '賣價改成 NT$20/kg（多 NT$14）提醒馬上消失');
  await editor().getByLabel('賣價', { exact: true }).fill('10');
  await lowN.waitFor();
  await shot('margin-low-editor');
  await btn(editor(), '取消').click();
  await page.goto(`${BASE}/settings/general`);
  const perKgBox = page.getByLabel('每公斤至少多');
  ok(await perKgBox.inputValue() === '10' && await page.getByLabel('毛利率至少').inputValue() === '15' && await page.getByRole('switch', { name: '價差提醒' }).getAttribute('aria-checked') === 'true',
    '系統設定 → 一般設定 → 價差提醒：預設開啟，每公斤至少多 NT$10、毛利率至少 15%');
  await perKgBox.fill('3');
  await perKgBox.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await perKgBox.locator('xpath=ancestor::form[1]').getByText('已儲存').waitFor();
  ok(psql("select value->>'min_per_kg' from system_settings where key = 'margin_alert'") === '3', '改成每公斤至少多 NT$3 存好了');
  await shot('settings-margin-alert');
  await page.goto(`${BASE}/quick`);
  await rowOf('電子零件').waitFor();
  ok(await chip('價差太低').count() === 1 && (await chip('價差太低').innerText()).includes('0') && !(await cell('電子零件', SELL).getAttribute('class')).includes('bg-amber-50'), '改成 NT$3 之後，電子零件（多 NT$4）就不算太低');
  await page.goto(`${BASE}/settings/general`);
  await perKgBox.fill('10');
  await perKgBox.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await perKgBox.locator('xpath=ancestor::form[1]').getByText('已儲存').waitFor();

  console.log('16. 複製給客戶：先提醒價差太低、記下報給客戶的日期、存成圖片');
  await page.goto(`${BASE}/quick`);
  await rowOf('電子零件').waitFor();
  await page.getByRole('button', { name: '複製給客戶 大成五金 電子零件' }).click();
  const dlg16 = page.getByRole('dialog');
  const warn16 = dlg16.getByRole('alert');
  await warn16.waitFor();
  ok((await warn16.innerText()).includes('價差偏低') && (await warn16.innerText()).includes('只是提醒'), '複製給客戶前先提醒「價差偏低」（只是提醒，照樣可以複製）');
  const txt16 = await dlg16.getByRole('textbox', { name: '給客戶的報價文字' }).inputValue();
  ok(!/范范|小小|NT\$6\/kg|1,800/.test(txt16), '提醒只在這個畫面，給客戶的文字一樣沒有廠商和成本');
  await btn(dlg16, '複製文字').click();
  await dlg16.getByText('已記下今天報給客戶').waitFor();
  ok((await dlg16.innerText()).includes('2 天後客戶還沒回，首頁「今日待辦」會提醒你'), '複製後記下今天報給客戶：2 天後還沒回會提醒');
  ok(psql(`select status || ' ' || (customer_sent_at is not null) from inquiries where id = '${elecId}'`) === 'awaiting_customer true', '狀態變成「等待客戶確認」，記下報給客戶的時間');
  await btn(dlg16, '存成圖片').click();
  const pic = dlg16.getByRole('img', { name: '報價圖片預覽' });
  await pic.waitFor();
  await shot('line-image');
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg16.getByRole('link', { name: '下載圖片' }).click()]);
  const dlPath = path.join(OUT, 'quote-image.png');
  await dl.saveAs(dlPath);
  const pngBuf = fs.readFileSync(dlPath);
  ok(pngBuf.subarray(1, 4).toString() === 'PNG' && pngBuf.readUInt32BE(16) === 1080 && pngBuf.readUInt32BE(20) > 600 && /^quote-INQ-\d{6}-\d{4}-\d{8}\.png$/.test(dl.suggestedFilename()),
    `按「存成圖片」→ 下載 PNG（寬 1080、高 ${pngBuf.readUInt32BE(20)}），可以直接傳 LINE（檔名 ${dl.suggestedFilename()}）`);
  ok((await dlg16.innerText()).includes('長按圖片'), '手機提示：長按圖片儲存或分享');
  await dlg16.getByRole('textbox', { name: '給客戶的報價文字' }).fill(`${txt16}\n另外加保險`);
  await pic.waitFor({ state: 'detached' });
  ok(true, '改了文字，舊圖片就拿掉（要重新產生）');
  await dlg16.getByRole('button', { name: '關閉', exact: true }).last().click();
  await dlg16.waitFor({ state: 'detached' });
  await page.waitForFunction(() => [...document.querySelectorAll('table tbody tr')].some((r) => r.innerText.includes('電子零件') && r.innerText.includes('已報客戶')));
  ok(true, '表上這列標「已報客戶 M/D」');

  console.log('17. 等客戶回覆的提醒（首頁今日待辦、每天的 Email）');
  psql(`update inquiries set customer_sent_at = now() - interval '3 days' where id = '${elecId}'`);
  await page.goto(`${BASE}/`);
  const cf = page.getByText('等客戶回覆：大成五金｜電子零件').first();
  await cf.waitFor();
  const homeText = await page.locator('body').innerText();
  ok(homeText.includes('報價後 3 天還沒回'), '報給客戶 3 天還沒回 → 首頁「今日待辦」出現「等客戶回覆」');
  ok(!homeText.includes('等客戶回覆：新光貿易｜布料'), '今天才報的（布料）不會馬上提醒');
  await shot('home-customer-followup');
  await page.goto(`${BASE}/settings/reminders`);
  ok(await page.getByText('等客戶回覆').first().isVisible(), '提醒設定多了「等客戶回覆」，可以改天數、關掉');
  await btn(page, '立即執行今天的提醒').click();
  await page.getByText('已執行：').waitFor();
  const cfRow = psql("select subject || '|' || item_count from notifications where rule_type = 'customer_followup'");
  ok(cfRow.includes('還有 1 筆報價等客戶回覆') && cfRow.endsWith('|1'), `每天的提醒信多一封「還有 1 筆報價等客戶回覆」：${cfRow}`);
  ok(psql("select body from notifications where rule_type = 'customer_followup'").includes('大成五金｜電子零件：報價後 3 天還沒回'), '信裡寫：客戶｜品名，報價後幾天還沒回');
  await page.goto(`${BASE}/`);
  await page.getByText('等客戶回覆：大成五金｜電子零件').first().click();
  await page.waitForURL(/\/quick/);
  await editor().waitFor();
  const ask = editor().getByText('客戶回覆了嗎？');
  await ask.waitFor();
  ok(await btn(editor(), '客戶答應了').isVisible() && await btn(editor(), '客戶不要了').isVisible(), '點待辦直接打開那一列，上面問「客戶回覆了嗎？」：客戶答應了／客戶不要了');
  await shot('customer-answer');
  await btn(editor(), '取消').click();

  console.log('18. 客戶不要了（可以改回進行中）');
  await rowOf('塑膠外殼').click();
  await btn(editor(), '客戶不要了').click();
  await editor().getByRole('button', { name: '價格太高', exact: true }).click();
  ok(await editor().getByLabel('客戶不要的原因').inputValue() === '價格太高', '點原因按鈕就填好（也可以自己寫）');
  await btn(editor(), '確定：客戶不要了').click();
  await page.waitForFunction(() => [...document.querySelectorAll('table tbody tr')].some((r) => r.innerText.includes('塑膠外殼') && r.innerText.includes('客戶不要了')));
  ok(psql("select status || ' ' || lost_reason from inquiries where product_name = '塑膠外殼'") === 'lost 價格太高', '狀態「未成交」，原因「價格太高」');
  await editor().getByText('客戶不要了（價格太高）').waitFor();
  ok(true, '編輯畫面直接顯示「客戶不要了（價格太高）」，旁邊有「改回進行中」');
  await btn(editor(), '改回進行中').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('table tbody tr')].some((r) => r.innerText.includes('塑膠外殼') && r.innerText.includes('客戶不要了')));
  ok(psql("select status from inquiries where product_name = '塑膠外殼'") === 'pending_cost', '按「改回進行中」回到還在問價格');
  if (await editor().count()) await btn(editor(), '取消').click();

  console.log('19. 客戶答應了 → 自己選廠商 → 成交');
  ok(psql('select count(*) from orders') === '0', '還沒有成交案件');
  await page.getByRole('button', { name: '客戶答應了 大成五金 電子零件' }).click();
  const deal = page.getByRole('dialog');
  const pickSup = deal.getByRole('radiogroup', { name: '合作廠商' });
  await pickSup.waitFor();
  ok(await pickSup.getByRole('radio', { checked: true }).count() === 0 && await btn(deal, '確認成交').isDisabled(), '系統不會幫你選廠商：要自己點一家，才能按「確認成交」');
  const dealText = await deal.innerText();
  ok(dealText.includes('NT$10/kg × 計費 150 kg ≈ NT$1,500') && dealText.includes('NT$6/kg') && dealText.includes('還沒報價'), '看得到賣價（每公斤 × 計費重量）、各家價格（范范還沒報價）');
  await pickSup.getByRole('radio', { name: '小小' }).click();
  ok((await deal.innerText()).includes('⚠ 價差偏低'), '選了小小，再提醒一次價差偏低（不擋）');
  await shot('deal-dialog');
  await btn(deal, '確認成交').click();
  await deal.getByText('✓ 已成交，成交案件').waitFor();
  const ord = psql(`select o.order_no || '|' || s.name || '|' || o.sales_amount || '|' || o.est_cost || '|' || q.status || '|' || i.status from orders o join suppliers s on s.id = o.supplier_id join quotations q on q.id = o.quotation_id join inquiries i on i.id = o.inquiry_id where o.inquiry_id = '${elecId}'`);
  ok(/^ORD-.+\|小小\|1500\.00\|900\.00\|accepted\|won$/.test(ord), `建立成交案件：合作廠商小小、賣 NT$1,500、成本 NT$900，自動附一張報價單（${ord}）`);
  ok(psql(`select internal_notes from quotation_versions v join quotations q on q.id = v.quotation_id where q.inquiry_id = '${elecId}'`).includes('快速報價表'), '自動附的報價單註明是從快速報價表成交的');
  ok(psql("select count(*) from shipments where actual_ship_date is not null") === '0' && psql("select count(*) from receivables") === '0', '成交不會自動標出貨、不會自動請款');
  await deal.getByRole('link', { name: '看成交案件（出貨、請款）' }).click();
  await page.waitForURL(/\/orders\//);
  await see(ord.split('|')[0]);
  ok((await page.locator('main').innerText()).includes('小小'), '打開成交案件：接著出貨、請款、結帳');
  await page.goto(`${BASE}/quick`);
  await rowOf('電子零件').waitFor();
  ok((await rowOf('電子零件').innerText()).includes(`已成交 ${ord.split('|')[0]}`) && await rowOf('電子零件').getByRole('link', { name: `成交案件 ${ord.split('|')[0]}` }).isVisible(),
    '表上這列變「已成交 ORD-…」，按鈕換成連到成交案件');
  await page.goto(`${BASE}/`);
  await page.getByText('今日待辦').first().waitFor();
  ok(!(await page.locator('body').innerText()).includes('等客戶回覆：大成五金｜電子零件'), '成交後「等客戶回覆」的待辦就消失');
  // 從編輯畫面成交：玻璃杯（范范 NT$30/kg）先補小小的價格和賣價，再選范范
  await page.goto(`${BASE}/quick`);
  await rowOf('玻璃杯').click();
  await editor().getByLabel('小小 價格', { exact: true }).fill('35');
  await editor().getByLabel('賣價', { exact: true }).fill('45');
  await btn(editor(), '儲存').click();
  await editor().waitFor({ state: 'detached' });
  // 要等「玻璃杯」這一列更新（玻璃瓶那列本來就有 NT$45/kg，只等文字會太早點）
  await sheet().locator('tbody tr', { hasText: '玻璃杯' }).filter({ hasText: 'NT$45/kg' }).first().waitFor();
  await rowOf('玻璃杯').click();
  await btn(editor(), '客戶答應了').click();
  const deal2 = page.getByRole('dialog').filter({ hasText: '客戶答應了：新光貿易｜玻璃杯' });
  ok((await deal2.innerText()).includes('✓ 比較便宜'), '比較便宜的那家有標示（只是標示，還是要自己選）');
  await deal2.getByRole('radio', { name: '范范' }).click();
  await btn(deal2, '確認成交').click();
  await deal2.getByText('✓ 已成交，成交案件').waitFor();
  ok(psql("select s.name || '|' || o.sales_amount || '|' || o.est_cost from orders o join suppliers s on s.id = o.supplier_id join inquiries i on i.id = o.inquiry_id where i.product_name = '玻璃杯'") === '范范|9000.00|6000.00',
    '從編輯畫面也可以成交：選范范，賣 NT$45 × 200 kg = NT$9,000、成本 NT$30 × 200 kg = NT$6,000（海快只照實重，0.6 CBM 不算）');
  await deal2.getByRole('button', { name: '關閉', exact: true }).last().click();

  console.log('20. 記住每個客戶上次的價格，一按帶入');
  await page.goto(`${BASE}/quick`);
  await btn(page, '新增一列').click();
  await fill(editor(), '客戶', '大成五金');
  await fill(editor(), '品名', '五金零件');
  const last = editor().getByRole('group', { name: '這位客戶之前的價格' });
  await last.waitFor();
  const lastItems = await last.getByRole('listitem').allInnerTexts();
  ok(lastItems.length === 3 && lastItems[0].includes('五金零件') && lastItems[0].includes('同品名') && lastItems[0].includes('NT$68/kg'),
    `填好客戶、品名 → 下面列出這位客戶之前的價格，同品名的排第一（NT$68/kg）：${lastItems.join(' / ').replace(/\n/g, ' ')}`);
  ok(lastItems.some((x) => x.includes('電子零件') && x.includes('成交過')), '成交過的有標「成交過」');
  ok(lastItems.some((x) => x.includes('塑膠外殼') && x.includes('整筆 NT$900')), '其他品名也列出來（整筆 NT$900）');
  await last.scrollIntoViewIfNeeded();
  await shot('last-prices');
  await last.getByRole('button', { name: /^帶入 .*五金零件/ }).click();
  ok(await editor().getByLabel('賣價', { exact: true }).inputValue() === '68' && await editor().getByRole('radiogroup', { name: '賣價計價' }).getByRole('radio', { name: '每公斤' }).getAttribute('aria-checked') === 'true',
    '按「帶入」：賣價填好 68、每公斤');
  await last.getByRole('button', { name: /^帶入 .*塑膠外殼/ }).click();
  ok(await editor().getByLabel('賣價', { exact: true }).inputValue() === '900' && await editor().getByRole('radiogroup', { name: '賣價計價' }).getByRole('radio', { name: '整筆' }).getAttribute('aria-checked') === 'true',
    '帶入整筆的也會切成「整筆」');
  await fill(editor(), '客戶', '沒來過的客戶');
  await last.waitFor({ state: 'detached' });
  ok(true, '新客戶沒有紀錄就不顯示');
  await btn(editor(), '取消').click();

  ok(errors.length === 0, `沒有伺服器錯誤${errors.length ? `：${errors.join('；')}` : ''}`);
  console.log('\n全部通過');
} catch (e) {
  console.error(`\n✘ ${e.message}`);
  if (errors.length) console.error(errors.join('\n'));
  await page.screenshot({ path: path.join(OUT, 'fail.png'), fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
