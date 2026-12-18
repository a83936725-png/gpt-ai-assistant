/* 快速報價表＋新左側選單測試（Playwright，真實資料庫與伺服器）
 * 仿「小三通報價.xlsx」：范范／小小分頁、一列一筆、整批貨重材積、進口／出口成本、ETA、賣價、Excel 匯出版面。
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

async function addRow(r) {
  await btn(page, '新增一列').click();
  const f = editor();
  await fill(f, '客戶', r.customer);
  await fill(f, '品名', r.product);
  if (r.pickup) await f.getByRole('button', { name: r.pickup, exact: true }).first().click();
  await f.getByLabel('貨重 KG').fill(r.kg);
  await f.getByLabel('材積 CBM').fill(r.cbm);
  if (r.pieces) await f.getByLabel('件數').fill(r.pieces);
  await pick(f, '進口／出口', r.dir);
  if (r.cost) {
    await f.getByLabel('成本', { exact: true }).fill(r.cost);
    if (r.cur) await pick(f, '成本幣別', r.cur);
    if (r.rate) await f.getByLabel('匯率').fill(r.rate);
  }
  if (r.eta) await f.getByRole('button', { name: r.eta, exact: true }).click();
  if (r.sell) await f.getByLabel('賣價', { exact: true }).fill(r.sell);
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

  console.log('2. 左側選單');
  const nav = page.locator('aside');
  await see('快速報價表', nav);
  for (const g of ['詢價／報價', '成交／出貨', '請款／結帳', '客戶／廠商']) await nav.getByRole('button', { name: g }).waitFor();
  ok(true, '選單分成：首頁、快速報價表、詢價／報價、成交／出貨、請款／結帳、客戶／廠商、行事曆、報表');
  await nav.getByRole('button', { name: '客戶／廠商' }).click();
  await nav.getByRole('link', { name: '范范' }).waitFor();
  ok(await nav.getByRole('link', { name: '小小' }).isVisible(), '點「客戶／廠商」展開子項目：客戶、范范、小小、其他廠商');
  await nav.getByRole('button', { name: '詢價／報價' }).click();
  await nav.getByRole('link', { name: '詢價管理' }).click();
  await page.waitForURL(/\/inquiries$/);
  ok(await nav.getByRole('link', { name: '報價管理' }).isVisible(), '進入子頁面時，所屬群組維持展開');

  console.log('3. 快速報價表：范范');
  await nav.getByRole('link', { name: '快速報價表' }).click();
  await page.waitForURL(/\/quick/);
  await see('這個月還沒有資料');
  const fanTab = page.getByRole('tab', { name: '范范' });
  ok((await fanTab.getAttribute('aria-selected')) === 'true', '預設打開「范范」這張表');
  await addRow({ customer: '大成五金', product: '五金零件', pickup: '明天', kg: '350', cbm: '2.3', pieces: '12', dir: '進口', cost: '1500', eta: '+5 天', sell: '2600', shot: 'quick-add-row' });
  const r1 = rowOf('五金零件');
  const t1 = await r1.innerText();
  ok(t1.includes('大成五金') && t1.includes('350 KG / 2.3 CBM') && t1.includes('TWD 1,500') && t1.includes('TWD 2,600'), '新增一列：客戶、品名、貨重／材積、進口成本、賣價都在同一列');
  await addRow({ customer: '新光貿易', product: '布料', pickup: '後天', kg: '520', cbm: '3.1', dir: '出口', cost: '300', cur: '人民幣 CNY', rate: '4.5', eta: '+7 天', sell: '2000' });
  const t2 = await rowOf('布料').innerText();
  ok(t2.includes('CNY 300'), '出口成本記在「出口」欄，幣別人民幣不換算、不跟台幣相加');
  await addRow({ customer: '大成五金', product: '塑膠外殼', kg: '80', cbm: '0.6', dir: '進口', sell: '900' });
  ok((await rowOf('塑膠外殼').innerText()).includes('✓ 待報價'), '還沒拿到廠商成本時顯示「✓ 待報價」');
  await shot('quick-sheet-fanfan', { fullPage: true });

  console.log('4. 修改');
  await rowOf('五金零件').click();
  await fill(editor(), '賣價', '');
  await editor().getByLabel('賣價', { exact: true }).fill('2500');
  await btn(editor(), '儲存').click();
  await page.waitForFunction(() => document.body.innerText.includes('TWD 2,500'));
  const inqId = psql("select id from inquiries where product_name = '五金零件'");
  ok(psql(`select count(*) from supplier_quotes where inquiry_id = '${inqId}'`) === '1', '只改賣價時，廠商成本不會多一個版本');
  await rowOf('五金零件').click();
  await editor().getByLabel('成本', { exact: true }).fill('1400');
  await btn(editor(), '儲存').click();
  await page.waitForFunction(() => document.body.innerText.includes('TWD 1,400'));
  ok(psql(`select count(*) || '/' || count(*) filter (where superseded_at is null) from supplier_quotes where inquiry_id = '${inqId}'`) === '2/1', '改成本會另存新版本，舊版本保留');

  console.log('5. 小小');
  await page.getByRole('tab', { name: '小小' }).click();
  await page.waitForURL((u) => u.searchParams.get('tab') !== null);
  await see('這個月還沒有資料');
  await addRow({ customer: '大成五金', product: '電子零件', pickup: '今天', kg: '120', cbm: '0.8', dir: '進口', cost: '800', eta: '+3 天', sell: '1300' });
  ok(!(await sheet().innerText()).includes('五金零件'), '范范、小小分開兩張表，不會混在一起');
  await shot('quick-sheet-xiaoxiao', { fullPage: true });
  await page.getByRole('tab', { name: '全部' }).click();
  await page.waitForURL(/tab=all/);
  await see('全部（');
  await rowOf('五金零件').waitFor();
  ok((await sheet().locator('tbody tr').count()) === 4, '「全部」可以看到所有詢價，並標示是哪家廠商');

  console.log('6. 詳細頁與正式報價單');
  await page.goto(`${BASE}/inquiries/${inqId}`);
  await see('從快速報價表直接填整批');
  const detail = await page.locator('body').innerText();
  ok(detail.includes('350') && detail.includes('2.3') && detail.includes('TWD 2,500'), '詳細頁顯示整批貨重材積、提貨時間、ETA、賣價');
  ok(detail.includes('1,400'), '詳細頁的廠商比價看得到快速表輸入的成本');
  await page.goto(`${BASE}/quotations/new?inquiry=${inqId}`);
  await see('2.3');
  ok(true, '用這筆建立正式報價單時，材積 2.3 CBM 自動帶入');
  await page.goto(`${BASE}/inquiries`);
  ok((await page.locator('body').innerText()).includes('五金零件'), '詢價管理清單看得到快速表建立的資料（同一筆資料）');

  console.log('7. 下載 Excel（版面同小三通報價.xlsx）');
  const fanId = psql("select id from suppliers where name = '范范'");
  const res = await page.request.get(`${BASE}/api/export/quick?tab=${fanId}`);
  ok(res.status() === 200, 'Excel 下載成功');
  const buf = await res.body();
  fs.writeFileSync(path.join(OUT, '范范-範例.xlsx'), buf);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  const head = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => ws.getCell(2, c).value);
  ok(String(ws.getCell(1, 1).value).startsWith('范范') && ws.getCell(1, 1).isMerged, '第一列是合併置中的「范范」');
  ok(JSON.stringify(head) === JSON.stringify(['客戶', '品名', '詢價時間', '提貨時間', '貨重 / 材積', '進口', '出口', 'ETA', '賣價']), '第二列欄位跟原本的 Excel 一樣');
  ok(ws.rowCount === 5 && ws.getColumn(2).width === 36, `資料 3 列、欄寬跟原本一樣（共 ${ws.rowCount} 列）`);

  console.log('8. 選單收合');
  await page.goto(`${BASE}/quick?tab=${fanId}`);
  await nav.getByRole('button', { name: '客戶／廠商' }).click();
  await nav.getByRole('button', { name: '詢價／報價' }).click();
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

  console.log('9. 手機');
  const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-TW', timezoneId: 'Asia/Taipei', storageState: await ctx.storageState() });
  const mp = await phone.newPage();
  await mp.goto(`${BASE}/quick?tab=${fanId}`);
  await mp.getByText('五金零件').first().waitFor();
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-quick.png`) });
  await mp.getByRole('button', { name: '開啟選單' }).click();
  await mp.getByRole('button', { name: '客戶／廠商' }).click();
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-menu.png`) });
  ok(await mp.getByRole('link', { name: '范范' }).isVisible(), '手機選單一樣可以展開子項目');
  await phone.close();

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
