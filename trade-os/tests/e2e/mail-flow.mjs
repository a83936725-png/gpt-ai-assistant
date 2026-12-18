/* Email 提醒設定測試（Playwright＋本機假的寄信伺服器）
 * 驗證：Gmail 密碼格式檢查、帳密錯誤會擋下、正確才保存、密碼加密不外流、寄測試信、修改時可沿用舊密碼、移除。
 *
 * 用法（請先重設「本機」資料庫、啟動伺服器，再啟動假的寄信伺服器）：
 *   DATABASE_URL=postgres://postgres@localhost:5433/tradeos node scripts/reset-local-db.mjs --yes
 *   npx next dev -p 3000
 *   python3 -m pip install aiosmtpd && python3 tests/e2e/fake_smtp.py /tmp/mail.jsonl     （需要 587 埠）
 *   BASE_URL=http://localhost:3000 MAIL_LOG=/tmp/mail.jsonl DATABASE_URL=… node tests/e2e/mail-flow.mjs
 */
import { createRequire } from 'module';
import fs from 'fs';
import { execFileSync } from 'child_process';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('playwright')); }

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const MAIL_LOG = process.env.MAIL_LOG;
const DB = process.env.DATABASE_URL;
if (!MAIL_LOG || !DB) { console.error('請設定 MAIL_LOG 與 DATABASE_URL'); process.exit(2); }
const SMTP_USER = 'robot@example.test';
const SMTP_PASS = 'rightpass123';

const ok = (c, m) => { if (!c) throw new Error(`檢查失敗：${m}`); console.log(`  ✔ ${m}`); };
const psql = (sql) => execFileSync('psql', [DB, '-Atc', sql], { encoding: 'utf8' }).trim();
const mails = () => (fs.existsSync(MAIL_LOG) ? fs.readFileSync(MAIL_LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const browser = await chromium.launch();
const page = await (await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei' })).newPage();
page.on('dialog', (d) => d.accept());
page.setDefaultTimeout(30_000);
const esc = (s) => s.replace(/"/g, '\\"');
const field = (label) => page.locator(`xpath=.//label[normalize-space(text()[1])="${esc(label)}"]/parent::*`).first();
const fill = (label, v) => field(label).locator('input').first().fill(v);
const pick = (group, option) => page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
const btn = (name) => page.getByRole('button', { name, exact: true });
const see = (t) => page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor();

try {
  console.log('1. 開通');
  await page.goto(`${BASE}/`);
  await page.waitForURL(/\/setup/);
  await fill('系統名稱', '寄信測試');
  await fill('管理者帳號', 'mailadmin');
  await fill('姓名', '寄信管理者');
  await fill('密碼', 'Admin1234x');
  await fill('再輸入一次密碼', 'Admin1234x');
  await fill('提醒通知寄到哪個 Email', 'notify@example.com');
  await btn('開通系統').click();
  await page.waitForURL((u) => u.pathname === '/');

  console.log('2. 寄信帳號');
  await page.goto(`${BASE}/settings/reminders`);
  await see('還沒設定寄信帳號');
  ok(true, '沒設定時清楚提示要做 1 → 2 → 3');
  await fill('Gmail 地址', 'someone@gmail.com');
  await fill('應用程式密碼（16 個字母）', 'mypassword');
  await btn('儲存並測試').click();
  await see('16 個英文字母');
  ok(true, 'Gmail 填一般密碼會被擋下並說明要用應用程式密碼');

  await pick('寄信方式', '其他信箱（SMTP）');
  await fill('寄件 Email（登入帳號）', SMTP_USER);
  await fill('密碼', 'wrongpass');
  await fill('SMTP 主機', '127.0.0.1');
  await pick('連接埠', '587（STARTTLS）');
  await btn('儲存並測試').click();
  await see('帳號或應用程式密碼不正確');
  ok(psql('select count(*) from mail_account') === '0', '帳密錯誤時不會保存');

  await fill('密碼', SMTP_PASS);
  await btn('儲存並測試').click();
  await see(`已設定：${SMTP_USER}`);
  ok(true, '帳密正確：登入測試成功並保存');
  const enc = psql('select secret_enc from mail_account');
  ok(enc.startsWith('v1:') && !enc.includes(SMTP_PASS), '密碼以加密方式保存（資料庫裡看不到原文）');
  ok(!(await page.content()).includes(SMTP_PASS), '畫面原始碼不含密碼');

  console.log('3. 寄測試信');
  await page.reload();
  await btn('寄測試信').click();
  await see('測試信已寄到 notify@example.com');
  const sent = mails();
  ok(sent.some((m) => m.to.includes('notify@example.com') && m.from === SMTP_USER), '假的寄信伺服器收到測試信（寄件人是設定的帳號）');

  console.log('4. 修改（不改密碼）與移除');
  await btn('修改').click();
  await fill('寄件人名稱', '小三通提醒');
  await btn('儲存並測試').click();
  await see('寄件人名稱「小三通提醒」');
  ok(psql('select from_name from mail_account') === '小三通提醒', '修改時密碼留空會沿用原本的密碼');

  const backup = await page.request.get(`${BASE}/api/backup`);
  const text = await backup.text();
  ok(backup.status() === 200 && !text.includes('secret_enc') && !text.includes(enc) && !text.includes(SMTP_PASS), '資料備份檔不含寄信密碼');

  await btn('移除').click();
  await see('已移除寄信帳號');
  ok(psql('select count(*) from mail_account') === '0', '可以移除寄信帳號');
  console.log('\n全部通過');
} catch (e) {
  console.error(`\n✘ ${e.message}`);
  await page.screenshot({ path: '/tmp/mail-flow-fail.png', fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
