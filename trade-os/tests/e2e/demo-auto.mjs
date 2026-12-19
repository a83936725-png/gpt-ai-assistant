/* 正式網站自動放入示範資料（Playwright，真實資料庫與伺服器）
 * 管理者第一次打開首頁／快速報價表 → 自動放入 5 筆示範資料（只放一次）；首頁顯示「示範資料」提示；清除後不會再自動放回。
 *
 * 用法（請先重設「本機」資料庫，伺服器要帶 DEMO_AUTOSEED=1 啟動；正式網站 Vercel 會自動開啟）：
 *   DATABASE_URL=postgres://postgres@localhost:5433/tradeos node scripts/reset-local-db.mjs --yes
 *   DEMO_AUTOSEED=1 npx next dev -p 3000
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/auto node tests/e2e/demo-auto.mjs
 * 注意：其他測試（quick-sheet 等）要在「沒有」DEMO_AUTOSEED 的伺服器上跑。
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
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output', 'demo-auto');
if (!DB) { console.error('請設定 DATABASE_URL（本機資料庫）'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const ok = (c, m) => { if (!c) throw new Error(`檢查失敗：${m}`); console.log(`  ✔ ${m}`); };
const psql = (sql) => execFileSync('psql', [DB, '-Atc', sql], { encoding: 'utf8' }).trim();
const demoRows = () => Number(psql("select count(*) from inquiries where inquiry_no like '示範-%' and deleted_at is null"));
const flag = () => psql("select value::text from system_settings where key = 'demo_autoseed'");

const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
page.setDefaultTimeout(30_000);
const esc = (s) => s.replace(/"/g, '\\"');
const fill = (label, v) => page.locator(`xpath=.//label[normalize-space(text()[1])="${esc(label)}"]/parent::*`).first().locator('input').first().fill(v);
const btn = (name) => page.getByRole('button', { name, exact: true });
let n = 0;
const shot = (name) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
const until = async (fn, msg) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await page.waitForTimeout(250); } throw new Error(`等不到：${msg}`); };

try {
  ok(psql('select count(*) from users') === '0' && demoRows() === 0 && !flag(), '從空的資料庫開始');

  console.log('1. 開通後第一次打開首頁 → 自動放入示範資料');
  await page.goto(`${BASE}/`);
  await page.waitForURL(/\/setup/);
  await fill('系統名稱', '小三通管理系統');
  await fill('管理者帳號', 'demo');
  await fill('姓名', '範例管理者');
  await fill('密碼', 'Demo1234x');
  await fill('再輸入一次密碼', 'Demo1234x');
  await btn('開通系統').click();
  await page.waitForURL((u) => u.pathname === '/');
  await page.getByText('已經幫你放好 5 筆示範資料').waitFor();
  ok(demoRows() === 5, '自動放入 5 筆示範資料');
  ok(/"done_at"/.test(flag()) && /"count": 5/.test(flag()), '記下「已經放過」');
  ok(psql("select count(*) from customers where name like '（示範）%'") === '2', '2 個示範客戶');
  ok(psql("select count(*) from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.inquiry_no like '示範-%' and a.category = 'photo' and a.thumb_bytes > 0") === '3', '3 張示範照片（有縮圖）');
  ok(psql("select count(*) from audit_logs where entity_type = 'demo' and summary like '自動放入示範資料：5 筆%'") === '1', '操作紀錄寫「自動放入示範資料」');
  await shot('dashboard-demo-notice');

  console.log('2. 首頁的提示 → 快速報價表');
  await page.getByRole('link', { name: '看示範：快速報價表 →' }).click();
  await page.waitForURL(/\/quick/);
  for (const p of ['五金零件', '布料', '機械配件', '塑膠外殼', '電子零件']) await page.locator('table tbody tr', { hasText: p }).first().waitFor();
  await page.getByText('這裡有 5 筆').waitFor();
  ok(await page.getByText('第一次用？先放幾筆示範資料看看').count() === 0, '已經有資料，就不再顯示「第一次用？」');
  ok(await page.locator('img[src*="v=thumb"]').count() === 3, '快速報價表看得到 3 張示範照片');
  await shot('quick-demo');

  console.log('3. 再打開幾次也不會重複放');
  await Promise.all([page.goto(`${BASE}/`), ctx.request.get(`${BASE}/quick`), ctx.request.get(`${BASE}/`)]);
  await page.goto(`${BASE}/quick`);
  ok(demoRows() === 5, '還是 5 筆（不會重複）');

  console.log('4. 清除後不會再自動放回');
  await page.goto(`${BASE}/`);
  await btn('清除示範資料').click();
  await until(() => demoRows() === 0, '示範資料清掉');
  await page.getByText('已經幫你放好').waitFor({ state: 'detached' });
  for (const u of ['/', '/quick', '/', '/quick']) await page.goto(`${BASE}${u}`);
  ok(demoRows() === 0, '再打開首頁、快速報價表都不會放回來');
  ok(/"done_at"/.test(flag()), '記號還在');
  await page.goto(`${BASE}/quick`);
  await page.getByText('第一次用？先放幾筆示範資料看看').waitFor();
  ok(true, '快速報價表變回空的，可以自己按「放入示範資料」');
  await shot('quick-after-clear');

  console.log('5. 同時打開好幾頁只會放一次');
  psql("delete from system_settings where key = 'demo_autoseed'");
  const res = await Promise.all(['/', '/quick', '/', '/quick', '/'].map((u) => ctx.request.get(`${BASE}${u}`)));
  ok(res.every((r) => r.status() === 200), '每一頁都正常打開');
  ok(demoRows() === 5, `同時打開 5 頁，只放了一次（${demoRows()} 筆）`);
  ok(Number(psql("select count(*) from customers where name like '（示範）%' and deleted_at is null")) === 2, '示範客戶沒有重複');

  console.log('6. 舊版示範資料（整筆價格）自動換成新版（每公斤、尺寸），只換一次');
  psql("update inquiries set sell_pricing = 'fixed', sell_unit_price = null where inquiry_no like '示範-%'");
  psql("delete from system_settings where key = 'demo_format'");
  const oldIds = psql("select string_agg(id::text, ',' order by id) from inquiries where inquiry_no like '示範-%'");
  const res2 = await Promise.all(['/', '/quick', '/', '/quick'].map((u) => ctx.request.get(`${BASE}${u}`)));
  ok(res2.every((r) => r.status() === 200), '每一頁都正常打開');
  const newIds = psql("select string_agg(id::text, ',' order by id) from inquiries where inquiry_no like '示範-%'");
  ok(newIds !== oldIds && demoRows() === 5 && psql("select count(*) from inquiries where inquiry_no like '示範-%' and sell_pricing = 'per_kg'") === '5',
    '舊版的 5 筆換成新版 5 筆（賣價都是每公斤）');
  ok(Number(psql("select count(*) from customers where name like '（示範）%' and deleted_at is null")) === 2
    && psql("select count(*) from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.inquiry_no like '示範-%' and a.thumb_bytes > 0") === '3', '示範客戶、照片沒有重複');
  ok(psql("select count(*) from audit_logs where entity_type = 'demo' and summary like '舊版示範資料換成新版%'") === '1' && /"version": 2/.test(psql("select value::text from system_settings where key = 'demo_format'")),
    '同時打開好幾頁也只換一次，操作紀錄寫「舊版示範資料換成新版」');
  await page.goto(`${BASE}/quick`);
  await page.locator('table tbody tr', { hasText: '五金零件' }).first().waitFor();
  ok((await page.locator('table tbody').innerText()).includes('/kg') && psql("select string_agg(id::text, ',' order by id) from inquiries where inquiry_no like '示範-%'") === newIds, '再打開不會再換；表上是每公斤價格');
  await shot('quick-demo-upgraded');

  ok(errors.length === 0, `沒有錯誤${errors.length ? `：${errors.join(' | ')}` : ''}`);
  console.log(`\n全部通過；截圖在 ${OUT}`);
} catch (e) {
  await shot('failed').catch(() => {});
  console.error(e);
  console.error('錯誤：', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
