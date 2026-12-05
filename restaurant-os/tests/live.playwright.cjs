// 正式營運版（index.html）端到端：真的起一個伺服器，老闆、店長、員工各用自己的瀏覽器（手機／平板／電腦）登入，
// 資料互通：員工請假 → 店長核准 → 員工收到通知；店長排班發布 → 員工看得到；叫貨、驗收、盤點、日結 → 老闆看得到。
// 執行：node restaurant-os/tests/live.playwright.cjs [截圖資料夾]
const path = require('path');
const { chromium, devices } = require('playwright');

const shots = process.argv[2];
const errors = [];
const ok = (cond, msg) => { if (!cond) errors.push(`斷言失敗：${msg}`); };

async function startServer() {
  const express = require('express');
  const root = path.join(__dirname, '..', '..');
  const { createRestaurantRouter } = await import(path.join(root, 'restaurant-api', 'index.js'));
  const { MemoryStore } = await import(path.join(root, 'mom-api', 'store.js'));
  const app = express();
  app.use('/restaurant-os/api', createRestaurantRouter({ store: new MemoryStore(), env: { NODE_ENV: 'test' } }));
  app.use('/restaurant-os', express.static(path.join(root, 'restaurant-os')));
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}

function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_|status of 40[13]/.test(m.text())) errors.push(`${who}: ${m.text()}`);
  });
}
// 按下按鈕，等伺服器存好、畫面更新
async function act(page, selector) {
  const done = page.waitForResponse((r) => /\/api\/action$/.test(r.url()));
  await page.locator(selector).first().click();
  const r = await done;
  await page.waitForTimeout(80);
  return r.status();
}
const toast = (page) => page.locator('#toast').innerText();
async function login(page, url, name, pin, newPin) {
  await page.goto(url);
  await page.locator('[data-act=pick]', { hasText: name }).click();
  await page.fill('#pin', pin);
  await page.locator('[data-form=login] button[type=submit]').click();
  await page.waitForSelector('#nav a');
  if (newPin) {
    await page.waitForSelector('#pn-1');
    await page.fill('#pn-1', newPin);
    await page.fill('#pn-2', newPin);
    ok(await act(page, '[data-act=pinSave]') === 200, `${name} 改 PIN`);
    ok(await page.locator('#modal').isHidden(), `${name} 改完 PIN 對話框關閉`);
  }
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

(async () => {
  const server = await startServer();
  const url = `http://127.0.0.1:${server.address().port}/restaurant-os/index.html`;
  const browser = await chromium.launch();
  const ownerCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const meiCtx = await browser.newContext({ ...devices['iPhone 13'] });
  const mgrCtx = await browser.newContext({ ...devices['iPad Mini'] });
  const owner = await ownerCtx.newPage();
  const mei = await meiCtx.newPage();
  const mgr = await mgrCtx.newPage();
  watch(owner, '老闆'); watch(mei, '員工'); watch(mgr, '店長');

  // 老闆：開通門市（含範例員工）
  await owner.goto(url);
  await owner.waitForSelector('[data-form=setup]');
  ok(!(await owner.locator('.banner').count()) || !/單機試用/.test(await owner.locator('.banner').first().innerText()), '有伺服器時不是單機試用');
  await shot(owner, '01-setup');
  await owner.fill('#su-store', '日日麵飯館 信義店');
  await owner.fill('#su-name', '林老闆');
  await owner.fill('#su-pin', '5678');
  await owner.fill('#su-pin2', '5678');
  await owner.locator('[data-form=setup] button[type=submit]').click();
  await owner.waitForSelector('#nav a');
  ok((await owner.locator('#nav a').count()) === 7, '老闆有 7 個功能');
  ok(/林老闆・老闆/.test(await owner.locator('#who').innerText()), '右上角是老闆');

  // 員工（手機）：第一次登入要改 PIN → 打卡 → 勾任務 → 請假
  await login(mei, url, '王小美', '1234', '2468');
  await shot(mei, '02-login-staff-phone');
  ok((await mei.locator('#nav a').count()) === 4, '員工只有 4 個功能');
  ok(await act(mei, '[data-act=clockIn]') === 200, '員工打卡上班');
  ok(/上班/.test(await toast(mei)), '打卡提示');
  ok(/下班打卡/.test(await mei.locator('.clockbtn').innerText()), '按鈕變成下班打卡');
  const firstTask = mei.locator('[data-task]').first();
  const tid = await firstTask.getAttribute('data-task');
  const tReq = mei.waitForResponse((r) => /\/api\/action$/.test(r.url()));
  await firstTask.check();
  await tReq;
  await mei.waitForTimeout(80);
  ok(await mei.locator(`[data-task="${tid}"]`).isChecked(), '任務打勾');
  await shot(mei, '03-staff-today-phone');
  await mei.goto(`${url}#schedule`);
  await mei.waitForSelector('#lv-day');
  const leaveDay = await mei.locator('#lv-day option').nth(3).getAttribute('value');
  await mei.selectOption('#lv-day', leaveDay);
  await mei.fill('#lv-why', '期末考');
  ok(await act(mei, '[data-act=leaveSend]') === 200, '員工送出請假');

  // 店長（平板）：核准請假、AI 排下週並發布、叫貨、驗收、盤點、日結
  await login(mgr, url, '陳怡君', '1234', '1357');
  ok((await mgr.locator('#nav a').count()) === 7, '店長有 7 個功能');
  ok(/請假/.test(await mgr.locator('main').innerText()), '店長首頁看到請假待處理');
  await mgr.goto(`${url}#schedule`);
  await mgr.waitForSelector('[data-act=leave]');
  ok(await act(mgr, '[data-act=leave][data-ok="1"]') === 200, '店長核准請假');
  await mgr.locator('[data-act=week][data-w="1"]').click();
  ok(await act(mgr, '[data-act=auto]') === 200, 'AI 排下週');
  ok((await mgr.locator('.shift.draft').count()) > 10, '下週有草稿班');
  ok(await act(mgr, '[data-act=publish]') === 200, '發布下週班表');
  ok((await mgr.locator('.shift.draft').count()) === 0, '發布後沒有草稿');
  await shot(mgr, '04-manager-schedule-tablet');
  await mgr.goto(`${url}#stock`);
  await mgr.waitForSelector('[data-act=order]');
  await mgr.locator('[data-act=order]').first().click();
  await mgr.waitForSelector('#po-qty');
  ok(await act(mgr, '[data-act=orderSend]') === 200, '叫貨');
  await mgr.waitForSelector('[data-act=receive]');
  await mgr.locator('[data-act=receive]').first().click();
  await mgr.waitForSelector('#rc-qty');
  ok(await act(mgr, '[data-act=receiveOk]') === 200, '驗收入庫');
  await mgr.locator('[data-count]').first().fill('9');
  ok(await act(mgr, '[data-act=count]') === 200, '盤點');
  await mgr.goto(`${url}#sales`);
  await mgr.waitForSelector('#dc-date');
  const yday = await mgr.locator('#dc-date option').nth(1).getAttribute('value');
  await mgr.selectOption('#dc-date', yday);
  await mgr.fill('#dc-rev', '48200');
  await mgr.fill('#dc-orders', '231');
  ok(await act(mgr, '[data-act=dayClose]') === 200, '日結');
  await mgr.goto(`${url}#team`);
  await mgr.waitForSelector('[data-act=staffNew]');
  await mgr.locator('[data-act=staffNew]').click();
  await mgr.fill('#sf-name', '新同事');
  await mgr.fill('#sf-title', '外場兼職');
  await mgr.selectOption('#sf-ft', '0');
  await mgr.fill('#sf-pin', '1470');
  ok(await act(mgr, '[data-act=staffSave]') === 200, '店長新增員工');

  // 員工：重新整理後看到請假核准通知、下週班表
  await mei.goto(`${url}#today`);
  await mei.reload();
  await mei.waitForSelector('#nav a');
  ok(/\d/.test(await mei.locator('.bell').innerText()), '員工有未讀通知');
  await mei.locator('.bell').click();
  await mei.waitForSelector('#modal .msg');
  ok(/核准/.test(await mei.locator('#modal').innerText()), '通知裡有請假核准');
  await shot(mei, '05-staff-inbox-phone');
  await mei.locator('#modal [data-act=close]').first().click();
  await mei.goto(`${url}#schedule`);
  await mei.locator('[data-act=week][data-w="1"]').click();
  ok((await mei.locator('.shift.me').count()) > 0, '員工看到自己下週的班');
  ok(!(await mei.locator('[data-act=auto]').count()), '員工沒有 AI 排班按鈕');
  await shot(mei, '06-staff-schedule-phone');

  // 老闆：看到日結營收、叫貨成本、新員工；員工看不到營收
  const synced = owner.waitForResponse((r) => /\/api\/state$/.test(r.url()));
  await owner.goto(`${url}#sales`); // 換頁就會同步
  await synced;
  await owner.waitForTimeout(100);
  await owner.waitForSelector('.kpi');
  ok(/48,200/.test(await owner.locator('main').innerText()), '老闆看到日結營收');
  await shot(owner, '07-owner-sales');
  await owner.goto(`${url}#team`);
  ok(/新同事/.test(await owner.locator('main').innerText()), '老闆看到店長新增的員工');
  ok(!(await mei.evaluate(() => Object.values(window.OS.lD.v.staff || []).some((s) => s.pin))), '員工端沒有任何 PIN');
  ok(await mei.evaluate(() => !(window.OS.lD.month && window.OS.lD.month.rev)), '員工端看不到營收');
  await owner.goto(`${url}#today`);
  await shot(owner, '08-owner-today');

  // 登出 → 回到選人畫面
  await mei.locator('[data-act=account]').click();
  await mei.locator('#modal [data-act=logout]').click();
  await mei.waitForSelector('[data-act=pick]');
  ok((await mei.locator('[data-act=pick]').count()) === 10, '登入名單有 10 人');

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('live ok');
})().catch((e) => { console.error(e); process.exit(1); });
