/* 報價類型：小三通／散貨（LCL）／整櫃（FCL）、LOCAL CHARGE 費率表（Playwright，真實資料庫與伺服器）
 * 接在 quick-sheet.mjs 之後跑（用它建立的範例資料與 demo 帳號；請先重設本機資料庫）：
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/quick node tests/e2e/quick-sheet.mjs
 *   BASE_URL=http://localhost:3000 DATABASE_URL=… E2E_OUT=/tmp/kinds node tests/e2e/quote-kinds.mjs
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
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'tests', 'e2e', 'output', 'kinds');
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

let n = 0;
const shot = (name, opts = {}) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`), ...opts });
const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true });
const kindPick = (name) => page.getByRole('radiogroup', { name: '報價類型' }).getByRole('radio', { name, exact: true }).click();
const kindIs = async (name) => (await page.getByRole('radiogroup', { name: '報價類型' }).getByRole('radio', { name, exact: true }).getAttribute('aria-checked')) === 'true';
const preview = () => page.getByTestId('quote-preview').filter({ visible: true }).first();
const previewHas = (t) => page.waitForFunction((t) => [...document.querySelectorAll('[data-testid=quote-preview]')].some((e) => e.offsetParent && e.innerText.includes(t)), t);
const previewLacks = (t) => page.waitForFunction((t) => ![...document.querySelectorAll('[data-testid=quote-preview]')].some((e) => e.offsetParent && e.innerText.includes(t)), t);
const line = (name) => page.getByRole('group', { name: new RegExp(`^費用 \\d+：${name}$`) });
const nameChips = () => page.getByRole('group', { name: '費用名稱按鈕' });
const total = () => page.locator('form .sticky.bottom-0 .text-lg').first().innerText();
const esc = (s) => s.replace(/"/g, '\\"');
const field = (label) => page.locator(`xpath=.//label[starts-with(normalize-space(text()[1]), "${esc(label)}")]/parent::*`).first();
const input = (label) => field(label).locator('input:not([type=radio]), textarea').first();
const inquiryId = (product) => psql(`select id from inquiries where product_name = '${product}' and deleted_at is null limit 1`);
const style = (qid, k) => psql(`select st.style->>'${k}' from quotation_version_styles st join quotation_versions v on v.id = st.version_id where v.quotation_id = '${qid}' order by v.version_no desc limit 1`);

try {
  console.log('1. 登入，打開報價單（布料，新光貿易）');
  await page.goto(`${BASE}/login`);
  const li = page.locator('form input:not([type=hidden])');
  await li.nth(0).fill('demo');
  await li.nth(1).fill('Demo1234x');
  await btn('登入').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  await page.goto(`${BASE}/settings/general`);
  const qs = page.getByRole('switch', { name: '報價單' });
  if ((await qs.getAttribute('aria-checked')) !== 'true') {
    await qs.click();
    await qs.locator('xpath=ancestor::form[1]').getByRole('button', { name: '儲存' }).click();
    await page.locator('aside').getByRole('button', { name: '報價' }).waitFor();
  }
  await page.goto(`${BASE}/quotations/new?inquiry=${inquiryId('布料')}`);
  await page.getByRole('radiogroup', { name: '報價類型' }).waitFor();
  ok(await kindIs('小三通') && await line('.+').count() === 0, '預設「小三通」，沒有費率表');
  ok(await page.getByRole('group', { name: '費用名稱按鈕' }).count() === 0 && await page.getByRole('button', { name: '列費率表' }).isVisible(),
    '小三通的費率表收起來，只留「列費率表」按鈕');
  await page.getByRole('button', { name: '列費率表' }).click();
  ok(await page.getByRole('group', { name: '費用名稱按鈕' }).isVisible(), '按「列費率表」展開費用按鈕');

  console.log('2. 切到整櫃：帶入整櫃範本（LOCAL CHARGE IN KAO）、海運費改美金');
  await kindPick('整櫃（FCL）');
  await line('吊櫃費').waitFor();
  ok(await line('.+').count() === 5, '整櫃範本 5 項：吊櫃費、換單費、LSS、報關費、拖櫃費');
  ok((await page.getByLabel('費率表標題').inputValue()) === 'LOCAL CHARGE IN KAO', '費率表標題「LOCAL CHARGE IN KAO」');
  ok((await page.getByRole('radiogroup', { name: '幣別', exact: true }).getByRole('radio', { name: 'USD 美元' }).getAttribute('aria-checked')) === 'true', '海運費幣別自動換成美金');
  await previewHas("1.吊櫃費：NTD 6,300/20'");
  const p1 = await preview().innerText();
  ok(p1.includes("NTD 8,800/HQ") && p1.includes('2.換單費：NTD 2,500/BL') && p1.includes("3.LSS：NTD 1,200/20'") && p1.includes('4.報關費：NTD 2,200/BL') && p1.includes("5.拖櫃費：NTD 6,000/20'"),
    "預覽「備註說明」列出整櫃費率：吊櫃費 NTD 6,300/20' NTD 8,800/HQ…");
  ok(p1.includes('起運港') && p1.includes('目的港') && p1.includes('船公司') && p1.includes('結關日') && p1.includes('航程'), '整櫃表格：起運港、目的港、海運費、船公司、結關日、航程');

  console.log('3. 海運費：各櫃型的價格、船公司、結關日、航程（按鈕）');
  await page.getByLabel("20' 海運費").fill('650');
  await page.getByLabel("40' 海運費").fill('1300');
  await page.getByLabel("40'HQ 海運費").fill('1300');
  await page.getByRole('group', { name: '常用船公司' }).getByRole('button', { name: '長榮' }).click();
  await page.getByRole('group', { name: '結關日（星期）' }).getByRole('button', { name: '週五' }).click();
  await page.getByRole('group', { name: '航程天數' }).getByRole('button', { name: '9 天' }).click();
  await page.getByRole('group', { name: '常用 Remark' }).getByRole('button', { name: '直航' }).click();
  await previewHas('1,300');
  const p2 = await preview().innerText();
  ok(['650', '1,300', '長榮', '週五', '9 天', '直航', "40'HQ"].every((t) => p2.includes(t)), '預覽表格：20\' 650、40\' 1,300、40\'HQ 1,300、長榮、週五、9 天、直航');
  ok((await total()).includes('0.00') && await page.getByText('只報每櫃價格；填櫃數才會算總金額').count() === 1, '沒填櫃數＝只報費率，總金額 0、有說明');
  ok(!(await preview().innerText()).includes('報價總金額'), '只報費率時，報價單不印總金額');

  console.log('4. 費率表：改數字、點名稱加入／拿掉、自己填、At cost、第二個價格、說明');
  await line('換單費').getByLabel('費用金額').fill('2600');
  await previewHas('2.換單費：NTD 2,600/BL');
  ok(true, '直接改數字：換單費 2,500 → 2,600，預覽同步');
  await nameChips().getByRole('button', { name: '拖櫃費' }).click();
  await previewLacks('拖櫃費');
  ok(await line('拖櫃費').count() === 0, '再點一次「拖櫃費」就拿掉');
  await nameChips().getByRole('button', { name: '文件費' }).click();
  const doc = line('文件費');
  await doc.getByLabel('費用金額').fill('1500');
  await doc.getByRole('button', { name: 'BL', exact: true }).click();
  await previewHas('5.文件費：NTD 1,500/BL');
  ok(true, '點「文件費」加入，填 1500、按單位「BL」');
  await doc.getByRole('radiogroup', { name: '費用幣別' }).getByRole('radio', { name: 'USD' }).click();
  await previewHas('5.文件費：USD 1,500/BL');
  await doc.getByRole('radiogroup', { name: '費用幣別' }).getByRole('radio', { name: 'NTD' }).click();
  ok(true, '每一項可以換幣別（NTD／USD／RMB）');
  await btn('自己填一項').click();
  const custom = page.getByRole('group', { name: /^費用 6$/ });
  await custom.getByLabel('費用名稱').fill('保險費');
  await line('保險費').getByRole('button', { name: '說明', exact: true }).click();
  await line('保險費').getByLabel('費用說明').fill('報關金額 × 1.1 × 0.001（基本費 NTD 400）');
  await previewHas('6.保險費：報關金額 × 1.1 × 0.001（基本費 NTD 400）');
  ok(true, '「自己填一項」：保險費，只寫說明');
  await nameChips().getByRole('button', { name: '其他費用' }).click();
  await previewHas('7.其他費用：At cost');
  ok((await line('其他費用').getByRole('button', { name: 'At cost' }).getAttribute('aria-pressed')) === 'true', '點「其他費用」直接是 At cost（範本裡就是）');
  await line('其他費用').getByRole('button', { name: 'At cost' }).click();
  await line('其他費用').getByLabel('費用金額').fill('300');
  await line('其他費用').getByRole('button', { name: '票', exact: true }).click();
  await previewHas('7.其他費用：NTD 300/票');
  await line('其他費用').getByRole('button', { name: 'At cost' }).click();
  await previewHas('7.其他費用：At cost');
  ok(true, 'At cost 可以關掉改填金額（NTD 300/票），再按一次回到 At cost');
  const rep = line('報關費');
  await rep.getByLabel('費用金額').fill('2500');
  await rep.getByRole('button', { name: '第一櫃' }).click();
  await rep.getByRole('button', { name: '第二個價格' }).click();
  await rep.getByRole('textbox', { name: '第二個價格' }).fill('600');
  await rep.getByRole('button', { name: '櫃', exact: true }).click();
  await previewHas('4.報關費：NTD 2,500/第一櫃');
  ok((await preview().innerText()).includes('NTD 600/櫃'), '第二個價格：報關費 NTD 2,500/第一櫃、NTD 600/櫃');
  await shot('fcl-rates');

  console.log('5. 常用條款按鈕、櫃數');
  await page.getByRole('group', { name: '常用條款' }).getByRole('button', { name: /營業稅 5%/ }).click();
  await previewHas('★ 以上報價營業稅 5% 需外加。');
  await page.getByRole('group', { name: '常用條款' }).getByRole('button', { name: /依實際數量計收/ }).click();
  ok((await input('報價條款').inputValue()).includes('以上費用依實際數量計收。'), '點常用條款加進「報價條款」，預覽每行加 ★');
  await page.getByRole('group', { name: '常用條款' }).getByRole('button', { name: /依實際數量計收/ }).click();
  ok(!(await input('報價條款').inputValue()).includes('以上費用依實際數量計收'), '再點一次拿掉');
  await page.getByLabel("40'HQ 多一櫃").click();
  await page.getByLabel("40'HQ 多一櫃").click();
  await previewHas('報價總金額');
  ok((await total()).includes('2,600.00'), "40'HQ × 2 櫃：總金額 USD 2,600（1,300 × 2）");
  ok((await preview().innerText()).includes("櫃數：40'HQ × 2"), '預覽寫出櫃數');

  console.log('6. 把這些費用存成整櫃範本（管理者）');
  await btn('把這些費用存成整櫃範本').click();
  await page.getByRole('status').filter({ hasText: '已存成整櫃範本' }).waitFor();
  const tpl = psql(`select value->'fcl'->>'title' || '|' || jsonb_array_length(value->'fcl'->'lines') || '|' || ((value->'fcl'->'lines')::text like '%文件費%')::text from system_settings where key = 'quote_kinds'`);
  ok(tpl === 'LOCAL CHARGE IN KAO|7|true', '整櫃範本存進系統設定（7 項，含文件費），下次切到整櫃就帶入');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('fcl-form');

  console.log('7. 存檔：伺服器重算海運費、列印');
  await btn('建立報價單').click();
  await page.waitForURL(/\/quotations\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const qid = page.url().split('/').pop();
  const row = psql(`select quote_kind || '|' || pricing_method || '|' || unit_price || '|' || total_amount || '|' || currency || '|' || jsonb_array_length(rate_lines) || '|' || (freight_detail->>'carrier') || '|' || (freight_detail->>'charge_title') from quotation_versions where quotation_id = '${qid}'`);
  ok(row === 'fcl|fixed|2600.0000|2600.00|USD|7|長榮|LOCAL CHARGE IN KAO', `存檔：整櫃、海運費 2,600（伺服器用櫃型 × 櫃數重算）、費率表 7 項（${row}）`);
  ok(style(qid, 'layout') === 'freight', '版型：運費報價單');
  const pr = await ctx.newPage();
  await pr.goto(`${BASE}/print/quotation/${qid}?mode=customer`);
  const printed = await pr.locator('body').innerText();
  ok(["40'HQ", 'LOCAL CHARGE IN KAO:', "1.吊櫃費：NTD 6,300/20'", '2.換單費：NTD 2,600/BL', '7.其他費用：At cost', '★ 以上報價營業稅 5% 需外加。', 'USD 2,600.00'].every((t) => printed.includes(t)),
    '列印／PDF：櫃型運費、LOCAL CHARGE、At cost、★ 條款、總金額');
  ok(!/范范|小小|成本|毛利/.test(printed), '客戶版沒有廠商與成本');
  await pr.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-fcl-print.png`), fullPage: true });
  const xl = await ctx.request.get(`${BASE}/api/export/quotation/${qid}`);
  ok(xl.status() === 200 && (xl.headers()['content-type'] ?? '').includes('spreadsheet'), 'Excel 也可以下載');
  await pr.close();

  console.log('8. 修改報價：類型、櫃型價格、費率表都帶回來；一般版型也看得到');
  await page.goto(`${BASE}/quotations/${qid}/revise`);
  await page.getByRole('radiogroup', { name: '報價類型' }).waitFor();
  ok(await kindIs('整櫃（FCL）') && (await page.getByLabel("40' 海運費").inputValue()) === '1300' && (await page.getByLabel("40'HQ 櫃數").inputValue()) === '2'
    && await line('.+').count() === 7 && (await page.getByRole('textbox', { name: '船公司', exact: true }).inputValue()) === '長榮', '修改時：整櫃、40\' 1300、40\'HQ 兩櫃、7 項費率、長榮都在');
  await page.getByRole('radiogroup', { name: '報價單版型' }).getByRole('radio', { name: '一般' }).click();
  await previewHas("海運費 40'HQ");
  ok((await preview().innerText()).includes('LOCAL CHARGE IN KAO'), '一般版型：每種櫃型一列，下面列 LOCAL CHARGE');
  await page.getByRole('radiogroup', { name: '報價單版型' }).getByRole('radio', { name: '運費報價單（表格）' }).click();

  console.log('9. 散貨：帶入散貨範本，海運費每 CBM');
  await page.goto(`${BASE}/quotations/new?inquiry=${inquiryId('紙箱')}`);
  await page.getByRole('radiogroup', { name: '報價類型' }).waitFor();
  await kindPick('散貨（LCL）');
  await line('併櫃費').waitFor();
  ok(await line('.+').count() === 6 && (await page.getByLabel('費率表標題').inputValue()) === 'LOCAL CHARGE', '散貨範本 6 項，標題 LOCAL CHARGE');
  ok((await page.getByRole('radiogroup', { name: '計費方式' }).getByRole('radio', { name: '依材積(CBM)' }).getAttribute('aria-checked')) === 'true'
    && (await input('銷售單價').inputValue()) === '', '海運費改成依材積（每 CBM），原本每公斤的單價清掉');
  await previewHas('1.併櫃費：NTD 480/CBM');
  const p9 = await preview().innerText();
  ok(['2.換單費：NTD 2,950/BL', '3.LSS：NTD 100/CBM', '4.報關費：NTD 2,200/BL', '5.卡車費：NTD 4,500/五板', '6.其他費用：At cost', '海運費（USD）'].every((t) => p9.includes(t)),
    '散貨費率：併櫃費 480/CBM、換單費 2950/BL、LSS 100/CBM、報關費 2200/BL、卡車費 4500/五板、其他費用 At cost');
  await input('銷售單價').fill('35');
  await previewHas('35.00 / CBM');
  await shot('lcl-form');

  console.log('10. 回到小三通：沒改過的範本拿掉、換回台幣');
  await kindPick('小三通');
  await previewLacks('LOCAL CHARGE');
  ok(await line('.+').count() === 0 && (await page.getByRole('radiogroup', { name: '幣別', exact: true }).getByRole('radio', { name: 'TWD 台幣' }).getAttribute('aria-checked')) === 'true',
    '費率表沒改過就拿掉、幣別換回台幣');
  ok(await page.getByRole('button', { name: '列費率表' }).isVisible(), '回到小三通：費率表又收起來');
  await kindPick('整櫃（FCL）');
  await line('文件費').waitFor();
  ok(await line('.+').count() === 7, '切到整櫃：帶入剛剛存的整櫃範本（7 項，含文件費）');

  console.log('11. 沿用這位客戶上次的報價：整櫃的類型、價格、費率一起帶入');
  await kindPick('小三通');
  const last = page.getByRole('button', { name: /布料・USD 2,600/ });
  await last.click();
  ok(await kindIs('整櫃（FCL）') && (await page.getByLabel("20' 海運費").inputValue()) === '650' && (await page.getByLabel("40'HQ 櫃數").inputValue()) === ''
    && await line('.+').count() === 7, '沿用上次報價：整櫃、20\' 650、費率 7 項（櫃數不帶，用這次的）');

  console.log('12. 手機：費率表可以操作、畫面不會超出');
  const phone = await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-TW', timezoneId: 'Asia/Taipei', storageState: await ctx.storageState() });
  const mp = await phone.newPage();
  await mp.goto(`${BASE}/quotations/new?inquiry=${inquiryId('玻璃瓶')}`);
  await mp.getByRole('radiogroup', { name: '報價類型' }).getByRole('radio', { name: '散貨（LCL）' }).click();
  await mp.getByRole('group', { name: /^費用 \d+：併櫃費$/ }).getByLabel('費用金額').fill('500');
  await mp.getByRole('group', { name: /^費用 \d+：併櫃費$/ }).scrollIntoViewIfNeeded();
  const wide = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(wide <= 1, `手機上散貨費率表可以改數字，畫面沒有左右超出（${wide}px）`);
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-rates.png`) });
  await mp.getByRole('button', { name: '預覽報價單' }).click();
  await mp.getByRole('dialog').getByText('1.併櫃費：NTD 500/CBM').waitFor();
  ok(true, '手機按「預覽」看得到改過的費率');
  await mp.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-phone-preview.png`) });
  await phone.close();

  console.log('13. 只報每櫃價格（沒填櫃數）的整櫃報價：不能直接轉成交');
  await page.goto(`${BASE}/quotations/${qid}/revise`);
  await page.getByLabel("40'HQ 櫃數").fill('');
  await btn('另存新版本').click();
  await page.waitForURL(/\/quotations\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  ok(psql(`select total_amount from quotation_versions where quotation_id = '${qid}' and version_no = 2`) === '0.00', '另存 v2：沒填櫃數，總金額 0（只報每櫃價格）');
  await btn('一鍵轉為成交案件').click();
  const cv = page.getByRole('dialog');
  await cv.getByRole('radiogroup', { name: '採用的報價版本', exact: true }).getByRole('radio', { name: 'v2（最新）' }).click();
  await cv.getByRole('radiogroup', { name: '合作廠商', exact: true }).getByRole('radio').first().click();
  await btn('確認成交', cv).click();
  await cv.getByText('只報每櫃價格、沒有總金額').waitFor();
  ok(psql(`select count(*) from orders where quotation_id = '${qid}'`) === '0', '沒有總金額的整櫃報價不能轉成交，會提示先填櫃數');
  await page.keyboard.press('Escape');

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
