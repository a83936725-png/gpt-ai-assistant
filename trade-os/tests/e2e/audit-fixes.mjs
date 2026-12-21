/* 流程健檢後的修正（Playwright，真實資料庫與伺服器）
 * - 不能看成本的業務：成交案件的修改紀錄看不到實際運費；改報價畫面拿不到內部備註
 * - 成交時系統不會幫你選廠商；成交案件頁有「下一步」提示（出貨 → 請款 → 收款 → 結帳 → 結案）
 * - 沒登入點連結 → 登入後回到原本那一頁（只接受站內網址）
 * - 搜尋：% 不會變成「全部」、編號不用打 -；報表起訖日填反會自動對調；中文 404
 * - 客戶請款單；只填貨重就能算運費，貨物明細表（出貨電子檔）直接上傳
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
  ok(await qf.getByText('cargo-list.pdf').isVisible() && await qf.getByText('按「儲存」後會自動上傳這 1 個檔案').isVisible(), '選了明細表 PDF：先列出來，按儲存才上傳');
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
