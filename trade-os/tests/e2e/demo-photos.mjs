/* 快速報價表的貨物照片＋示範資料（Playwright，真實資料庫與伺服器）
 * 接在 quick-sheet.mjs 之後跑（用它建立的範例資料與 demo 帳號）：
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/quick node tests/e2e/quick-sheet.mjs
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/demo node tests/e2e/demo-photos.mjs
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
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output', 'demo');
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

let n = 0;
const shot = (name, opts = {}) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`), ...opts });
const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true });
const sheet = () => page.locator('table').first();
const rowOf = (text) => sheet().locator('tbody tr', { hasText: text }).first();
const editor = () => page.locator('form').filter({ has: page.getByRole('button', { name: '儲存', exact: true }) }).first();
const photosOf = (product) => psql(`select count(*) from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.product_name = '${product}' and a.deleted_at is null and a.category = 'photo'`);
const until = async (fn, msg) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await page.waitForTimeout(250); } throw new Error(`等不到：${msg}`); };

/** 用畫面截圖當「照片」（真的 PNG 檔） */
const photo = async (name, x = 0) => ({ name, mimeType: 'image/png', buffer: await page.screenshot({ clip: { x, y: 0, width: 400, height: 300 } }) });

try {
  console.log('1. 登入');
  await page.goto(`${BASE}/login`);
  const li = page.locator('form input:not([type=hidden])');
  await li.nth(0).fill('demo');
  await li.nth(1).fill('Demo1234x');
  await btn('登入').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));

  console.log('2. 已存的列：直接上傳照片');
  await page.goto(`${BASE}/quick`);
  ok(await page.getByText('第一次用？').count() === 0, '已經有資料時，不會一直跳「放入示範資料」');
  await rowOf('五金零件').click();
  const f = editor();
  await f.getByText('貨物照片').first().waitFor();
  const files = [await photo('貨物-1.png'), await photo('貨物-2.png', 400)];
  await f.locator('input[type=file][multiple][accept="image/*"]').setInputFiles(files);
  await until(async () => photosOf('五金零件') === '2', '照片存進資料庫');
  await f.getByRole('link').filter({ has: page.locator('img[src*="v=thumb"]') }).nth(1).waitFor();
  ok(true, '在編輯列裡按「＋ 上傳照片」，一次上傳 2 張');
  ok(psql("select count(*) from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.product_name = '五金零件' and a.thumb_bytes > 0") === '2', '每張照片都自動做了小縮圖');
  await shot('editor-photos');
  await btn('取消', f).click();
  const strip = rowOf('五金零件').getByRole('link', { name: /^看照片 / });
  await strip.first().waitFor();
  ok(await strip.count() === 2, '表上那一列直接看到照片縮圖');
  const thumbRes = await page.request.get(BASE + await strip.first().locator('img').getAttribute('src'));
  ok(thumbRes.status() === 200 && thumbRes.headers()['content-type'] === 'image/jpeg', '縮圖可以開啟（登入後才看得到）');
  const anon = await (await browser.newContext()).request.get(BASE + await strip.first().locator('img').getAttribute('src'));
  ok(anon.status() === 401, '沒登入的人打不開照片');

  console.log('3. 刪除照片');
  await rowOf('五金零件').click();
  await editor().getByRole('button', { name: /^刪除照片 / }).first().click();
  await until(async () => photosOf('五金零件') === '1', '照片刪除');
  ok(psql("select count(*) from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.product_name = '五金零件' and a.deleted_at is not null") === '1', '刪除的照片移到資源回收筒（可以復原）');
  await btn('取消', editor()).click();

  console.log('4. 新增一列時先選照片，儲存後自動上傳');
  await btn('新增一列').click();
  const nf = editor();
  await nf.locator('xpath=.//label[normalize-space(text()[1])="客戶"]/parent::*').locator('input').first().fill('新光貿易');
  await nf.locator('xpath=.//label[normalize-space(text()[1])="品名"]/parent::*').locator('input').first().fill('陶瓷杯');
  await nf.getByLabel('范范 價格').fill('600');
  await nf.locator('input[type=file][multiple][accept="image/*"]').setInputFiles([await photo('杯子-1.png'), await photo('杯子-2.png', 400), await photo('杯子-3.png', 800)]);
  await nf.getByRole('button', { name: /^拿掉照片 / }).nth(2).waitFor();
  await nf.getByRole('button', { name: '拿掉照片 杯子-2.png' }).click();
  ok(await nf.getByRole('button', { name: /^拿掉照片 / }).count() === 2 && await nf.getByText('按「儲存」後會自動上傳這 2 張照片').isVisible(), '選了 3 張、拿掉 1 張，還沒存不會上傳');
  await shot('new-row-photos');
  await btn('儲存', nf).click();
  await rowOf('陶瓷杯').getByRole('link', { name: /^看照片 / }).nth(1).waitFor();
  ok(photosOf('陶瓷杯') === '2', '按「儲存」後 2 張照片跟著這一列存好');

  console.log('5. 手機');
  const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-TW', timezoneId: 'Asia/Taipei', storageState: await ctx.storageState() });
  const mp = await phone.newPage();
  await mp.goto(`${BASE}/quick`);
  await mp.locator('table').waitFor({ state: 'detached' }); // 手機先畫桌機表格、再換成卡片
  await mp.getByRole('link', { name: /^看照片 / }).first().waitFor();
  ok(await mp.getByRole('link', { name: /^看照片 / }).count() === 3, '手機卡片也看得到照片縮圖');
  await mp.getByRole('button', { name: /五金零件/ }).first().click();
  await mp.getByText('貨物照片').first().waitFor();
  await mp.locator('div.rounded-md.border').filter({ hasText: '貨物照片' }).last().getByText('拍照', { exact: true }).waitFor();
  ok(true, '手機上有「拍照」可以直接用相機');
  ok(await mp.getByText('拍照', { exact: true }).filter({ visible: true }).count() === 3, '范范、小小的回覆截圖也可以直接拍（拍紙本報價單）');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-photos.png`) });
  await phone.close();

  console.log('6. 放入示範資料');
  const realBefore = psql("select count(*) from inquiries where inquiry_no like 'INQ-%'");
  await page.goto(`${BASE}/settings/general`);
  await page.getByText('目前沒有示範資料').waitFor();
  await btn('放入示範資料').click();
  await page.getByText('目前有 5 筆示範資料', { exact: false }).waitFor({ timeout: 60_000 });
  ok(true, '系統設定 → 一般設定 → 示範資料：按一下放入 5 筆');
  ok(psql("select count(*) from inquiries where inquiry_no like '示範-%'") === '5' && psql("select count(*) from inquiries where inquiry_no like 'INQ-%'") === realBefore,
    '示範資料編號「示範-01」開頭，不會用掉正式的詢價編號');
  ok(psql("select count(*) from customers where name like '（示範）%'") === '2', '客戶名稱前面有「（示範）」');
  ok(psql("select count(*) from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.inquiry_no like '示範-%' and a.thumb_bytes > 0") === '3', '含 3 張示範照片（有縮圖）');
  await page.goto(`${BASE}/quick`);
  await page.getByText('筆示範資料').first().waitFor();
  const demoText = await sheet().innerText();
  ok(['示範-01', '（示範）大成五金', '（示範）新光貿易', 'RMB 10/kg', 'US$1.6/kg', '≈ NT$10,616', '40×30×30 cm ×12'].every((t) => demoText.includes(t)),
    '表上看得到示範資料：每公斤價格、人民幣、美元換算台幣、長寬高尺寸');
  const hw = await sheet().locator('tbody tr', { hasText: '示範-' }).filter({ hasText: '五金零件' }).first().innerText();
  ok(hw.includes('NT$50/kg') && hw.includes('≈ NT$17,500') && hw.includes('NT$70/kg') && hw.includes('≈ NT$24,500'), '示範五金零件：海運只照實重 350 kg 算（50 × 350、賣價 70 × 350），材積 0.432 CBM 不算進去');
  ok(await rowOf('機械配件').locator('td').nth(6).innerText().then((t) => t.startsWith('✓')), '范范每公斤 US$1.6（約 NT$10,616，用預設匯率 33.175）比小小整筆 NT$11,000 便宜 → 打勾');
  ok(await sheet().getByRole('link', { name: /^看照片 示範照片/ }).count() === 3, '示範照片顯示在表上');
  const demoImg = await page.request.get(`${BASE}${await sheet().getByRole('link', { name: '看照片 示範照片-五金零件.jpg' }).getAttribute('href')}`);
  ok(demoImg.status() === 200 && (await demoImg.body()).length > 20_000, '點示範照片可以看原圖');
  await shot('demo-sheet', { fullPage: true });
  await rowOf('示範-01').click();
  await shot('demo-editor', { fullPage: true });
  await btn('取消', editor()).click();

  console.log('7. 清除示範資料');
  await btn('清除示範資料').click();
  await page.getByText('筆示範資料').first().waitFor({ state: 'detached', timeout: 60_000 });
  ok(psql("select count(*) from inquiries where inquiry_no like '示範-%'") === '0' && psql("select count(*) from customers where name like '（示範）%'") === '0',
    '一鍵清除：示範的詢價、客戶都清掉');
  ok(psql("select count(*) from cargo_attachments where file_name like '示範照片%'") === '0' && psql("select count(*) from supplier_quotes where notes like '示範資料%'") === '0', '示範照片、示範價格也清掉');
  ok(psql("select count(*) from inquiries where inquiry_no like 'INQ-%'") === realBefore && photosOf('陶瓷杯') === '2', '自己輸入的資料與照片都還在');
  ok(psql("select count(*) from audit_logs where entity_type = 'demo'") === '2', '操作紀錄記下「放入／清除示範資料」');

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
