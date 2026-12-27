/* 流程健檢後的修正（Playwright，真實資料庫與伺服器）
 * - 不能看成本的業務：成交案件的修改紀錄看不到實際運費；改報價畫面拿不到內部備註
 * - 成交時系統不會幫你選廠商；成交案件頁有「下一步」提示（出貨 → 請款 → 收款 → 結帳 → 結案）
 * - 沒登入點連結 → 登入後回到原本那一頁（只接受站內網址）
 * - 搜尋：% 不會變成「全部」、編號不用打 -；報表起訖日填反會自動對調；中文 404
 * - 客戶請款單；只填貨重就能算運費，貨物明細表（出貨電子檔）直接上傳
 * - 日常：抓台銀匯率（確認才存）、重複提醒、每列有字的按鈕＋「更多」、手機清單卡片、行事曆清單
 * - 傳明細表（PDF／Excel）自動讀出總重（順便材積、件數）：空白就填、已填就給「改成」按鈕、讀不到說清楚
 * - 散貨／整櫃報價單缺材積提醒（散貨沒材積海運費會變 0；整櫃給櫃型容量參考）
 * - 首頁本月營收、成本分幣別（不同幣別不相加；有外幣才附「約合台幣」參考）
 *
 * 用法（請先重設「本機」資料庫並啟動伺服器，不要開 DEMO_AUTOSEED）：
 *   台銀匯率用本機假資料：伺服器啟動時加 BOT_RATES_URL=http://127.0.0.1:4599/day（這支測試會在 4599 開假網站）
 *   DATABASE_URL=postgres://postgres@localhost:5433/tradeos node scripts/reset-local-db.mjs --yes
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/fixes node tests/e2e/audit-fixes.mjs
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import http from 'http';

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
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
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
  await page.getByText('下一步：開請款單', { exact: false }).waitFor();
  ok(true, '出貨後：「下一步」變成開請款單寄給客戶（不是先結案）');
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
  ok(staffMain.includes('下一步：開請款單'), '業務乙也看得到「下一步」');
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

  console.log('7. 客戶請款單（列印／PDF、傳 LINE、合併、一起標記已請款）');
  await page.goto(`${BASE}/settings/general`);
  const bankBox = field(page, '匯款資訊').locator('textarea');
  await bankBox.fill('銀行：示範銀行（測試）\n帳號：000-111-222');
  await bankBox.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await page.getByText('已儲存', { exact: false }).first().waitFor();
  // 同一位客戶再成交、出貨一筆（電子零件，只有小小報價）
  await page.goto(`${BASE}/quick`);
  await page.getByRole('button', { name: /^客戶答應了 .*電子零件$/ }).first().click();
  const deal2 = page.getByRole('dialog');
  await deal2.getByRole('radiogroup', { name: '合作廠商' }).getByRole('radio', { name: '小小' }).click();
  await btn(deal2, '確認成交').click();
  await deal2.getByText('✓ 已成交，成交案件').waitFor();
  await deal2.getByRole('link', { name: '看成交案件（出貨、請款）' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}/);
  await page.getByLabel('實際出貨日期').fill(today());
  await btn(page, '儲存出貨資料').click();
  await page.getByText('下一步：開請款單', { exact: false }).waitFor();
  // 單筆：從成交案件的「下一步」直接開請款單
  await page.getByRole('link', { name: '開請款單' }).click();
  await page.waitForURL(/\/print\/billing\?ids=/);
  const docEl = page.getByTestId('billing-doc');
  await docEl.waitFor();
  let docText = await docEl.innerText();
  ok(docText.includes('請款單') && docText.includes('（示範）大成五金') && docText.includes('電子零件') && docText.includes('示範銀行（測試）'),
    '單筆請款單：客戶、品名、匯款資訊');
  ok(docText.includes('計費 120 KG × 120') && docText.includes('TWD 14,400'), '計費說明：計費 120 KG × 120 = TWD 14,400');
  ok(!/范范|小小|成本|毛利/.test(await page.locator('body').innerText()), '客戶看的請款單：沒有廠商、成本、毛利');
  await page.getByRole('link', { name: /合併成一張（共 2 筆）/ }).click();
  await page.waitForURL(/customer=/);
  docText = await docEl.innerText();
  ok(docText.includes('五金零件') && docText.includes('電子零件') && docText.includes('等 2 筆'), '同一位客戶還沒收清的：一鍵合併成一張（2 筆）');
  const tot = await page.getByTestId('billing-totals').innerText();
  const arSum = psql("select to_char(sum(amount), 'FM999,999,990') from receivables where deleted_at is null");
  ok(tot.includes('本次請款') && tot.includes(`TWD ${arSum}`), `合計本次請款 TWD ${arSum}`);
  await shot(page, 'billing-statement');
  await btn(page, '複製請款文字（LINE）').click();
  await page.getByText('已複製').waitFor();
  const lineText = await page.evaluate(() => navigator.clipboard.readText());
  ok(lineText.includes('（示範）大成五金 您好') && lineText.includes('共 2 筆') && lineText.includes(`TWD ${arSum}`) && lineText.includes('匯款資訊') && !/范范|小小|成本|毛利/.test(lineText),
    '複製請款文字（LINE）：明細、金額、匯款資訊，沒有廠商和成本');
  await page.getByRole('link', { name: /^不要放 / }).first().click();
  await page.waitForURL(/ids=/);
  const oneLeft = await page.getByTestId('billing-doc').innerText();
  ok(new URL(page.url()).searchParams.get('ids').split(',').length === 1 && !oneLeft.includes('等 2 筆') && oneLeft.includes('電子零件') !== oneLeft.includes('五金零件'),
    '按 ✕ 可以把某一筆拿掉（剩 1 筆）');
  await page.goBack();
  await page.waitForURL(/customer=/);
  ok(psql('select count(*) from receivables where billed_date is not null') === '0', '開請款單、複製文字都不會自動標記已請款');
  await btn(page, '寄出了：2 筆標記已請款').click();
  await page.getByText('已標記 2 筆已請款').waitFor();
  ok(psql(`select count(*) from receivables where billed_date = '${today()}' and due_date is not null`) === '2', '自己按「寄出了」才標記：2 筆請款日今天、付款期限依客戶設定');
  await page.goto(`${BASE}/receivables`);
  await page.locator('table').getByRole('link', { name: '（示範）大成五金' }).first().click();
  await page.waitForURL(/\/receivables\?customer=/);
  ok(await page.getByRole('link', { name: '這位客戶的請款單' }).isVisible(), '客戶請款列表：點客戶名稱 → 「這位客戶的請款單」');
  await page.goto(`${BASE}/receivables`);
  ok(await page.getByRole('link', { name: '未收清', exact: true }).getAttribute('aria-current') === 'true' && await page.locator('a[href="?status=all"]', { hasText: '全部' }).isVisible(),
    '客戶請款列表預設只看「未收清」，要看全部按「全部」');
  // 新客戶預設付款天數
  await page.goto(`${BASE}/settings/general`);
  const termsBox = page.getByLabel('新客戶預設付款天數', { exact: true });
  await termsBox.fill('30');
  await termsBox.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await termsBox.locator('xpath=ancestor::form[1]').getByText('已儲存').waitFor();
  await page.goto(`${BASE}/customers/new`);
  ok(await page.getByLabel('付款期限', { exact: true }).inputValue() === '30', '系統設定「新客戶預設付款天數」30 天 → 新增客戶一開始就是 30 天');
  const phone = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.addCookies(await ctx.cookies());
  const pp = await phone.newPage();
  wire(pp);
  await pp.goto(`${BASE}/print/billing?customer=${psql("select id from customers where name like '%大成五金%' limit 1")}`);
  await pp.getByTestId('billing-doc').waitFor();
  ok(await pp.getByRole('button', { name: '複製請款文字（LINE）' }).isVisible()
    && await pp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '手機開請款單：按鈕看得到，整頁不用左右滑');
  await pp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-billing-phone.png`) });
  await phone.close();

  console.log('8. 只填貨重就能算運費；貨物明細表（出貨電子檔）直接上傳，不用打細項');
  await page.goto(`${BASE}/quick`);
  await btn(page, '新增一列').first().click();
  const qf = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await qf.waitFor();
  const MORE = '＋ 加尺寸 / 材積 / 件數（選填）';
  ok(await qf.getByLabel('貨重 KG').isVisible() && await qf.getByLabel('長', { exact: true }).count() === 0
    && await qf.getByLabel('材積 CBM').count() === 0 && await btn(qf, MORE).isVisible(),
    '新增一列：只看到「貨重 KG」，尺寸／材積／件數收在「選填」裡');
  await fill(qf, '客戶', '測試只填重量貿易');
  await fill(qf, '品名', '雜貨');
  await qf.getByRole('radiogroup', { name: '進口／出口' }).getByRole('radio', { name: '進口' }).click();
  await qf.getByRole('radiogroup', { name: '運輸方式' }).getByRole('radio', { name: '海運' }).click();
  await qf.getByLabel('貨重 KG').fill('266.8');
  await qf.getByLabel('范范 價格').fill('55');
  await qf.getByLabel('賣價', { exact: true }).fill('70');
  let qt = await qf.innerText();
  ok(qt.includes('計費重量 266.8 kg') && qt.includes('＝貨重') && !qt.includes('進位'), '只填貨重 266.8 kg → 海運照實重計費：計費重量就是 266.8 kg（不進位）');
  ok(qt.includes('× 計費 266.8 kg ≈ NT$14,674') && qt.includes('× 計費 266.8 kg ≈ NT$18,676'), '運費＝每公斤 × 貨重：范范 55 × 266.8 = NT$14,674、賣價 70 × 266.8 = NT$18,676');
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  await qf.getByLabel('選明細表檔案').setInputFiles({ name: 'cargo-list.pdf', mimeType: 'application/pdf', buffer: PDF });
  ok(await qf.getByText('cargo-list.pdf', { exact: true }).isVisible() && await qf.getByText('按「儲存」後會自動上傳這 1 個檔案').isVisible(), '選了明細表 PDF：先列出來，按儲存才上傳');
  await shot(page, 'weight-only-new-row');
  await btn(qf, '儲存').click();
  await qf.waitFor({ state: 'detached' });
  const saved = psql("select bulk_weight_kg || '|' || coalesce(bulk_cbm::text, '-') || '|' || coalesce(bulk_pieces::text, '-') || '|' || coalesce(jsonb_array_length(bulk_dims)::text, '0') from inquiries where product_name = '雜貨'");
  ok(saved === '266.800|-|-|0', `存的是貨重 266.8 kg，沒有尺寸、材積、件數（${saved}）`);
  ok(psql("select a.category || '|' || a.mime_type from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.product_name = '雜貨' and a.deleted_at is null") === 'document|application/pdf',
    '明細表存成這筆的「文件」（PDF），不是貨物照片');
  const docLink = page.getByRole('link', { name: '看明細表 cargo-list.pdf' }).first();
  await docLink.waitFor();
  ok(await docLink.isVisible(), '表上這一列有「明細表」連結');
  const res = await page.request.get(new URL(await docLink.getAttribute('href'), BASE).toString());
  ok(res.status() === 200 && (res.headers()['content-type'] || '').includes('application/pdf'), '點「明細表」打得開 PDF');
  // 給客戶的 LINE 文字：照實重，不會寫「依材積計」
  await btn(page, '複製給客戶 測試只填重量貿易 雜貨').click();
  const wlt = await page.getByRole('textbox', { name: '給客戶的報價文字' }).inputValue();
  ok(wlt.includes('貨重 266.8 kg') && wlt.includes('計費重量 266.8 kg，合計約 NT$18,676') && !wlt.includes('依材積計') && !wlt.includes('尺寸'),
    '給客戶的文字：貨重 266.8 kg、計費重量 266.8 kg 合計約 NT$18,676（照實重，不會寫「依材積計」）');
  ok(psql("select string_agg(transport_mode || ':' || weight_round_mode, ',' order by transport_mode) from charge_rules where deleted_at is null and transport_mode in ('海運', '海快')") === '海快:none,海運:none',
    '海運、海快的計費規則都是「不進位」（照實重）');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  // 成交後：成交案件頁的「出貨文件與附件」看得到報價時傳的明細表；實際尺寸是選填
  await page.getByRole('button', { name: /^客戶答應了 測試只填重量貿易 雜貨$/ }).click();
  const deal3 = page.getByRole('dialog');
  await deal3.getByRole('radiogroup', { name: '合作廠商' }).getByRole('radio', { name: '范范' }).click();
  await btn(deal3, '確認成交').click();
  await deal3.getByRole('link', { name: '看成交案件（出貨、請款）' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}/);
  ok(await page.getByText('報價時傳的貨物明細表').isVisible() && await page.getByText('實際尺寸及重量（選填）').isVisible(),
    '成交案件頁：看得到報價時傳的貨物明細表；實際尺寸重量是選填');
  await shot(page, 'weight-only-order');

  console.log('9. 日常：抓台銀匯率（確認才存）、重複提醒、每列有字的按鈕、手機清單卡片');
  // 9a. 台銀匯率：用本機假網站（格式跟台銀 CSV 一樣，數字是測試用的）
  const H = '幣別,匯率,現金,即期,遠期10天,遠期30天,遠期60天,遠期90天,遠期120天,遠期150天,遠期180天,匯率,現金,即期,遠期10天,遠期30天,遠期60天,遠期90天,遠期120天,遠期150天,遠期180天';
  const CSV = `\uFEFF${H}\r\nUSD,本行買入,31.80000,32.15000,0,0,0,0,0,0,0,本行賣出,32.47000,32.25000,0,0,0,0,0,0,0\r\nCNY,本行買入,4.34000,4.40500,0,0,0,0,0,0,0,本行賣出,4.50600,4.45500,0,0,0,0,0,0,0\r\n`;
  let mockDown = false; let mockBlock = false; let mockHits = 0;
  const mock = http.createServer((req, res) => {
    mockHits++;
    if (mockDown) { res.writeHead(503); res.end('busy'); return; }
    // 台銀有時候回「請用瀏覽器驗證」的網頁（擋自動程式）
    if (mockBlock) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!DOCTYPE html><html><head><title>Challenge Validation</title></head><body></body></html>'); return; }
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' }); res.end(CSV);
  });
  await new Promise((r) => mock.listen(4599, '127.0.0.1', r));
  try {
    const rateNow = () => psql("select coalesce(value->>'CNY', '-') || '|' || coalesce(value->>'USD', '-') from system_settings where key = 'default_rates'");
    const before = rateNow();
    await page.goto(`${BASE}/settings/general`);
    const rf = page.locator('form').filter({ hasText: '1 人民幣 (CNY) = ? 台幣' });
    mockDown = true;
    await btn(rf, '抓台銀今天的匯率').click();
    await rf.getByText('台灣銀行網站沒有回應（503）', { exact: false }).waitFor();
    ok(mockHits === 1, '台銀網站沒回應：顯示「台灣銀行網站沒有回應」，可以手動輸入（伺服器要用 BOT_RATES_URL 指到假網站）');
    mockDown = false; mockBlock = true;
    await btn(rf, '抓台銀今天的匯率').click();
    await rf.getByText('不讓系統自動抓', { exact: false }).waitFor();
    const botLink = rf.getByRole('link', { name: '打開台銀匯率頁面 ↗' });
    ok(await botLink.isVisible() && (await botLink.getAttribute('href')).startsWith('https://rate.bot.com.tw/xrt') && (await botLink.getAttribute('target')) === '_blank',
      '台銀回「瀏覽器驗證」網頁：說清楚抓不到，旁邊「打開台銀匯率頁面」直接開台銀網頁看');
    mockBlock = false;
    await btn(rf, '抓台銀今天的匯率').click();
    await rf.getByLabel('台銀匯率').waitFor();
    ok(await rf.getByRole('button', { name: 'CNY 中價 4.43' }).isVisible() && await rf.getByRole('button', { name: 'CNY 買入 4.405' }).isVisible()
      && await rf.getByRole('button', { name: 'USD 賣出 32.25' }).isVisible(), '抓到台銀匯率：人民幣、美元各有「買入／中價／賣出」可以點');
    await rf.getByRole('button', { name: 'CNY 中價 4.43' }).click();
    await rf.getByRole('button', { name: 'USD 賣出 32.25' }).click();
    ok(await field(rf, '1 人民幣 (CNY) = ? 台幣').locator('input').inputValue() === '4.43' && await field(rf, '1 美元 (USD) = ? 台幣').locator('input').inputValue() === '32.25',
      '點「中價 4.43」「賣出 32.25」→ 填進上面的格子');
    ok(await rf.getByText('還沒儲存', { exact: false }).isVisible() && rateNow() === before, `還沒按儲存：預設匯率沒有變（${before}），不會自動存`);
    await shot(page, 'bot-rates');
    await btn(rf, '儲存').click();
    await rf.getByText('已儲存').waitFor();
    ok(rateNow() === '4.43|32.25' && psql("select count(*) from audit_logs where summary = '修改預設匯率：CNY 4.43、USD 32.25'") === '1', '按「儲存」才換成新的預設匯率，有操作紀錄');
  } finally {
    mock.close();
  }

  // 9b. 重複提醒：同客戶、同品名、同一天
  await page.goto(`${BASE}/quick`);
  await btn(page, '新增一列').first().click();
  const df = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await df.waitFor();
  await fill(df, '客戶', '測試只填重量貿易');
  await fill(df, '品名', '雜貨');
  const dupNote = df.getByRole('note', { name: '可能重複' });
  await dupNote.waitFor();
  const firstNo = psql("select inquiry_no from inquiries where product_name = '雜貨'");
  const dn = await dupNote.innerText();
  ok(dn.includes('是不是重複了？') && dn.includes(firstNo) && dn.includes('範例管理者建立') && dn.includes('266.8 kg') && dn.includes('已成交') && dn.includes('照樣儲存'),
    `同客戶、同品名、同一天已經有一筆 → 黃色提醒「是不是重複了？」，列出 ${firstNo}（誰建立、貨重、已成交）`);
  ok((await df.innerText()).includes('同一天已經有一樣的客戶＋品名'), '儲存鈕旁邊也提醒一次');
  await shot(page, 'duplicate-note');
  await btn(df, '昨天').click();
  await dupNote.waitFor({ state: 'detached' });
  ok(true, '詢價日改成昨天 → 不同天，提醒消失');
  await field(df, '詢價時間').getByRole('button', { name: '今天', exact: true }).click();
  await dupNote.waitFor();
  await btn(df, '儲存').click();
  await df.waitFor({ state: 'detached' });
  ok(psql("select count(*) from inquiries where product_name = '雜貨' and deleted_at is null") === '2', '只是提醒：照樣可以儲存（現在有 2 筆）');

  // 9c. 每列：常用的兩個按鈕有字，其他收在「更多」
  const zRow = page.locator('table tbody tr', { hasText: '雜貨' }).first();
  await zRow.waitFor();
  const zt = await zRow.innerText();
  ok(zt.includes('複製給客戶') && zt.includes('更多') && (zt.includes('客戶答應了') || zt.includes('成交案件')), '表上每一列：「客戶答應了」「複製給客戶」直接寫字，其他按「更多」');
  await zRow.getByRole('button', { name: /^更多 / }).click();
  const menu = zRow.getByRole('group', { name: /^更多 / });
  await menu.waitFor();
  const mt = await menu.innerText();
  ok(['修改', '複製一列', '預覽報價單', '做正式報價單', '詳細頁'].every((x) => mt.includes(x)), '「更多」裡有：修改、複製一列、預覽報價單、做正式報價單、詳細頁');
  await shot(page, 'row-more-menu');
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  ok(await page.evaluate(() => { const t = document.querySelector('table'); const b = t?.parentElement; return !!b && b.scrollWidth <= b.clientWidth + 1; }), '筆電寬度（1280）表格放得下，不用左右捲');

  // 9d. 手機：請款、出貨、成交、報表是一張一張卡片；行事曆是一天一天的清單
  const ph = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ph.addCookies(await ctx.cookies());
  const mp = await ph.newPage();
  wire(mp);
  const noSide = () => mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  for (const [u, name] of [['/receivables?status=all', '客戶請款'], ['/shipments?stage=all', '出貨'], ['/orders', '成交'], ['/reports?r=customers', '報表（客戶統計）']]) {
    await mp.goto(`${BASE}${u}`);
    await mp.getByTestId('mobile-card').first().waitFor();
    const cards = await mp.getByTestId('mobile-card').count();
    ok(cards > 0 && !(await mp.locator('main table').first().isVisible()) && await noSide(), `手機「${name}」：${cards} 張卡片，沒有要左右滑的表格`);
    if (u.startsWith('/receivables')) await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-receivables-phone.png`) });
  }
  await mp.goto(`${BASE}/calendar`);
  const agenda = mp.getByTestId('calendar-agenda');
  await agenda.waitFor();
  ok((await agenda.innerText()).includes('今天') && await noSide(), '手機行事曆：一天一天往下列（今天一定在），不用在小格子裡找');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-calendar-phone.png`) });
  await ph.close();

  console.log('10. 傳明細表自動讀出總重（測試用假明細表）');
  // 中文 PDF：用瀏覽器把表格印成 PDF（字型會嵌進去，跟一般出貨電子檔一樣）
  const pdfMaker = await ctx.newPage();
  await pdfMaker.setContent(`<html><body style="font-family:sans-serif;font-size:12px"><h3>測試貨物明細表</h3>
    <table border="1" cellspacing="0" cellpadding="6"><tr><th>序號</th><th>品名</th><th>數量</th><th>毛重(KG)</th><th>淨重(KG)</th><th>體積(CBM)</th></tr>
    <tr><td>1</td><td>測試杯子</td><td>100</td><td>150.25</td><td>140</td><td>0.8</td></tr>
    <tr><td>2</td><td>測試盤子</td><td>60</td><td>162.25</td><td>150</td><td>0.7</td></tr>
    <tr><td>合計</td><td></td><td>160</td><td>312.5</td><td>290</td><td>1.5</td></tr></table></body></html>`);
  const LIST_PDF = await pdfMaker.pdf({ format: 'A4' });
  const SCAN_PDF = await (async () => { await pdfMaker.setContent('<html><body><div style="width:200px;height:120px;background:#ccc"></div></body></html>'); return pdfMaker.pdf({ format: 'A4' }); })();
  await pdfMaker.close();
  const ExcelJS = require('exceljs');
  const wbx = new ExcelJS.Workbook();
  const wsx = wbx.addWorksheet('明細');
  wsx.addRow(['品名', '箱數', '總毛重(KG)']);
  wsx.addRow(['測試杯子', 5, 150.25]);
  wsx.addRow(['測試盤子', 5, 162.25]);
  wsx.addRow(['合計', 10, { formula: 'SUM(C2:C3)', result: 312.5 }]);
  const LIST_XLSX = Buffer.from(await wbx.xlsx.writeBuffer());
  const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  await page.goto(`${BASE}/quick`);
  await btn(page, '新增一列').first().click();
  const wf = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await wf.waitFor();
  await fill(wf, '客戶', '測試讀總重貿易');
  await fill(wf, '品名', '測試雜貨');
  await wf.getByRole('radiogroup', { name: '運輸方式' }).getByRole('radio', { name: '海運' }).click();
  const wNote = wf.getByRole('note', { name: '明細表總重' });
  await wf.getByLabel('選明細表檔案').setInputFiles({ name: 'test-list.pdf', mimeType: 'application/pdf', buffer: LIST_PDF });
  await wNote.waitFor({ timeout: 30_000 });
  let wn = await wNote.innerText();
  ok(wn.includes('讀到總重 312.5 kg') && wn.includes('已經填進貨重') && wn.includes('合計列「毛重(KG)」') && await wf.getByLabel('貨重 KG').inputValue() === '312.5',
    `選了明細表 PDF → 自動讀出總重 312.5 kg（合計列的毛重），貨重空白所以直接填進去（${wn.replace(/\n/g, ' ')}）`);
  ok(wn.includes('也讀到材積 1.5 CBM（合計列「體積(CBM)」），已經填進') && await wf.getByLabel('材積 CBM').inputValue() === '1.5' && !/件數 \d/.test(wn) && await wf.getByPlaceholder('總件數').inputValue() === '',
    '也讀到材積 1.5 CBM，一起填好；表上只有「數量」沒有箱數 → 件數不亂填');
  const wt = await wf.innerText();
  ok(wt.includes('計費重量 312.5 kg') && wt.includes('只照實重，不算材積') && wt.includes('只照實重算，材積只是記錄'),
    '海運只照實重：填了 1.5 CBM，計費重量還是 312.5 kg（不會變 1,500 kg），畫面寫「只照實重，不算材積」');
  await shot(page, 'doc-weight-filled');
  await btn(wf, '改用 290 kg（合計列「淨重(KG)」）').click();
  ok(await wf.getByLabel('貨重 KG').inputValue() === '290', '也讀到淨重 290 kg：按「改用 290 kg」就換成淨重');
  await btn(wf, '改成 312.5 kg').click();
  ok(await wf.getByLabel('貨重 KG').inputValue() === '312.5', '按「改成 312.5 kg」換回毛重');
  // 已經自己填了貨重：不會被蓋掉
  await wf.getByLabel('貨重 KG').fill('300');
  await wf.getByLabel('選明細表檔案').setInputFiles({ name: 'test-list.xlsx', mimeType: XLSX_MIME, buffer: LIST_XLSX });
  await wNote.getByText('test-list.xlsx', { exact: false }).waitFor({ timeout: 30_000 });
  wn = await wNote.innerText();
  ok(wn.includes('讀到總重 312.5 kg') && wn.includes('跟你填的 300 kg 不一樣') && await wf.getByLabel('貨重 KG').inputValue() === '300',
    'Excel 明細表也讀得到（合計是公式）；已經填了 300 kg → 不會蓋掉，提醒「跟你填的不一樣」');
  ok(wn.includes('也讀到件數 10 件（合計列「箱數」）') && await wf.getByPlaceholder('總件數').inputValue() === '10' && await wf.getByLabel('材積 CBM').inputValue() === '1.5',
    'Excel 有「箱數」→ 件數 10 件填進去；這張沒有材積，剛剛的 1.5 CBM 不動');
  await shot(page, 'doc-weight-differs');
  await btn(wf, '改成 312.5 kg').click();
  ok(await wf.getByLabel('貨重 KG').inputValue() === '312.5' && (await wNote.innerText()).includes('跟貨重一樣'), '按「改成 312.5 kg」才換');
  await btn(wf, '儲存').click();
  await wf.waitFor({ state: 'detached' });
  ok(psql("select bulk_weight_kg || '|' || bulk_cbm::numeric(10,2) || '|' || bulk_pieces from inquiries where product_name = '測試雜貨'") === '312.500|1.50|10'
    && psql("select count(*) from cargo_attachments a join inquiries i on i.id = a.inquiry_id where i.product_name = '測試雜貨' and a.category = 'document' and a.deleted_at is null") === '2',
    '儲存：貨重 312.5 kg、材積 1.5 CBM、件數 10 件，兩個明細表都存成這筆的文件');
  // 已經存好的明細表：按「讀總重」
  await page.locator('table tbody tr', { hasText: '測試雜貨' }).first().locator('td').nth(1).click();
  const ef = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await btn(ef, '讀總重 test-list.pdf').click();
  const eNote = ef.getByRole('note', { name: '明細表總重' });
  await eNote.waitFor({ timeout: 30_000 });
  ok((await eNote.innerText()).includes('跟貨重一樣') && (await eNote.innerText()).includes('材積 1.5 CBM跟填的一樣'), '已經上傳的明細表旁邊有「讀總重」：讀出來跟貨重、材積一樣就打勾');
  // 材積填得不一樣：不會蓋掉，給「材積改成」按鈕
  await ef.getByLabel('材積 CBM').fill('2');
  await btn(ef, '讀總重 test-list.pdf').click();
  await eNote.getByText('跟你填的 2 不一樣').waitFor({ timeout: 30_000 });
  ok(await ef.getByLabel('材積 CBM').inputValue() === '2', '材積已經填了 2 → 不會被蓋掉，提醒「跟你填的 2 不一樣」');
  await shot(page, 'doc-cbm-differs');
  await btn(eNote, '材積改成 1.5 CBM').click();
  ok(await ef.getByLabel('材積 CBM').inputValue() === '1.5', '按「材積改成 1.5 CBM」才換');
  // 掃描的 PDF：讀不到就說清楚
  await btn(ef, '取消').click();
  await btn(page, '新增一列').first().click();
  const sf = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await sf.getByLabel('選明細表檔案').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: SCAN_PDF });
  const sNote = sf.getByRole('note', { name: '明細表總重' });
  await sNote.waitFor({ timeout: 30_000 });
  ok((await sNote.innerText()).includes('讀不到總重') && (await sNote.innerText()).includes('掃描') && await sf.getByLabel('貨重 KG').inputValue() === '',
    '掃描的 PDF（沒有文字）：說「讀不到總重」，貨重留空讓你自己填');
  // CSV：材積 0.3 CBM（材積重 300 kg 比貨重 500 kg 小，計費重量不變）→ 直接填
  await sf.getByLabel('選明細表檔案').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('品名,箱數,毛重(KG),體積(CBM)\n測試A,6,300,0.2\n測試B,4,200,0.1\n合計,10,500,0.3\n') });
  await sNote.getByText('list.csv', { exact: false }).waitFor({ timeout: 30_000 });
  const csvNote = await sNote.innerText();
  ok(csvNote.includes('讀到總重 500 kg') && csvNote.includes('也讀到材積 0.3 CBM（合計列「體積(CBM)」）、件數 10 件（合計列「箱數」），已經填進')
    && await sf.getByLabel('材積 CBM').inputValue() === '0.3' && await sf.getByPlaceholder('總件數').inputValue() === '10' && (await sf.innerText()).includes('計費重量 500 kg'),
    'CSV 明細表：總重 500 kg、材積 0.3 CBM、件數 10 件一起填好');
  await btn(sf, '取消').click();
  // 如果有人在「系統設定 → 計費規則」把海運改回「實重與材積重取大」：材積會讓運費變多 → 不自動填，寫清楚會變多少
  psql("update charge_rules set chargeable_basis = 'max' where transport_mode = '海運' and deleted_at is null");
  await page.goto(`${BASE}/quick`);
  await btn(page, '新增一列').first().click();
  const hf = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await hf.waitFor();
  await fill(hf, '客戶', '測試讀總重貿易');
  await fill(hf, '品名', '測試取大');
  await hf.getByRole('radiogroup', { name: '運輸方式' }).getByRole('radio', { name: '海運' }).click();
  await hf.getByLabel('選明細表檔案').setInputFiles({ name: 'test-list.pdf', mimeType: 'application/pdf', buffer: LIST_PDF });
  const hNote = hf.getByRole('note', { name: '明細表總重' });
  await hNote.waitFor({ timeout: 30_000 });
  const hn = await hNote.innerText();
  ok(hn.includes('明細表材積 1.5 CBM（合計列「體積(CBM)」）沒有自動填') && hn.includes('計費重量會從 312.5 kg 變 1,500 kg') && await hf.getByLabel('材積 CBM').count() === 0
    && await hf.getByLabel('貨重 KG').inputValue() === '312.5',
    '（規則改成「實重與材積重取大」時）填了材積計費重量會變 1,500 kg → 材積不自動填，寫清楚會變多少；貨重照填');
  await shot(page, 'doc-cbm-held');
  await btn(hNote, '填材積 1.5 CBM').click();
  ok(await hf.getByLabel('材積 CBM').inputValue() === '1.5' && (await hNote.innerText()).includes('材積 1.5 CBM跟填的一樣') && (await hf.innerText()).includes('計費重量 1,500 kg'),
    '按「填材積 1.5 CBM」才填進去，計費重量跟著變 1,500 kg');
  await btn(hf, '取消').click();
  psql("update charge_rules set chargeable_basis = 'actual' where transport_mode = '海運' and deleted_at is null");
  // 手機：選明細表 → 提示和「改成」按鈕排得下、按得到
  const ph2 = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  await ph2.addCookies(await ctx.cookies());
  const mq = await ph2.newPage();
  wire(mq);
  await mq.goto(`${BASE}/quick`);
  await btn(mq, '新增一列').first().click();
  const mf = mq.locator('form').filter({ has: btn(mq, '儲存') }).first();
  await mf.waitFor();
  await mf.getByLabel('貨重 KG').fill('300');
  await mf.getByLabel('選明細表檔案').setInputFiles({ name: 'test-list.pdf', mimeType: 'application/pdf', buffer: LIST_PDF });
  const mNote = mf.getByRole('note', { name: '明細表總重' });
  await mNote.waitFor({ timeout: 30_000 });
  await mNote.scrollIntoViewIfNeeded();
  const nb = await mNote.boundingBox();
  const fix = btn(mNote, '改成 312.5 kg');
  const fb = await fix.boundingBox();
  ok(!!nb && nb.x >= 0 && nb.x + nb.width <= 375 + 1 && !!fb && fb.height >= 34 && await mq.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    `手機（375 寬）：明細表提示整個放得下、不用左右滑，「改成」按鈕夠大（高 ${fb ? Math.round(fb.height) : '?'}px）`);
  await shot(mq, 'doc-weight-phone');
  await fix.tap();
  ok(await mf.getByLabel('貨重 KG').inputValue() === '312.5', '手機上點「改成 312.5 kg」就換');
  await ph2.close();

  console.log('11. 散貨／整櫃報價單：沒有材積要提醒');
  await page.goto(`${BASE}/quick`);
  await btn(page, '新增一列').first().click();
  const nf = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await nf.waitFor();
  await fill(nf, '客戶', '測試讀總重貿易');
  await fill(nf, '品名', '測試沒材積');
  await nf.getByRole('radiogroup', { name: '運輸方式' }).getByRole('radio', { name: '海運' }).click();
  await nf.getByLabel('貨重 KG').fill('100');
  await btn(nf, '儲存').click();
  await nf.waitFor({ state: 'detached' });
  const noCbmId = psql("select id from inquiries where product_name = '測試沒材積'");
  const withCbmId = psql("select id from inquiries where product_name = '測試雜貨'");
  await page.goto(`${BASE}/quotations/new?inquiry=${noCbmId}`);
  const kinds = page.getByRole('radiogroup', { name: '報價類型' });
  await kinds.waitFor();
  const cbmNote = page.getByRole('note', { name: '材積提醒' });
  ok(await cbmNote.count() === 0, '小三通（照公斤報價）：不會跳材積提醒');
  await kinds.getByRole('radio', { name: '散貨（LCL）' }).click();
  await cbmNote.waitFor();
  let cn2 = await cbmNote.innerText();
  ok(cn2.includes('還沒有材積') && cn2.includes('海運費會算成 0') && (await page.innerText('body')).includes('還沒有材積，海運費算成 0'),
    `選散貨、這筆沒有材積：提醒「海運費會算成 0」，下面總金額旁邊也有 ⚠（${cn2.replace(/\n/g, ' ').slice(0, 60)}…）`);
  await shot(page, 'quote-lcl-no-cbm');
  await btn(cbmNote, '去填計費數量').click();
  ok(await page.evaluate(() => document.activeElement?.id) === 'quote-charge-qty', '按「去填計費數量」直接跳到計費數量欄');
  await page.locator('#quote-charge-qty').fill('1.2');
  await cbmNote.getByText('海運費照你填的計費數量算').waitFor();
  ok(!(await page.innerText('body')).includes('還沒有材積，海運費算成 0'), '自己填了計費數量 1.2 → 警告變成小提示，總金額旁的 ⚠ 消失（存檔照樣可以存）');
  await kinds.getByRole('radio', { name: '整櫃（FCL）' }).click();
  await cbmNote.getByText('整櫃：這筆詢價還沒有材積').waitFor();
  ok((await page.innerText('body')).includes('還沒有材積，請確認要幾個櫃'), '選整櫃、沒有材積：提醒先確認要用幾個櫃');
  // 有材積的那一筆（明細表讀到 1.5 CBM）
  await page.goto(`${BASE}/quotations/new?inquiry=${withCbmId}`);
  await kinds.waitFor();
  await kinds.getByRole('radio', { name: '散貨（LCL）' }).click();
  await page.locator('#quote-charge-qty').waitFor();
  ok(await cbmNote.count() === 0 && await page.locator('#quote-charge-qty').inputValue() === '1.5000', '有材積的那筆選散貨：計費數量自動是 1.5 CBM，不提醒');
  await kinds.getByRole('radio', { name: '整櫃（FCL）' }).click();
  await cbmNote.waitFor();
  cn2 = await cbmNote.innerText();
  ok(cn2.includes('貨量 1.5 CBM') && cn2.includes("20' 約裝 25–28 CBM") && cn2.includes('散貨（併櫃）可能比較划算') && !(await page.innerText('body')).includes('還沒有材積'),
    '有材積的那筆選整櫃：顯示貨量和各櫃型大約裝多少（只是參考，不幫忙選櫃）；貨只有 1.5 CBM → 提醒散貨可能比較划算');
  await shot(page, 'quote-fcl-cbm');

  console.log('12. 首頁：本月營收、成本分幣別（不同幣別不相加）');
  // 再成交、出貨一筆外幣的：示範的布料，賣價改成美元每公斤 2、選范范（人民幣成本）
  await page.goto(`${BASE}/quick`);
  await page.locator('table tbody tr', { hasText: '布料' }).first().locator('td').nth(1).click();
  const bf = page.locator('form').filter({ has: btn(page, '儲存') }).first();
  await bf.getByRole('radiogroup', { name: '賣價幣別' }).getByRole('radio', { name: 'USD' }).click();
  await bf.getByLabel('賣價', { exact: true }).fill('2');
  await btn(bf, '儲存').click();
  await bf.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: /^客戶答應了 .*布料$/ }).first().click();
  const dealUsd = page.getByRole('dialog');
  await dealUsd.getByRole('radiogroup', { name: '合作廠商' }).getByRole('radio', { name: '范范' }).click();
  await btn(dealUsd, '確認成交').click();
  await dealUsd.getByText('✓ 已成交，成交案件').waitFor();
  await dealUsd.getByRole('link', { name: '看成交案件（出貨、請款）' }).click();
  await page.waitForURL(/\/orders\/[0-9a-f-]{36}/);
  await page.getByLabel('實際出貨日期').fill(today());
  await btn(page, '儲存出貨資料').click();
  await page.getByText('下一步：開請款單', { exact: false }).waitFor();
  const mon = today().slice(0, 7);
  const sumBy = (table) => psql(`select coalesce(string_agg(currency || '|' || amount, ',' order by case currency when 'TWD' then 0 when 'CNY' then 1 else 2 end), '')
      from (select x.currency, sum(x.amount)::numeric(18,2) as amount from ${table} x join orders o on o.id = x.order_id join inquiries i on i.id = o.inquiry_id
              join shipments sh on sh.order_id = o.id
             where x.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled'
               and sh.actual_ship_date between date '${mon}-01' and (date '${mon}-01' + interval '1 month' - interval '1 day')::date group by x.currency) t`)
    .split(',').filter(Boolean).map((v) => v.split('|'));
  const fmt = ([cur, amt]) => {
    const whole = Number(amt) === Math.trunc(Number(amt));
    const dp = cur === 'TWD' && whole ? 0 : 2;
    return `${cur} ${Number(amt).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
  };
  const rev = sumBy('receivables');
  const cst = sumBy('payables');
  ok(rev.map((x) => x[0]).join(',') === 'TWD,USD' && cst.some((x) => x[0] === 'CNY') && cst.length >= 2,
    `資料庫：本月營收有台幣和美元（${rev.map(fmt).join('、')}），成本有人民幣等 ${cst.length} 種幣別（${cst.map(fmt).join('、')}）`);
  await page.goto(`${BASE}/`);
  const revList = page.getByRole('list', { name: '本月營收各幣別' });
  await revList.waitFor();
  const revItems = await revList.getByRole('listitem').allInnerTexts();
  ok(revItems.length === rev.length && rev.every((x, i) => revItems[i].replace(/\s+/g, ' ').startsWith(fmt(x))),
    `首頁「本月營收」每個幣別一行，金額跟資料庫一樣、沒有加在一起：${revItems.map((t) => t.replace(/\s+/g, ' ')).join(' ／ ')}`);
  ok(revItems.every((t) => /\d+ 件/.test(t)), '有兩種以上幣別時，每行後面寫幾件');
  const revTile = page.locator('a', { has: revList });
  const revTileText = await revTile.innerText();
  ok(revTileText.includes(`${Number(mon.slice(5))} 月營收（分幣別）`) && revTileText.includes('約合 TWD') && revTileText.includes('照各筆匯率換算'),
    '有外幣：下面小字寫「約合 TWD …（照各筆匯率換算）」，只是參考');
  const cstItems = await page.getByRole('list', { name: '本月成本各幣別' }).getByRole('listitem').allInnerTexts();
  ok(cstItems.length === cst.length && cst.every((x, i) => cstItems[i].replace(/\s+/g, ' ').startsWith(fmt(x))),
    `「本月成本」也分幣別：${cstItems.map((t) => t.replace(/\s+/g, ' ')).join(' ／ ')}`);
  const profitTile = page.locator('a', { hasText: '月毛利（換算台幣）' });
  ok((await profitTile.innerText()).includes('照各筆匯率換算台幣') && (await profitTile.innerText()).includes('毛利率'),
    '毛利要相減，只能換算台幣：標明「換算台幣」「照各筆匯率換算」');
  await shot(page, 'home-revenue-by-currency');
  // 不能看成本的業務：看得到營收（分幣別），看不到成本、毛利
  const ctx5 = await newCtx();
  const p5 = await ctx5.newPage();
  wire(p5);
  await p5.goto(`${BASE}/login`);
  await login(p5, 'staff2', 'Staff1234x');
  await p5.waitForURL((u) => u.pathname === '/');
  await p5.getByRole('list', { name: '本月營收各幣別' }).waitFor();
  const st = await mainText(p5);
  ok(await p5.getByRole('list', { name: '本月營收各幣別' }).getByRole('listitem').count() === rev.length && !st.includes('月成本（分幣別）') && !st.includes('月毛利'),
    '業務乙（不能看成本）：首頁看得到分幣別的營收，看不到成本和毛利');
  await ctx5.close();
  // 手機：格子排得下
  const ph3 = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  await ph3.addCookies(await ctx.cookies());
  const mh = await ph3.newPage();
  wire(mh);
  await mh.goto(`${BASE}/`);
  const mRev = mh.getByRole('list', { name: '本月營收各幣別' });
  await mRev.waitFor();
  await mRev.scrollIntoViewIfNeeded();
  const rb = await mh.locator('a', { has: mRev }).boundingBox();
  ok(!!rb && rb.x >= 0 && rb.x + rb.width <= 375 + 1 && await mh.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    '手機（375 寬）：營收格子放得下，不用左右滑');
  await shot(mh, 'home-revenue-phone');
  await ph3.close();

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
