/* 快速報價表＋左側選單測試（Playwright，真實資料庫與伺服器）
 * 仿「小三通報價.xlsx」：一列一筆貨，同一列並排填范范、小小的價格，系統標出比較便宜的那家（只標示、不自動選）。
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
/** 表格第 i 欄（0 起算）；欄位：客戶、品名、詢價時間、提貨時間、貨重/材積、進/出口、范范、小小、ETA、賣價 */
const cell = (text, i) => rowOf(text).locator('td').nth(i);
const FAN = 6;
const XIAO = 7;
const isCheaper = async (text, i) => (await cell(text, i).getAttribute('class')).includes('bg-green-50') && (await cell(text, i).innerText()).startsWith('✓');
const waitText = (t) => page.waitForFunction((t) => document.querySelector('table')?.innerText.includes(t), t);

/** 一家廠商的價格；cur/rate 不填就是台幣 */
async function price(f, name, amount, cur, rate) {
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
  await f.getByLabel('貨重 KG').fill(r.kg);
  await f.getByLabel('材積 CBM').fill(r.cbm);
  if (r.pieces) await f.getByLabel('件數').fill(r.pieces);
  await pick(f, '進口／出口', r.dir);
  if (r.fan) await price(f, '范范', ...r.fan);
  if (r.xiao) await price(f, '小小', ...r.xiao);
  if (r.eta) await f.getByRole('button', { name: r.eta, exact: true }).click();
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
  await btn(editor(), '取消').click();
  await see('這個月還沒有資料');
  ok(await page.getByText('第一次用？先放幾筆示範資料看看').isVisible() && await btn(page, '放入示範資料').isVisible(), '第一次用（還沒有任何資料）時，提示可以「放入示範資料」');
  const head = await sheet().locator('thead tr').nth(1).innerText();
  ok(['客戶', '品名', '貨重 / 材積', '范范', '小小', 'ETA', '賣價'].every((h) => head.includes(h)), '表頭：客戶、品名…范范、小小並排，後面是 ETA、賣價');
  ok((await sheet().locator('thead tr').first().innerText()).includes('范范／小小 價格'), '表格標題「范范／小小 價格（N 月）」');

  console.log('4. 一列同時填兩家');
  await addRow({
    customer: '大成五金', product: '五金零件', pickup: '明天', kg: '350', cbm: '2.3', pieces: '12', dir: '進口',
    fan: ['1500'], xiao: ['1450'], eta: '+5 天', sell: '2600',
    check: async (f) => ok(await f.getByText('✓ 比較便宜').isVisible(), '還沒存，填的時候就標出比較便宜的那家'),
    shot: 'quick-add-row',
  });
  const t1 = await rowOf('五金零件').innerText();
  ok(t1.includes('大成五金') && t1.includes('350 KG / 2.3 CBM') && t1.includes('TWD 1,500') && t1.includes('TWD 1,450') && t1.includes('TWD 2,600'),
    '同一列：客戶、品名、貨重／材積、范范 1,500、小小 1,450、賣價');
  ok(await isCheaper('五金零件', XIAO) && !(await isCheaper('五金零件', FAN)), '小小比較便宜 → 小小那格綠色打勾');
  const inqId = psql("select id from inquiries where product_name = '五金零件'");
  ok(psql(`select count(*) from supplier_quotes where inquiry_id = '${inqId}' and superseded_at is null and deleted_at is null`) === '2', '兩家的價格各存一筆');
  ok(psql('select count(*) from orders') === '0' && psql('select count(*) from quotations') === '0', '只是標示，不會自動選廠商、不會自動建報價單或成交');

  await addRow({ customer: '新光貿易', product: '布料', pickup: '後天', kg: '520', cbm: '3.1', dir: '出口', fan: ['300', '人民幣 CNY', '4.5'], xiao: ['1380'], eta: '+7 天', sell: '2000' });
  const t2 = await rowOf('布料').innerText();
  ok(t2.includes('CNY 300') && t2.includes('≈ TWD 1,350') && t2.includes('TWD 1,380'), '范范報人民幣 300，另外顯示約合台幣 1,350；幣別不混在一起');
  ok(await isCheaper('布料', FAN), '換算台幣後比較：范范（約 1,350）比小小（1,380）便宜');
  await addRow({ customer: '大成五金', product: '塑膠外殼', kg: '80', cbm: '0.6', dir: '進口', sell: '900' });
  ok(await cell('塑膠外殼', FAN).innerText() === '—' && await cell('塑膠外殼', XIAO).innerText() === '—', '還沒有價格的那家顯示「—」');
  await addRow({ customer: '大成五金', product: '電子零件', pickup: '今天', kg: '120', cbm: '0.8', dir: '進口', fan: ['900'], xiao: ['800'], eta: '+3 天', sell: '1300' });
  ok((await sheet().locator('tbody tr').count()) === 4, '四筆貨都在同一張表');
  await shot('quick-sheet', { fullPage: true });

  console.log('5. 修改');
  await rowOf('五金零件').click();
  await editor().getByLabel('賣價', { exact: true }).fill('2500');
  await btn(editor(), '儲存').click();
  await waitText('TWD 2,500');
  ok(psql(`select count(*) from supplier_quotes where inquiry_id = '${inqId}'`) === '2', '只改賣價時，廠商價格不會多一個版本');
  await rowOf('五金零件').click();
  await shot('quick-edit-row');
  await editor().getByLabel('范范 價格', { exact: true }).fill('1400');
  await btn(editor(), '儲存').click();
  await waitText('TWD 1,400');
  const fanId = psql("select id from suppliers where name = '范范'");
  ok(psql(`select count(*) || '/' || count(*) filter (where superseded_at is null) from supplier_quotes where inquiry_id = '${inqId}' and supplier_id = '${fanId}'`) === '2/1',
    '改范范的價格會另存新版本，舊版本保留');
  ok(await isCheaper('五金零件', FAN) && !(await isCheaper('五金零件', XIAO)), '范范降到 1,400 → 改成范范比較便宜');

  const elecId = psql("select id from inquiries where product_name = '電子零件'");
  await rowOf('電子零件').click();
  await editor().getByLabel('范范 價格', { exact: true }).fill('');
  await btn(editor(), '儲存').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('table tbody tr')].some((r) => r.innerText.includes('電子零件') && r.innerText.includes('TWD 900')));
  ok(await cell('電子零件', FAN).innerText() === '—' && !(await isCheaper('電子零件', XIAO)), '清空范范的價格：那格變「—」，只剩一家就不標便宜');
  ok(psql(`select count(*) from supplier_quotes where inquiry_id = '${elecId}' and deleted_at is not null`) === '1', '清空的價格移到資源回收筒（可以復原），不是直接刪掉');

  console.log('6. 詳細頁');
  await page.goto(`${BASE}/inquiries/${inqId}`);
  await see('從快速報價表直接填整批');
  const detail = await page.locator('body').innerText();
  ok(detail.includes('350') && detail.includes('2.3') && detail.includes('TWD 2,500'), '詳細頁顯示整批貨重材積、提貨時間、ETA、賣價');
  ok(detail.includes('1,400') && detail.includes('1,450'), '詳細頁的價格紀錄看得到范范、小小的價格');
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
  const xhead = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => ws.getCell(2, c).value);
  ok(String(ws.getCell(1, 1).value).startsWith('范范／小小') && ws.getCell(1, 1).isMerged, '第一列是合併置中的「范范／小小 價格」');
  ok(JSON.stringify(xhead) === JSON.stringify(['客戶', '品名', '詢價時間', '提貨時間', '貨重 / 材積', '進／出口', '范范', '小小', 'ETA', '賣價']), `第二列欄位：${xhead.join('、')}`);
  ok(ws.rowCount === 6 && ws.getColumn(2).width === 36, `資料 4 列、品名欄寬跟原本一樣（共 ${ws.rowCount} 列）`);
  const xr = [3, 4, 5, 6].find((r) => ws.getCell(r, 2).value === '五金零件');
  ok(ws.getCell(xr, 7).font?.bold && String(ws.getCell(xr, 7).fill?.fgColor?.argb).endsWith('DCFCE7') && !ws.getCell(xr, 8).font?.bold, 'Excel 裡比較便宜的那格也是綠底粗體');

  console.log('8. 沒有成本權限的帳號');
  psql(`update users set role = 'staff', can_view_cost = false where username = 'demo'`);
  try {
    const html = await (await page.request.get(`${BASE}/quick`)).text();
    ok(!/1,400|1400\.00|1,450|1450\.00/.test(html), '傳到瀏覽器的資料沒有廠商價格');
    await page.goto(`${BASE}/quick`);
    await rowOf('五金零件').waitFor();
    ok(await cell('五金零件', FAN).innerText() === '✓ 已報價' && await cell('塑膠外殼', FAN).innerText() === '—', '只看得到「✓ 已報價」，看不到金額');
    await rowOf('塑膠外殼').click();
    ok(await editor().getByLabel('范范 價格').count() === 0, '編輯時也沒有廠商價格欄');
    await btn(editor(), '取消').click();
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

  console.log('11. 手機');
  const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-TW', timezoneId: 'Asia/Taipei', storageState: await ctx.storageState() });
  const mp = await phone.newPage();
  await mp.goto(`${BASE}/quick`);
  await mp.locator('table').waitFor({ state: 'detached' }); // 手機先畫桌機表格、再換成卡片
  const card = mp.getByRole('button', { name: /五金零件/ }).first();
  await card.waitFor();
  const ct = await card.innerText();
  ok(ct.includes('范范') && ct.includes('小小') && ct.includes('TWD 1,400') && ct.includes('TWD 1,450'), '手機卡片：范范、小小的價格並排');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-quick.png`) });
  await mp.getByRole('link', { name: '＋新增' }).click();
  await mp.getByLabel('小小 價格').waitFor();
  await mp.waitForTimeout(300);
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-new-row.png`) });
  ok(true, '手機上方「＋新增」直接打開空白列');
  await mp.goto(`${BASE}/quick`);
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
