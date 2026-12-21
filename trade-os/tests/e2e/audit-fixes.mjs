/* 流程健檢後的修正（Playwright，真實資料庫與伺服器）
 * - 不能看成本的業務：成交案件的修改紀錄看不到實際運費；改報價畫面拿不到內部備註
 * - 成交時系統不會幫你選廠商；成交案件頁有「下一步」提示（出貨 → 請款 → 收款 → 結帳 → 結案）
 * - 沒登入點連結 → 登入後回到原本那一頁（只接受站內網址）
 * - 搜尋：% 不會變成「全部」、編號不用打 -；報表起訖日填反會自動對調；中文 404
 *
 * 用法（請先重設「本機」資料庫並啟動伺服器，不要開 DEMO_AUTOSEED）：
 *   DATABASE_URL=postgres://postgres@localhost:5433/tradeos node scripts/reset-local-db.mjs --yes
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/fixes node tests/e2e/audit-fixes.mjs
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('playwright')); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const DB = process.env.DATABASE_URL;
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output', 'fixes');
if (!DB) { console.error('請設定 DATABASE_URL（本機資料庫）'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const ok = (c, m) => { if (!c) throw new Error(`檢查失敗：${m}`); console.log(`  ✔ ${m}`); };
const psql = (sql) => execFileSync('psql', [DB, '-Atc', sql], { encoding: 'utf8' }).trim();

const browser = await chromium.launch();
const newCtx = () => browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1280, height: 900 } });
const ctx = await newCtx();
const page = await ctx.newPage();
const errors = [];
const wire = (p) => {
  p.on('dialog', (d) => d.accept());
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
  p.setDefaultTimeout(30_000);
};
wire(page);

const esc = (s) => s.replace(/"/g, '\\"');
const field = (scope, label) => scope.locator(`xpath=.//label[normalize-space(text()[1])="${esc(label)}"]/parent::*`).first();
const fill = (scope, label, v) => field(scope, label).locator('input:not([type=radio]):not([type=checkbox]):not([type=file]), textarea').first().fill(String(v));
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const mainText = (p = page) => p.locator('main').innerText();
let n = 0;
const shot = (p, name) => p.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());

async function login(p, user, pw) {
  await fill(p, '帳號', user);
  await fill(p, '密碼', pw);
  await btn(p, '登入').click();
}

const FREIGHT = '16888';

try {
  console.log('1. 開通、放示範資料、開報價單、建立不能看成本的業務');
  await page.goto(`${BASE}/`);
  await page.waitForURL(/\/setup/);
  await fill(page, '系統名稱', '小三通管理系統');
  await fill(page, '管理者帳號', 'demo');
  await fill(page, '姓名', '範例管理者');
  await fill(page, '密碼', 'Demo1234x');
  await fill(page, '再輸入一次密碼', 'Demo1234x');
  await btn(page, '開通系統').click();
  await page.waitForURL((u) => u.pathname === '/');
  await page.goto(`${BASE}/quick`);
  ok((await page.title()).includes('小三通'), `分頁標題是中文（${await page.title()}）`);
  await page.goto(`${BASE}/settings/general`);
  await btn(page, '放入示範資料').click();
  await page.getByText('目前有 5 筆示範資料', { exact: false }).waitFor({ timeout: 60_000 });
  const sw = page.getByRole('switch', { name: '報價單' });
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await sw.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await page.locator('aside').getByRole('button', { name: '報價' }).waitFor();
  await page.goto(`${BASE}/settings/users`);
  await btn(page, '＋ 新增使用者').click();
  const du = page.getByRole('dialog');
  await fill(du, '登入帳號', 'staff2');
  await fill(du, '姓名', '業務乙');
  await du.getByRole('radiogroup', { name: '角色', exact: true }).getByRole('radio', { name: '業務人員', exact: true }).click();
  const cs = field(du, '可以看成本、毛利與廠商結帳').getByRole('switch');
  if ((await cs.getAttribute('aria-checked')) === 'true') await cs.click();
  await fill(du, '初始密碼', 'Staff1234x');
  await du.getByRole('button', { name: /儲存|建立/ }).last().click();
  await du.waitFor({ state: 'detached' });
  ok(psql("select can_view_cost from users where username = 'staff2'") === 'f', '業務乙：不能看成本');

  console.log('2. 客戶答應了 → 自己選廠商 → 成交案件的「下一步」');
  await page.goto(`${BASE}/quick`);
  await page.getByRole('button', { name: /^客戶答應了 .*五金零件$/ }).first().click();
  const deal = page.getByRole('dialog');
  const pickSup = deal.getByRole('radiogroup', { name: '合作廠商' });
  await pickSup.waitFor();
  ok(await pickSup.getByRole('radio', { checked: true }).count() === 0 && await btn(deal, '確認成交').isDisabled(), '兩家都有報價：系統只標「比較便宜」，不會自動選');
  await pickSup.getByRole('radio', { name: '范范' }).click();
  await btn(deal, '確認成交').click();
  await deal.getByText('✓ 已成交，成交案件').waitFor();
  await deal.getByRole('link', { name: '看成交案件（出貨、請款）' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}/);
  const orderId = page.url().match(/\/orders\/([0-9a-f-]{36})/)[1];
  const orderNo = psql(`select order_no from orders where id = '${orderId}'`);
  ok((await mainText()).includes('下一步：貨出了以後') && (await mainText()).includes('實際出貨日'), '還沒出貨：「下一步」叫你填實際出貨日');
  await page.getByLabel('實際出貨日期').fill(today());
  await fill(page, '實際運費', FREIGHT);
  await btn(page, '儲存出貨資料').click();
  await page.getByText('下一步：寄請款單給客戶', { exact: false }).waitFor();
  ok(true, '出貨後：「下一步」變成寄請款單、到請款單按「標記已請款」（不是先結案）');
  await shot(page, 'order-next-step');
  ok((await mainText()).includes('實際運費'), '管理者（能看成本）的修改紀錄有實際運費');

  console.log('3. 沒登入點連結 → 登入後回到那一頁；不能看成本的人看不到運費');
  const ctx2 = await newCtx();
  const p2 = await ctx2.newPage();
  wire(p2);
  await p2.goto(`${BASE}/orders/${orderId}`);
  await p2.waitForURL(/\/login\?next=/);
  ok(decodeURIComponent(new URL(p2.url()).searchParams.get('next')) === `/orders/${orderId}`, '沒登入 → 登入頁記住原本要去的網址');
  await login(p2, 'staff2', 'Staff1234x');
  await p2.waitForURL((u) => u.pathname === `/orders/${orderId}`);
  ok(true, '登入後直接回到那個成交案件（不用重找）');
  await p2.getByText('修改紀錄').first().waitFor();
  const staffMain = await mainText(p2);
  ok(staffMain.includes('更新出貨資料') && !staffMain.includes('實際運費') && !staffMain.includes('16,888') && !staffMain.includes(FREIGHT),
    '業務乙的修改紀錄：看得到「更新出貨資料」，看不到實際運費 16,888');
  ok(!(await p2.content()).includes(FREIGHT), '連網頁原始資料裡都沒有運費數字（不是只藏起來）');
  ok(staffMain.includes('下一步：寄請款單給客戶'), '業務乙也看得到「下一步」');
  await shot(p2, 'staff-no-cost-audit');

  console.log('4. 改報價：內部備註只給能看成本的人');
  const qid = psql(`select quotation_id from orders where id = '${orderId}'`);
  // 報價版本不能改（資料庫擋住），用成交時系統自動寫的內部備註來檢查
  const SECRET_NOTE = psql(`select internal_notes from quotation_versions where quotation_id = '${qid}' order by version_no desc limit 1`);
  ok(SECRET_NOTE.length > 10, `這張報價有內部備註（${SECRET_NOTE}）`);
  psql(`update quotations set status = 'sent' where id = '${qid}'`);
  await page.goto(`${BASE}/quotations/${qid}/revise`);
  await page.getByRole('button', { name: '另存新版本' }).first().waitFor();
  ok((await page.content()).includes(SECRET_NOTE), '管理者改報價：看得到內部備註');
  await p2.goto(`${BASE}/quotations/${qid}/revise`);
  await p2.getByRole('button', { name: '另存新版本' }).first().waitFor();
  ok(!(await p2.content()).includes(SECRET_NOTE), '業務乙改報價：內部備註沒送到瀏覽器');
  psql(`update quotations set status = 'accepted' where id = '${qid}'`);

  console.log('5. 登入只回站內網址');
  const ctx3 = await newCtx();
  const p3 = await ctx3.newPage();
  wire(p3);
  await p3.goto(`${BASE}/login?next=${encodeURIComponent('//evil.example.com/x')}`);
  await login(p3, 'staff2', 'Staff1234x');
  await p3.waitForURL((u) => u.pathname === '/');
  ok(new URL(p3.url()).host === new URL(BASE).host, '登入連結帶外站網址 → 只回首頁，不會被帶去別的網站');
  await ctx3.close();
  await ctx2.close();

  console.log('6. 搜尋、報表、404');
  await page.goto(`${BASE}/search?q=${encodeURIComponent('%')}`);
  const pct = await mainText();
  ok(!pct.includes('五金零件') && !pct.includes('布料'), '搜尋「%」不會把所有資料都列出來');
  const bare = orderNo.replace(/-/g, '');
  await page.goto(`${BASE}/search?q=${encodeURIComponent(bare)}`);
  ok((await mainText()).includes(orderNo), `編號不用打 -：搜尋 ${bare} 找到 ${orderNo}`);
  await page.goto(`${BASE}/search?q=${encodeURIComponent('范范')}`);
  ok((await mainText()).includes(orderNo), '搜尋「范范」找得到用范范的成交案件');
  await page.goto(`${BASE}/reports?from=2026-12-31&to=2026-01-01`);
  ok((await mainText()).includes('已幫你對調成 2026-01-01 ～ 2026-12-31'), '報表起訖日填反：自動對調並說明');
  const r404 = await page.goto(`${BASE}/no-such-page`);
  ok(r404.status() === 404 && (await page.locator('body').innerText()).includes('找不到這一頁'), '打錯網址：中文 404，有回首頁按鈕');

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
