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
// 快速報價表每列的「做報價單」「預覽」「詳細頁」收在「更多」裡面
const moreOf = async (product) => {
  const r = page.locator('table tbody tr', { hasText: product }).first();
  await r.getByRole('button', { name: /^更多 / }).click();
  await r.getByRole('group', { name: /^更多 / }).waitFor();
  return r;
};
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
  // 預設只記成本，報價單藏起來；要做報價單先到「系統設定 → 一般設定 → 功能開關」打開
  await page.goto(`${BASE}/quick`);
  ok(await (await moreOf('五金零件')).getByRole('link', { name: '做報價單' }).count() === 0, '報價單藏起來時，快速報價表的「更多」裡沒有「做報價單」');
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/settings/general`);
  const qs = page.getByRole('switch', { name: '報價單' });
  await qs.click();
  await qs.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await page.locator('aside').getByRole('button', { name: '報價' }).waitFor();
  ok(true, '在功能開關打開「報價單」，選單出現「報價」');
  await page.goto(`${BASE}/quick`);
  const row = await moreOf('五金零件');
  await row.getByRole('link', { name: '做報價單' }).click();
  await page.waitForURL(/\/quotations\/new\?inquiry=/);
  const sheetMsg = page.getByText('已帶入快速報價表上的賣價');
  await sheetMsg.waitFor();
  ok((await sheetMsg.innerText()).includes('68/kg（每公斤）') && (await page.getByRole('radio', { name: '依公斤', exact: true }).getAttribute('aria-checked')) === 'true'
    && (await input('銷售單價').inputValue()) === '68' && Number(await input('計費數量').inputValue()) === 400,
    '快速報價表的賣價每公斤 68 直接帶入（依公斤 × 計費重量 400 kg）');

  console.log('2. 右邊即時預覽');
  const p0 = await preview().innerText();
  ok(p0.includes('大成五金') && p0.includes('五金零件') && p0.includes('27,200') && p0.includes('客戶確認簽章'), '預覽顯示客戶、品名、金額（68 × 400 = 27,200）、簽章欄');
  ok(!/范范|成本|毛利/.test(p0), '客戶版預覽看不到廠商、成本、毛利');

  console.log('2b. 運費報價單版型（預設，跟 Excel 的運費報價單一樣排）');
  ok(await page.getByRole('radiogroup', { name: '報價單版型' }).getByRole('radio', { name: '運費報價單（表格）', checked: true }).count() === 1, '報價單版型預設「運費報價單（表格）」');
  ok(['運費報價單', 'FREIGHT QUOTATION', 'To:', 'ATTN:', 'From:', '範例管理者', '起運地', '目的地', '進出口／運輸', '備註說明', '報價總金額'].every((t) => p0.includes(t)),
    '右邊預覽是運費報價單：抬頭、To／ATTN、From（登入的人）、運費表格、備註說明、總金額');
  ok(p0.includes('From 底下的分機、手機') && p0.includes('抬頭下方的公司資訊'), '還沒填的分機手機、公司資訊：預覽提示去哪裡填');
  await field(page, '起運地').getByRole('button', { name: '台中港', exact: true }).click();
  await field(page, '目的地').getByRole('button', { name: '廈門', exact: true }).click();
  ok((await input('起運地').inputValue()) === '台中港' && (await input('目的地').inputValue()) === '廈門', '起運地、目的地：點一下常用港口就填好');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=quote-preview] td')].some((e) => e.offsetParent && e.innerText.trim() === '廈門'));
  ok(true, '預覽表格的起運地、目的地同步更新');
  const lay = await page.evaluate(() => {
    const f = document.querySelector('form').getBoundingClientRect();
    const p = [...document.querySelectorAll('[data-testid=quote-preview]')].find((e) => e.offsetParent).getBoundingClientRect();
    return { left: f.left, pv: p.left, w: f.width };
  });
  ok(lay.pv > lay.left + lay.w * 0.4, '電腦版：左邊按鈕填寫，右邊預覽並排');

  console.log('3. 按鈕填寫');
  const supRadios = page.locator('form input[type=radio][name=sel]');
  ok(await supRadios.count() >= 2 && await page.locator('form input[type=radio][name=sel]:checked').count() === 0
    && await page.locator('form label', { hasText: '范范' }).first().getByText('比較便宜', { exact: true }).isVisible(),
  '採用哪家廠商成本：系統只標「比較便宜」，不會幫你選');
  ok(await btn('+20%').count() === 0, '還沒選廠商，就沒有「成本加成」按鈕');
  await page.locator('form label', { hasText: '范范' }).first().locator('input[type=radio][name=sel]').check();
  await pick('計費方式', '固定價格');
  await btn('+20%').click();
  ok((await input('固定價格').inputValue()) === '24000', '改成固定價格，「成本 +20%」：成本 20,000 × 1.2 = 24,000');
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
  ok(presetJson.includes('2480') && presetJson.includes('報關費') && !/20000|范范|supplier/.test(presetJson), '常用組合存了單價、費用、條款；沒有存廠商與成本');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('quote-form-preview');
  await shot('quote-form-full', { fullPage: true });

  console.log('5b. 運費報價單的備註說明；樣式：版型、標題、主色、顯示區塊');
  await previewHas('OTHER CHARGE:');
  const pf = await preview().innerText();
  ok(pf.includes('1.報關費：') && pf.includes('★ 付款方式：月結 30 天') && pf.includes('★ 稅別：未稅'), '備註說明：OTHER CHARGE 一條一條列（1.報關費），條款每行前面加 ★');
  await pick('報價單版型', '一般');
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-testid=quote-preview]')].some((e) => e.offsetParent && e.innerText.includes('OTHER CHARGE')));
  await page.getByRole('button', { name: '樣式' }).filter({ visible: true }).click();
  ok(await page.getByRole('radiogroup', { name: '報價單標題', exact: true }).getByRole('radio', { name: '報價單', exact: true, checked: true }).count() === 1, '切到「一般」版型，標題自動換回「報價單」');
  await pick('報價單標題', '估價單');
  await page.getByRole('radiogroup', { name: '報價單主色' }).getByRole('radio', { name: '綠', exact: true }).click();
  await btn('匯款資訊').click();
  await previewHas('估價單 ESTIMATE');
  await previewHas('匯款資訊還沒填');
  ok(true, '一般版型換成「估價單」、綠色；勾「匯款資訊」但還沒填時，預覽提示去哪裡填');
  await pick('報價單版型', '運費報價單（表格）');
  await previewHas('OTHER CHARGE:');
  ok(await page.getByRole('radiogroup', { name: '報價單標題', exact: true }).getByRole('radio', { name: '估價單', exact: true, checked: true }).count() === 1, '再切回運費報價單：自己選的標題「估價單」保留');
  await shot('quote-form-style');


  await btn('建立報價單').click();
  await page.waitForURL(/\/quotations\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const qid = page.url().split('/').pop();
  await page.getByText('2,900').first().waitFor();
  ok(true, '報價單建立，總金額 2,900');
  const pr = await ctx.newPage();
  await pr.goto(`${BASE}/print/quotation/${qid}?mode=customer`);
  const printed = await pr.locator('body').innerText();
  ok(printed.includes('客戶確認簽章') && printed.includes('付款方式：月結 30 天') && !/范范|成本|毛利/.test(printed), '列印／PDF 的客戶版：有簽章欄、付款方式，沒有廠商與成本');
  ok(printed.includes('估價單') && printed.includes('ESTIMATE') && !printed.includes('匯款資訊還沒填') && !printed.includes('From 底下') && !printed.includes('抬頭下方的公司資訊'),
    '列印用存下來的樣式（估價單），沒填的匯款資訊、分機、公司資訊不會印出提示');
  ok(['To:', 'From:', '台中港', '廈門', 'OTHER CHARGE:', '★ 付款方式'].every((t) => printed.includes(t)), '列印是運費報價單版型（起運地台中港、目的地廈門、OTHER CHARGE、★ 條款）');
  ok(psql(`select st.style->>'layout' || ',' || (st.style->>'title') || ',' || (st.style->>'color') || ',' || (st.style->>'show_bank') from quotation_version_styles st join quotation_versions v on v.id = st.version_id where v.quotation_id = '${qid}'`) === 'freight,估價單,green,true', '樣式（版型、標題、主色）跟著報價版本存檔');
  ok(psql(`select v.origin || '→' || v.destination || '|' || i.origin || '→' || i.destination from quotation_versions v join quotations q on q.id = v.quotation_id join inquiries i on i.id = q.inquiry_id where v.quotation_id = '${qid}'`) === '台中港→廈門|台中港→廈門', '起運地、目的地存進報價單，也記回這筆案件');
  await pr.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-quote-print.png`), fullPage: true });
  await pr.close();

  console.log('7. 下一張：沿用上次報價、常用組合、記住費用');
  await page.goto(`${BASE}/quick`);
  await (await moreOf('塑膠外殼')).getByRole('link', { name: '做報價單' }).click();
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

  console.log('10. 系統設定：公司資訊、匯款資訊、我的聯絡方式');
  await page.goto(`${BASE}/settings/account`);
  await input('分機／電話').fill('(04)0000-0000 #100');
  await input('手機').fill('0900-000-000');
  await input('手機').locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await page.getByText('已儲存').first().waitFor();
  ok(psql(`select quote_phone || '|' || quote_mobile from users where username = 'demo'`) === '(04)0000-0000 #100|0900-000-000', '我的帳號：報價單上的分機、手機存好了');
  await page.goto(`${BASE}/settings/general`);
  await input('報價單抬頭下方的公司資訊').fill('Example Trading Co., Ltd.\n統編 12345678｜電話 082-000000');
  await input('匯款資訊').fill('測試銀行 金門分行\n帳號 0000-1111-2222\n戶名 小微貿易');
  await input('匯款資訊').locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
  await page.getByText('已儲存').first().waitFor();
  ok(psql(`select value->>'bank_info' from system_settings where key = 'quotation'`).includes('0000-1111-2222'), '匯款資訊存好了');

  console.log('11. 報價清單：點一下就預覽，可以直接操作');
  await page.goto(`${BASE}/quotations`);
  await page.locator('table tbody tr', { hasText: '五金零件' }).first().locator('td').nth(3).click();
  await page.waitForURL(/view=/);
  const panel = page.getByRole('complementary', { name: '報價單預覽' });
  await panel.getByTestId('quote-preview').getByText('0000-1111-2222').waitFor();
  let pt = await panel.innerText();
  ok(pt.includes(qno) && pt.includes('估價單') && pt.includes('Example Trading Co., Ltd.') && pt.includes('統編 12345678') && pt.includes('列印 / PDF') && pt.includes('複製文字') && pt.includes('轉成交'),
    '點一下那一列，右邊出現預覽（公司資訊一行一項、匯款資訊）與列印、複製文字、轉成交等按鈕');
  ok(pt.includes('(04)0000-0000 #100') && pt.includes('0900-000-000'), 'From 底下印出報價人的分機、手機');
  await shot('quote-list-preview');
  await panel.getByRole('radiogroup', { name: '報價狀態' }).getByRole('radio', { name: '已發送' }).click();
  await panel.getByRole('radiogroup', { name: '報價狀態' }).getByRole('radio', { name: '已發送', checked: true }).waitFor();
  ok(psql(`select status from quotations where id = '${qid}'`) === 'sent', '在預覽上直接「標記已發送」（系統不會自動寄出）');
  await panel.getByRole('button', { name: '樣式' }).click();
  await btn('簽章欄', panel).click();
  for (let i = 0; i < 20 && psql(`select st.style->>'show_signature' from quotation_version_styles st join quotation_versions v on v.id = st.version_id where v.quotation_id = '${qid}'`) !== 'false'; i++) await page.waitForTimeout(250);
  ok(psql(`select st.style->>'show_signature' from quotation_version_styles st join quotation_versions v on v.id = st.version_id where v.quotation_id = '${qid}'`) === 'false', '在預覽上關掉「簽章欄」，直接存到這張報價單');
  const pr2 = await ctx.newPage();
  await pr2.goto(`${BASE}/print/quotation/${qid}?mode=customer`);
  const printed2 = await pr2.locator('body').innerText();
  ok(!printed2.includes('客戶確認簽章') && printed2.includes('0000-1111-2222'), '列印跟著改：沒有簽章欄、有匯款資訊');
  await pr2.close();
  await panel.getByRole('radiogroup', { name: '版型' }).getByRole('radio', { name: '一般', exact: true }).click();
  for (let i = 0; i < 20 && psql(`select st.style->>'layout' from quotation_version_styles st join quotation_versions v on v.id = st.version_id where v.quotation_id = '${qid}'`) !== 'standard'; i++) await page.waitForTimeout(250);
  const pr3 = await ctx.newPage();
  await pr3.goto(`${BASE}/print/quotation/${qid}?mode=customer`);
  const printed3 = await pr3.locator('body').innerText();
  ok(!printed3.includes('OTHER CHARGE') && printed3.includes('估價單'), '在預覽上把版型換成「一般」，列印跟著換');
  await pr3.close();
  await panel.getByRole('radiogroup', { name: '版型' }).getByRole('radio', { name: '運費報價單（表格）', exact: true }).click();
  for (let i = 0; i < 20 && psql(`select st.style->>'layout' from quotation_version_styles st join quotation_versions v on v.id = st.version_id where v.quotation_id = '${qid}'`) !== 'freight'; i++) await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await page.waitForURL((u) => !u.search.includes('view='));
  ok(true, '按 Esc 關閉預覽');
  const phone2 = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-TW', timezoneId: 'Asia/Taipei', storageState: await ctx.storageState() });
  const mp2 = await phone2.newPage();
  await mp2.goto(`${BASE}/quotations`);
  await mp2.locator('table tbody tr', { hasText: '五金零件' }).first().getByRole('link').first().click();
  await mp2.getByRole('complementary', { name: '報價單預覽' }).getByTestId('quote-preview').waitFor();
  await mp2.waitForTimeout(300);
  await mp2.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-list-preview.png`) });
  await mp2.getByRole('link', { name: '關閉預覽' }).click();
  await mp2.waitForURL((u) => !u.search.includes('view='));
  ok(true, '手機：點報價單號整頁預覽，左上角可以關閉');
  await phone2.close();

  console.log('12. 快速報價表：每一列都能預覽');
  await page.goto(`${BASE}/quick`);
  await (await moreOf('五金零件')).getByRole('button', { name: /^預覽 / }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByTestId('quote-preview').waitFor();
  let dt = await dlg.innerText();
  ok(dt.includes(qno) && dt.includes('列印 / PDF') && dt.includes('轉成交') && dt.includes('估價單'), '已有報價單的列：預覽那張報價單，可以列印、轉成交');
  await shot('quick-preview-saved');
  await dlg.getByRole('button', { name: '關閉' }).first().click();
  await (await moreOf('布料')).getByRole('button', { name: /^預覽 / }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByTestId('quote-preview').waitFor();
  dt = await dlg.innerText();
  ok(dt.includes('新光貿易') && dt.includes('33,800') && dt.includes('做正式報價單'), '還沒做報價單的列：用表上的賣價排草稿（每公斤 65 × 520 kg），有「做正式報價單」');
  await shot('quick-preview-draft');
  await dlg.getByRole('link', { name: /做正式報價單/ }).click();
  await page.waitForURL(/\/quotations\/new\?inquiry=/);
  ok(true, '從草稿預覽一鍵進入「做正式報價單」');

  console.log('13. 沒有成本權限的帳號：預覽資料不含成本');
  psql(`update users set role = 'staff', can_view_cost = false where username = 'demo'`);
  try {
    await page.goto(`${BASE}/quotations?view=${qid}`);
    await page.getByRole('complementary', { name: '報價單預覽' }).getByTestId('quote-preview').waitFor();
    const html = await page.content();
    ok(!/est_profit|est_margin|internal_notes|20,000|20000\.00|20,800|20800\.00/.test(html), '報價清單預覽：傳到瀏覽器的資料沒有成本、毛利、內部備註');
    ok(await page.getByRole('radio', { name: '內部版（含成本）' }).count() === 0, '沒有「內部版」可以切換');
    const bodies = [];
    const onResp = async (r) => { if (r.request().method() === 'POST') bodies.push(await r.text().catch(() => '')); };
    page.on('response', onResp);
    await page.goto(`${BASE}/quick`);
    await (await moreOf('五金零件')).getByRole('button', { name: /^預覽 / }).click();
    await page.getByRole('dialog').getByTestId('quote-preview').waitFor();
    await page.waitForTimeout(300);
    page.off('response', onResp);
    ok(bodies.length > 0 && bodies.every((b) => !/est_profit|est_margin|internal_notes|20000\.00|20800\.00/.test(b)), '快速報價表預覽：回傳的資料沒有成本、毛利');
  } finally {
    psql(`update users set role = 'admin', can_view_cost = true where username = 'demo'`);
  }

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
