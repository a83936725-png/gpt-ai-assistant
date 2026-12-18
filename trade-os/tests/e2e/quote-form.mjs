/* 報價單：左邊填寫、右邊即時預覽＋一鍵套用（Playwright，真實資料庫與伺服器）
 * 接在 quick-sheet.mjs 之後跑（用它建立的範例資料與 demo 帳號）：
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/quick node tests/e2e/quick-sheet.mjs
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/quote node tests/e2e/quote-form.mjs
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
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output', 'quote');
if (!DB) { console.error('請設定 DATABASE_URL（本機資料庫）'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const ok = (c, m) => { if (!c) throw new Error(`檢查失敗：${m}`); console.log(`  ✔ ${m}`); };
const psql = (sql) => execFileSync('psql', [DB, '-Atc', sql], { encoding: 'utf8' }).trim();

const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()}：${e.message.slice(0, 300)}`));
page.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
page.setDefaultTimeout(30_000);

const esc = (s) => s.replace(/"/g, '\\"');
const field = (scope, label) => scope.locator(`xpath=.//label[starts-with(normalize-space(text()[1]), "${esc(label)}")]/parent::*`).first();
const input = (label) => field(page, label).locator('input:not([type=radio]), textarea').first();
const pick = (group, option) => page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true });
let n = 0;
const shot = (name, opts = {}) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`), ...opts });
const preview = () => page.getByTestId('quote-preview').filter({ visible: true }).first();
const previewHas = (t) => page.waitForFunction((t) => [...document.querySelectorAll('[data-testid=quote-preview]')].some((e) => e.offsetParent && e.innerText.includes(t)), t);
const total = () => page.locator('form .sticky.bottom-0 .text-lg').first().innerText();

try {
  console.log('1. 登入，從快速報價表做報價單');
  await page.goto(`${BASE}/login`);
  const li = page.locator('form input:not([type=hidden])');
  await li.nth(0).fill('demo');
  await li.nth(1).fill('Demo1234x');
  await btn('登入').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(`${BASE}/quick`);
  const row = page.locator('table tbody tr', { hasText: '五金零件' }).first();
  await row.getByRole('link', { name: '做報價單' }).click();
  await page.waitForURL(/\/quotations\/new\?inquiry=/);
  await page.getByText('已帶入快速報價表上的賣價').waitFor();
  ok((await page.getByRole('radio', { name: '固定價格', exact: true }).getAttribute('aria-checked')) === 'true' && (await input('固定價格').inputValue()) === '2500',
    '快速報價表的賣價 2,500 直接帶入（固定價格）');

  console.log('2. 右邊即時預覽');
  const p0 = await preview().innerText();
  ok(p0.includes('大成五金') && p0.includes('五金零件') && p0.includes('2,500') && p0.includes('客戶確認簽章'), '預覽顯示客戶、品名、金額、簽章欄');
  ok(!/范范|成本|毛利/.test(p0), '客戶版預覽看不到廠商、成本、毛利');

  console.log('3. 按鈕填寫');
  await btn('+20%').click();
  ok((await input('固定價格').inputValue()) === '1680', '「成本 +20%」：成本 1,400 × 1.2 = 1,680');
  await input('固定價格').fill('2480');
  await btn('報關費').click();
  await page.getByLabel('金額', { exact: true }).last().fill('500');
  await previewHas('2,980');
  ok((await total()).includes('2,980'), '加報關費 500，總金額 2,980，預覽同步更新');
  await btn('抹零（整百）').click();
  await previewHas('2,900');
  ok((await input('優惠折扣').inputValue()) === '80' && (await total()).includes('2,900'), '「抹零」折 80 元，總金額 2,900');
  await btn('打 95 折').click();
  ok((await input('優惠折扣').inputValue()) === '149', '「打 95 折」：2,980 × 5% = 149');
  await btn('抹零（整百）').click();
  await pick('付款方式', '月結 30 天');
  await pick('稅別', '未稅');
  const terms = await input('報價條款').inputValue();
  ok(terms.startsWith('付款方式：月結 30 天\n稅別：未稅'), '付款方式、稅別寫進條款的第一行，原本的條款保留');
  await previewHas('付款方式：月結 30 天');
  await pick('付款方式', '貨到付款');
  ok((await input('報價條款').inputValue()).startsWith('付款方式：貨到付款\n稅別：未稅'), '換付款方式只換那一行');
  await pick('付款方式', '月結 30 天');

  console.log('4. 內部版預覽');
  await pick('預覽版本', '內部版（含成本）');
  await previewHas('預估毛利');
  ok((await preview().innerText()).includes('范范'), '內部版預覽看得到廠商、成本、毛利');
  await pick('預覽版本', '客戶版');
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-testid=quote-preview]')].some((e) => e.offsetParent && e.innerText.includes('范范')));
  ok(!/范范|成本|毛利/.test(await preview().innerText()), '切回客戶版，廠商與成本又隱藏');

  console.log('5. 存成常用組合');
  await btn('把目前內容存成常用組合').click();
  await page.getByLabel('組合名稱').fill('五金零件・固定價');
  await btn('存成組合').click();
  await btn('五金零件・固定價').waitFor();
  const presetJson = psql("select data::text from quote_presets where name = '五金零件・固定價'");
  ok(presetJson.includes('2480') && presetJson.includes('報關費') && !/1400|范范|supplier/.test(presetJson), '常用組合存了單價、費用、條款；沒有存廠商與成本');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('quote-form-preview');
  await shot('quote-form-full', { fullPage: true });

  console.log('6. 建立報價單');
  await btn('建立報價單').click();
  await page.waitForURL(/\/quotations\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const qid = page.url().split('/').pop();
  await page.getByText('2,900').first().waitFor();
  ok(true, '報價單建立，總金額 2,900');
  const pr = await ctx.newPage();
  await pr.goto(`${BASE}/print/quotation/${qid}?mode=customer`);
  const printed = await pr.locator('body').innerText();
  ok(printed.includes('客戶確認簽章') && printed.includes('付款方式：月結 30 天') && !/范范|成本|毛利/.test(printed), '列印／PDF 的客戶版：有簽章欄、付款方式，沒有廠商與成本');
  await pr.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-quote-print.png`), fullPage: true });
  await pr.close();

  console.log('7. 下一張：沿用上次報價、常用組合、記住費用');
  await page.goto(`${BASE}/quick`);
  await page.locator('table tbody tr', { hasText: '塑膠外殼' }).first().getByRole('link', { name: '做報價單' }).click();
  await page.waitForURL(/\/quotations\/new\?inquiry=/);
  ok((await input('固定價格').inputValue()) === '900', '這列的賣價 900 帶入');
  const last = page.getByRole('button', { name: /五金零件・TWD 2,900/ });
  await last.click();
  ok((await input('固定價格').inputValue()) === '2480' && (await page.getByLabel('金額', { exact: true }).last().inputValue()) === '500'
    && (await input('報價條款').inputValue()).startsWith('付款方式：月結 30 天'), '「沿用上次報價」：單價、報關費、付款條件一次帶入');
  await input('固定價格').fill('900');
  await btn('報關費').click();
  ok(await page.getByLabel('金額', { exact: true }).count() === 0, '再點一次「報關費」就取消');
  await btn('報關費').click();
  ok((await page.getByLabel('金額', { exact: true }).last().inputValue()) === '500', '報關費自動帶入上次的金額 500');
  await btn('五金零件・固定價').click();
  ok((await input('固定價格').inputValue()) === '2480', '點常用組合一鍵套用');
  await input('固定價格').fill('900');
  await shot('quote-form-second');

  console.log('8. 手機預覽');
  const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-TW', timezoneId: 'Asia/Taipei', storageState: await ctx.storageState() });
  const mp = await phone.newPage();
  await mp.goto(page.url());
  await mp.getByRole('button', { name: '預覽報價單' }).waitFor();
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-quote-form.png`) });
  await mp.getByRole('button', { name: '預覽報價單' }).click();
  await mp.getByRole('dialog').getByText('大成五金').first().waitFor();
  ok(true, '手機上按「預覽報價單」就能看到報價單');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-quote-preview.png`) });
  await phone.close();

  console.log('9. 改版預覽、刪除組合');
  await page.goto(`${BASE}/quotations/${qid}/revise`);
  const qno = psql(`select quotation_no from quotations where id = '${qid}'`);
  await previewHas(`${qno} (v2)`);
  ok(true, `修改報價時，預覽顯示新版本號 ${qno} (v2)`);
  await page.getByRole('button', { name: '刪除常用組合 五金零件・固定價' }).click();
  await btn('五金零件・固定價').waitFor({ state: 'detached' });
  ok(psql('select count(*) from quote_presets') === '0', '常用組合可以刪除（已建立的報價單不受影響）');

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
