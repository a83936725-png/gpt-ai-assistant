/* 端對端完整流程測試（Playwright，真實資料庫、真實伺服器）
 * 詢價 → 比價 → 報價（含改版） → 成交 → 出貨 → 請款 → 收款（部分＋全額） → 廠商結帳（對帳、鎖定、付款） → 結案
 * 另外驗證：未成交不進帳務、客戶版報價不含廠商與成本、無成本權限帳號看不到成本、Excel 匯出、各頁面可正常開啟。
 *
 * 用法（請先重設「本機」資料庫並啟動伺服器）：
 *   DATABASE_URL=postgres://postgres@localhost:5433/tradeos node scripts/reset-local-db.mjs --yes
 *   npx next dev -p 3000   （另一個終端機）
 *   BASE_URL=http://localhost:3000 node tests/e2e/full-flow.mjs
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('playwright')); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output');
fs.mkdirSync(OUT, { recursive: true });

const ADMIN = { username: 'e2eadmin', password: 'Admin1234x', name: '測試管理者' };
const STAFF = { username: 'e2estaff', password: 'Staff1234x', name: '測試業務' };
const CUSTOMER = 'E2E 測試客戶';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let step = 0;
const results = [];
const serverErrors = [];
const log = (m) => console.log(`  ${m}`);
function ok(cond, msg) {
  if (!cond) throw new Error(`檢查失敗：${msg}`);
  results.push(msg);
  log(`✔ ${msg}`);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1400, height: 950 }, acceptDownloads: true });
let page = await ctx.newPage();
const prompts = [];
function wire(p) {
  p.on('dialog', async (d) => {
    if (d.type() === 'prompt') await d.accept(prompts.length ? prompts.shift() : 'E2E 測試');
    else await d.accept();
  });
  p.on('pageerror', (e) => serverErrors.push(`[pageerror] ${p.url()} ${e.message}`));
  p.on('response', (r) => { if (r.status() >= 500) serverErrors.push(`[${r.status()}] ${r.url()}`); });
}
wire(page);
page.setDefaultTimeout(20_000);

/* ---------- 小工具：依畫面上的文字找欄位與按鈕（使用者看到什麼就點什麼） ---------- */
const esc = (s) => s.replace(/"/g, '\\"');
function field(scope, label, prefix = false) {
  const cond = prefix ? `starts-with(normalize-space(text()[1]), "${esc(label)}")` : `normalize-space(text()[1])="${esc(label)}"`;
  return scope.locator(`xpath=.//label[${cond}]/parent::*`).first();
}
async function fill(scope, label, value, prefix = false) {
  await field(scope, label, prefix).locator('input:not([type=radio]):not([type=checkbox]):not([type=file]), textarea').first().fill(String(value));
}
async function pick(scope, group, option) {
  await scope.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
}
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = () => page.getByRole('dialog');
async function closeDialog() { await dialog().waitFor({ state: 'detached' }); }
async function see(text, scope = page) { await scope.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor(); }
async function go(p) {
  const r = await page.goto(BASE + p);
  return r;
}
async function shot(name) { await page.screenshot({ path: path.join(OUT, `${String(++step).padStart(2, '0')}-${name}.png`), fullPage: true }); }
const bodyText = () => page.locator('body').innerText();
const idFrom = (re) => page.url().match(re)?.[1];

async function login(u) {
  await go('/login');
  await fill(page, '帳號', u.username);
  await fill(page, '密碼', u.password);
  await btn(page, '登入').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

async function main() {
  /* 1. 第一次開通 */
  console.log('1. 開通系統');
  await go('/');
  await page.waitForURL(/\/setup/);
  await fill(page, '系統名稱', 'E2E 測試系統');
  await fill(page, '管理者帳號', ADMIN.username);
  await fill(page, '姓名', ADMIN.name);
  await fill(page, '密碼', ADMIN.password);
  await fill(page, '再輸入一次密碼', ADMIN.password);
  await fill(page, '提醒通知寄到哪個 Email', 'notify@example.com');
  await btn(page, '開通系統').click();
  await page.waitForURL((u) => u.pathname === '/');
  await see('E2E 測試系統');
  ok(true, '開通後進入首頁儀表板');
  await shot('dashboard-empty');

  /* 1b. 完整流程要用詢價、報價：先在功能開關打開（預設只記成本，這兩個藏起來） */
  console.log('1b. 功能開關：打開詢價管理、報價單');
  await go('/settings/general');
  for (const name of ['詢價管理', '報價單']) {
    const sw = page.getByRole('switch', { name });
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  }
  await page.getByRole('switch', { name: '報價單' }).locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await page.locator('aside').getByRole('button', { name: '詢價／報價' }).waitFor();
  ok(true, '打開後選單出現「詢價／報價」');

  /* 2. 建立第二個帳號（不能看成本） */
  console.log('2. 建立業務帳號（無成本權限）');
  await go('/settings/users');
  await btn(page, '＋ 新增使用者').click();
  const du = dialog();
  await fill(du, '登入帳號', STAFF.username);
  await fill(du, '姓名', STAFF.name);
  await pick(du, '角色', '業務人員');
  const costSwitch = field(du, '可以看成本、毛利與廠商結帳').getByRole('switch');
  if ((await costSwitch.getAttribute('aria-checked')) === 'true') await costSwitch.click();
  ok((await costSwitch.getAttribute('aria-checked')) === 'false', '用開關按鈕關閉成本權限');
  await fill(du, '初始密碼', STAFF.password);
  await du.getByRole('button', { name: /儲存|建立/ }).last().click();
  await closeDialog();
  await see(STAFF.username);
  ok(true, '新增業務帳號');

  /* 3. 客戶 */
  console.log('3. 建立客戶');
  await go('/customers/new');
  await fill(page, '公司名稱', CUSTOMER);
  await fill(page, '聯絡人', '王小明');
  await pick(page, '請款週期', '每筆出貨後');
  await page.getByLabel('付款期限').fill('30');
  await page.getByRole('button', { name: /儲存/ }).last().click();
  await page.waitForURL(/\/customers\/[0-9a-f-]{36}/);
  await see(CUSTOMER);
  ok(true, '客戶建立成功');

  /* 4. 詢價（兩筆不同尺寸貨物＋照片） */
  console.log('4. 建立詢價');
  await go('/inquiries/new');
  await fill(page, '客戶名稱', CUSTOMER);
  await fill(page, '客戶聯絡人', '王小明');
  await pick(page, '詢價來源', 'LINE');
  await pick(page, '進出口方向', '出口');
  await pick(page, '運輸方式', '海運');
  await fill(page, '起運地', '廈門');
  await fill(page, '目的地', '金門');
  const rows = [
    ['機械零件', '木箱', '120', '80', '100', '50', '2'],
    ['布料', '紙箱', '60', '40', '50', '20', '3'],
  ];
  for (let i = 0; i < rows.length; i += 1) {
    if (i > 0) await btn(page, '新增一筆貨物').click();
    const [name, pack, l, w, h, kg, qty] = rows[i];
    await page.getByLabel('貨物品名', { exact: true }).nth(i).fill(name);
    await page.getByLabel('包裝方式', { exact: true }).nth(i).fill(pack);
    await page.getByLabel('長 cm', { exact: true }).nth(i).fill(l);
    await page.getByLabel('寬 cm', { exact: true }).nth(i).fill(w);
    await page.getByLabel('高 cm', { exact: true }).nth(i).fill(h);
    await page.getByLabel('單件重 KG', { exact: true }).nth(i).fill(kg);
    await page.getByLabel('件數', { exact: true }).nth(i).fill(qty);
  }
  await page.locator('input[type=file][multiple]').first().setInputFiles([
    { name: 'cargo-1.png', mimeType: 'image/png', buffer: PNG },
    { name: 'cargo-2.png', mimeType: 'image/png', buffer: PNG },
  ]);
  // 120×80×100÷1,000,000 = 0.96 ×2 = 1.92；60×40×50÷1,000,000 = 0.12 ×3 = 0.36；合計 2.28 CBM、160 KG
  await see('2.28');
  ok((await bodyText()).includes('2.28'), '即時試算總材積 2.28 CBM');
  await shot('inquiry-form');
  await btn(page, '儲存詢價').click();
  await page.waitForURL(/\/inquiries\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const inquiryId = idFrom(/\/inquiries\/([0-9a-f-]{36})/);
  await see('貨物照片與附件（2）');
  const inqText = await bodyText();
  ok(/INQ|IQ|詢/.test(inqText) && inqText.includes('待詢價'), '詢價已建立並自動編號，狀態「待詢價」');
  ok((await page.locator('img[src^="/api/files/"]').count()) >= 2, '兩張貨物照片已上傳保存');
  {
    const src = await page.locator('img[src^="/api/files/"]').first().getAttribute('src');
    const thumb = await page.request.get(`${BASE}${src}`);
    const full = await page.request.get(`${BASE}${src.replace(/\?.*$/, '')}`);
    ok(thumb.status() === 200 && (thumb.headers()['content-type'] || '').startsWith('image/')
      && full.status() === 200 && (full.headers()['content-type'] || '').startsWith('image/'), '照片縮圖與原圖都能讀回來');
  }
  ok(inqText.includes('2.28') && inqText.includes('160'), '詳細頁顯示總材積 2.28、總重 160');

  /* 5. 廠商成本比價：范范、小小分開記錄 */
  console.log('5. 廠商成本比價');
  await btn(page, '＋ 范范').click();
  let d = dialog();
  await pick(d, '計價方式', '依材積(CBM)');
  await pick(d, '幣別', 'TWD 台幣');
  await fill(d, '成本單價', '1500', true);
  await btn(d, '儲存成本').click();
  await closeDialog();
  await see('3,420');
  ok(true, '范范：1500/CBM × 2.28 = TWD 3,420');

  await btn(page, '＋ 小小').click();
  d = dialog();
  await pick(d, '計價方式', '依材積(CBM)');
  await pick(d, '幣別', 'CNY 人民幣');
  await fill(d, '成本單價', '300', true);
  await fill(d, '匯率（1 = ? TWD）', '4.5');
  await btn(d, '儲存成本').click();
  await closeDialog();
  await see('684');
  ok(true, '小小：CNY 300/CBM × 2.28 = CNY 684（約 TWD 3,078）');
  await see('已取得成本');
  ok(true, '記錄成本後詢價狀態自動變為「已取得成本」');

  // 修改范范成本 → 另存新版本，舊版保留在歷史
  await page.getByRole('button', { name: '修改（另存新版）' }).first().click();
  d = dialog();
  await fill(d, '成本單價', '1400', true);
  await btn(d, '另存新版本').click();
  await closeDialog();
  await see('歷史成本版本（1）');
  await see('3,192');
  ok(true, '范范成本改版為 1400（TWD 3,192），舊版保留在歷史');
  await shot('cost-compare');

  /* 6. 建立報價（內部可見成本，客戶版不可見） */
  console.log('6. 建立客戶報價');
  await page.getByRole('link', { name: '建立客戶報價' }).click();
  await page.waitForURL(/\/quotations\/new/);
  await pick(page, '計費方式', '依材積(CBM)');
  await pick(page, '幣別', 'TWD 台幣');
  await fill(page, '銷售單價', '2500', true);
  await page.getByRole('button', { name: '報關費', exact: true }).click();
  await page.getByLabel('金額', { exact: true }).last().fill('500');
  await page.locator('label', { hasText: '范范' }).locator('input[type=radio]').check();
  await see('6,200');
  ok(true, '報價試算：2500 × 2.28 + 報關費 500 = TWD 6,200');
  await see('預估毛利');
  await shot('quotation-form');
  await btn(page, '建立報價單').click();
  await page.waitForURL(/\/quotations\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const quotationId = idFrom(/\/quotations\/([0-9a-f-]{36})/);
  await see('6,200');
  ok(true, '報價單建立（v1）');

  // 客戶版列印頁：不能出現廠商名稱、成本、毛利
  const printV1 = await ctx.newPage();
  wire(printV1);
  await printV1.goto(`${BASE}/print/quotation/${quotationId}?v=1&mode=customer`);
  const custText = await printV1.locator('body').innerText();
  ok(custText.includes('6,200') && custText.includes(CUSTOMER), '客戶版報價顯示客戶與金額');
  ok(!/范范|小小|成本|毛利/.test(custText), '客戶版報價不含廠商名稱、成本與毛利');
  await printV1.screenshot({ path: path.join(OUT, `${String(++step).padStart(2, '0')}-quotation-customer.png`), fullPage: true });
  await printV1.close();

  // 改版 v2（客戶議價），v1 保留
  await page.getByRole('link', { name: '修改報價（另存新版）' }).click();
  await page.waitForURL(/\/revise/);
  await fill(page, '銷售單價', '2400', true);
  await fill(page, '這次修改的原因', '客戶議價');
  await btn(page, '另存新版本').click();
  await page.waitForURL(/\/quotations\/[0-9a-f-]{36}(\?.*)?$/, { timeout: 30_000 });
  await see('5,972');
  ok((await bodyText()).includes('v2'), '報價改版為 v2（2400 × 2.28 + 500 = 5,972），v1 保留');
  await pick(page, '報價狀態', '已發送');
  await page.getByRole('radiogroup', { name: '報價狀態' }).getByRole('radio', { name: '已發送', checked: true }).waitFor();
  ok(true, '報價標記「已發送」（系統不會自動寄給客戶）');

  // 匯出客戶版 Excel
  const xr = await page.request.get(`${BASE}/api/export/quotation/${quotationId}?v=2`);
  ok(xr.status() === 200 && (xr.headers()['content-type'] || '').includes('spreadsheetml'), '報價單可匯出 Excel');

  /* 7. 一鍵轉成交 */
  console.log('7. 轉為成交案件');
  await btn(page, '一鍵轉為成交案件').click();
  d = dialog();
  await pick(d, '採用的報價版本', 'v2（最新）');
  await pick(d, '合作廠商', '范范');
  await btn(d, '確認成交').click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const orderId = idFrom(/\/orders\/([0-9a-f-]{36})/);
  await see('已成交');
  let t = await bodyText();
  ok(t.includes('5,972') && t.includes('范范'), '成交案件鎖定 v2 金額 5,972 與合作廠商范范');
  ok(t.includes('尚未出貨'), '成交但未出貨：尚未產生應收與應付');

  /* 8. 出貨 */
  console.log('8. 出貨');
  await btn(page, '標記「待出貨」').click();
  await see('待出貨');
  await page.getByLabel('實際出貨日期').fill(await page.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())));
  await fill(page, '物流單號', 'E2E-TRACK-001');
  await page.getByRole('button', { name: '已放行', exact: true }).click();
  await fill(page, '實際運費', '3300');
  await btn(page, '儲存出貨資料').click();
  await see('已出貨');
  await page.getByText('待請款').first().waitFor();
  t = await bodyText();
  ok(t.includes('待請款') && !t.includes('已收款'), '出貨後產生應收「待請款」，不會自動變成已請款／已收款');
  ok(t.includes('待結帳') && t.includes('3,300'), '出貨後產生廠商應付 TWD 3,300（待結帳）');
  await shot('order-shipped');

  /* 9. 請款 → 部分收款 → 全額收款 */
  console.log('9. 客戶請款與收款');
  await page.locator('a[href^="/receivables/"]').first().click();
  await page.waitForURL(/\/receivables\/[0-9a-f-]{36}/);
  await btn(page, '標記已請款').click();
  d = dialog();
  await d.getByRole('button', { name: '今天', exact: true }).first().click();
  await btn(d, '確認已請款').click();
  await closeDialog();
  await see('已請款');
  ok(true, '人工標記已請款，付款期限依客戶條件自動帶入');

  await btn(page, '記錄收款').click();
  d = dialog();
  await d.getByLabel('收款金額').fill('2000');
  await pick(d, '收款方式', '匯款');
  await btn(d, '確認收款').click();
  await closeDialog();
  await see('部分收款');
  ok((await bodyText()).includes('3,972'), '部分收款 2,000 後未收 3,972，狀態「部分收款」');

  await btn(page, '記錄收款').click();
  d = dialog();
  await btn(d, '確認收款').click();
  await closeDialog();
  await see('已收款');
  ok(true, '收齊尾款，狀態「已收款」');
  await shot('receivable-paid');

  /* 10. 廠商結帳：產生 → 對帳 → 鎖定 → 付款 */
  console.log('10. 廠商結帳');
  await go('/settlements');
  await pick(page, '廠商', '范范');
  await btn(page, '產生／更新結帳單').click();
  await page.waitForURL(/\/settlements\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const settlementId = idFrom(/\/settlements\/([0-9a-f-]{36})/);
  t = await bodyText();
  ok(t.includes('3,300') && t.includes(CUSTOMER), '結帳單列出本期出貨明細，合計 TWD 3,300');
  ok(!t.includes('684'), '小小的成本不會混入范范的結帳單');

  await page.getByLabel('廠商對帳金額').fill('3300');
  await btn(page, '儲存對帳結果').click();
  await see('金額相符');
  await see('相符');
  ok(true, '與廠商對帳金額相符');

  // 再按一次產生不會重複列入
  await go('/settlements');
  await pick(page, '廠商', '范范');
  await btn(page, '產生／更新結帳單').click();
  await page.waitForURL(/\/settlements\/[0-9a-f-]{36}/, { timeout: 30_000 });
  ok(idFrom(/\/settlements\/([0-9a-f-]{36})/) === settlementId, '重複產生結帳單時沿用同一張，不會重複結帳');

  await btn(page, '鎖定結帳').click();
  await see('解除鎖定');
  ok(true, '結帳單已鎖定');
  const sx = await page.request.get(`${BASE}/api/export/settlement/${settlementId}`);
  ok(sx.status() === 200 && (sx.headers()['content-type'] || '').includes('spreadsheetml'), '結帳單可匯出 Excel');

  await btn(page, '記錄付款').click();
  d = dialog();
  await d.getByLabel('付款金額').fill('1000');
  await btn(d, '確認付款').click();
  await closeDialog();
  await see('2,300');
  ok(true, '部分付款 1,000，未付 2,300');
  await btn(page, '記錄付款').click();
  d = dialog();
  await btn(d, '確認付款').click();
  await closeDialog();
  await see('已付款');
  ok(true, '付清廠商款項');
  await shot('settlement-paid');

  /* 11. 結案 */
  console.log('11. 結案');
  await go(`/orders/${orderId}`);
  await btn(page, '結案').click();
  await see('已結案');
  ok(true, '案件結案');

  /* 12. 未成交的詢價不進帳務 */
  console.log('12. 未成交詢價');
  await go(`/inquiries/${inquiryId}`);
  await btn(page, '複製為新詢價').click();
  await page.waitForURL(/\/inquiries\/[0-9a-f-]{36}\/edit/, { timeout: 30_000 });
  const lostId = idFrom(/\/inquiries\/([0-9a-f-]{36})/);
  ok(lostId && lostId !== inquiryId, '一鍵複製為新詢價（帶入客戶、路線與貨物）');
  ok((await page.getByLabel('貨物品名', { exact: true }).first().inputValue()) === '機械零件', '複製後貨物明細已自動帶入');
  await btn(page, '儲存詢價').click();
  await page.waitForURL(new RegExp(`/inquiries/${lostId}$`), { timeout: 30_000 });
  prompts.push('客戶價格太高');
  await pick(page, '變更狀態', '未成交');
  await see('客戶價格太高');
  ok(true, '詢價標記「未成交」並記錄原因');
  await go('/receivables?status=all');
  t = await bodyText();
  // 只數電腦版表格（手機卡片在同一頁、只是藏起來）
  const arRows = await page.locator('table a[href^="/receivables/"]').count();
  ok(arRows === 1, `應收帳款只有成交出貨的 1 筆（目前 ${arRows} 筆），未成交不進帳務`);

  /* 13. 報表、Excel、行事曆、搜尋 */
  console.log('13. 報表與匯出');
  for (const [p, label] of [
    ['/api/export/inquiries', '詢價'], ['/api/export/orders', '成交案件'], ['/api/export/shipments', '出貨'],
    ['/api/export/receivables', '應收'], ['/api/export/report?r=monthly', '月報表'],
  ]) {
    const r = await page.request.get(BASE + p);
    ok(r.status() === 200 && (r.headers()['content-type'] || '').includes('spreadsheetml'), `${label} Excel 匯出`);
  }
  await go('/reports?r=monthly');
  await see('5,972');
  ok(true, '月報表顯示本月營收');
  await go('/');
  t = await bodyText();
  ok(t.includes('5,972') || t.includes('5972'), '儀表板顯示本月營收');
  await shot('dashboard');
  await go('/calendar');
  await see('出貨');
  ok(true, '行事曆顯示出貨事件');
  await go(`/search?q=${encodeURIComponent('E2E-TRACK-001')}`);
  await see('E2E-TRACK-001');
  ok(true, '全站搜尋可用物流單號找到案件');
  await go('/settings/audit');
  await see('應收帳款');
  ok(true, '操作紀錄完整保留');

  /* 14. 所有主要頁面都能開啟 */
  console.log('14. 頁面巡檢');
  const pages = ['/', '/inquiries', '/quotations', '/orders', '/shipments', '/customers', '/suppliers', '/receivables', '/settlements',
    '/calendar?view=week', '/calendar?view=day', '/reports', '/settings', '/settings/users', '/settings/rules', '/settings/settlement',
    '/settings/reminders', '/settings/general', '/settings/audit', '/settings/trash', '/settings/backup', '/settings/account',
    `/inquiries/${inquiryId}`, `/inquiries/${inquiryId}/edit`, `/quotations/${quotationId}`, `/orders/${orderId}`, `/settlements/${settlementId}`,
    `/print/quotation/${quotationId}?v=2&mode=internal`, `/print/settlement/${settlementId}`, '/customers/new', '/suppliers/new'];
  for (const p of pages) {
    const r = await go(p);
    const txt = await bodyText();
    ok(r.status() < 400 && !/Application error|Unhandled Runtime Error|Internal Server Error/.test(txt), `頁面正常：${p}`);
  }

  /* 15. 備份下載與還原 */
  console.log('15. 備份與還原');
  const br = await page.request.get(`${BASE}/api/backup?files=1`);
  const backupBuf = await br.body();
  const backup = JSON.parse(backupBuf.toString('utf8'));
  ok(br.status() === 200 && Array.isArray(backup.tables?.orders) && backup.tables.orders.length === 1
    // 照片存在資料庫時備份檔要含照片；存在 Vercel Blob / Supabase 時備份檔只含照片紀錄
    && (backup.tables.file_blobs.length >= 2 || (backup.tables.cargo_attachments ?? []).filter((a) => a.storage !== 'db').length >= 2),
    '可下載完整資料備份（含照片）');
  // 備份後再新增一筆客戶，還原後應該消失
  await go('/customers/new');
  await fill(page, '公司名稱', '備份後新增的客戶');
  await page.getByRole('button', { name: /儲存/ }).last().click();
  await page.waitForURL(/\/customers\/[0-9a-f-]{36}/);
  await go('/settings/backup');
  await field(page, '備份檔（.json）').locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backupBuf });
  await fill(page, '請輸入「確認還原」', '確認還原');
  await btn(page, '從備份還原').click();
  await page.waitForURL(/\/login/, { timeout: 60_000 });
  ok(true, '從備份還原完成，所有人需重新登入');
  await login(ADMIN);
  await go('/customers');
  t = await bodyText();
  ok(t.includes(CUSTOMER) && !t.includes('備份後新增的客戶'), '還原後資料回到備份當時的狀態');
  await go(`/inquiries/${inquiryId}`);
  const img = page.locator('img[src^="/api/files/"]').first();
  const imgRes = await page.request.get(BASE + (await img.getAttribute('src')));
  ok(imgRes.status() === 200 && (imgRes.headers()['content-type'] || '').startsWith('image/'), '還原後照片仍可開啟');
  await go(`/orders/${orderId}`);
  ok((await bodyText()).includes('已結案'), '還原後成交案件與帳務完整');

  /* 16. 無成本權限的帳號 */
  console.log('16. 權限');
  await page.locator('button[title="登出"]').click();
  await page.waitForURL(/\/login/);
  ok(true, '登出成功');
  await login(STAFF);
  await go(`/inquiries/${inquiryId}`);
  t = await bodyText();
  ok(!t.includes('廠商成本比價') && !t.includes('3,192'), '無成本權限：詢價頁看不到廠商成本');
  await go(`/quotations/${quotationId}`);
  t = await bodyText();
  ok(!t.includes('預估毛利') && !t.includes('3,192'), '無成本權限：報價頁看不到成本與毛利');
  await go('/settlements');
  ok(page.url().includes('denied=cost'), '無成本權限：不能進入廠商結帳');
  const deny = await page.request.get(`${BASE}/api/export/settlement/${settlementId}`);
  ok(deny.status() === 403, '無成本權限：不能匯出結帳單 Excel');
  const denyBk = await page.request.get(`${BASE}/api/backup`);
  ok(denyBk.status() === 403, '非管理者：不能下載備份');
  await go(`/orders/${orderId}`);
  ok((await bodyText()).includes('已結案'), '業務帳號可看到同一筆案件（資料共用、重新登入後仍保存）');

  /* 17. 登入保護 */
  await ctx.clearCookies();
  await go('/orders');
  await page.waitForURL(/\/login/);
  ok(true, '未登入會被導向登入頁');
}

let failed = false;
try {
  await main();
} catch (err) {
  failed = true;
  console.error(`\n✘ ${err.message}`);
  await page.screenshot({ path: path.join(OUT, 'failure.png'), fullPage: true }).catch(() => {});
  console.error(`  目前頁面：${page.url()}`);
} finally {
  await browser.close();
}
if (serverErrors.length) {
  console.error('\n伺服器／瀏覽器錯誤：');
  serverErrors.forEach((e) => console.error(`  ${e}`));
}
console.log(`\n通過 ${results.length} 項檢查${failed ? '，測試中斷' : '，全部完成'}`);
process.exit(failed || serverErrors.length ? 1 : 0);
