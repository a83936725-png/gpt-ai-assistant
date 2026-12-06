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
  if (newPin) {
    // 臨時 PIN：整個畫面只有改 PIN，沒有選單；伺服器也只准改 PIN
    await page.waitForSelector('[data-form=pin] #pn-1');
    ok(await page.locator('#nav').isHidden(), `${name} 改 PIN 前看不到選單`);
    const blocked = await page.evaluate(async () => (await fetch('api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('restaurant-os-live-token')}` }, body: JSON.stringify({ type: 'clockIn' }) })).json());
    ok(blocked.code === 'pin_temp', `${name} 改 PIN 前伺服器擋下打卡`);
    await page.fill('#pn-1', newPin);
    await page.fill('#pn-2', newPin);
    ok(await act(page, '[data-form=pin] button[type=submit]') === 200, `${name} 改 PIN`);
  }
  await page.waitForSelector('#nav a');
  ok(await page.locator('#modal').isHidden(), `${name} 登入後沒有對話框`);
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
  ok(!(await owner.locator('.banner').count()) || !/單機模式/.test(await owner.locator('.banner').first().innerText()), '有伺服器時不是單機模式');
  await shot(owner, '01-setup');
  await owner.fill('#su-store', '日日麵飯館 信義店');
  await owner.fill('#su-name', '林老闆');
  // 4 位數的 PIN 網頁先擋下來
  await owner.fill('#su-pin', '5678');
  await owner.fill('#su-pin2', '5678');
  await owner.locator('[data-form=setup] button[type=submit]').click();
  await owner.waitForTimeout(150);
  ok(/6–8 位數字/.test(await toast(owner)) && (await owner.locator('[data-form=setup]').count()) === 1, '開通時 4 位數 PIN 被擋下');
  await owner.fill('#su-pin', '567890');
  await owner.fill('#su-pin2', '567890');
  await owner.locator('[data-form=setup] button[type=submit]').click();
  await owner.waitForSelector('#nav a');
  ok((await owner.locator('#nav a').count()) === 7, '老闆有 7 個功能（數字地圖在報表裡）');
  ok(/林老闆・老闆/.test(await owner.locator('#who').innerText()), '右上角是老闆');
  // 範例員工的臨時 PIN：每人一組隨機 6 位數，只顯示這一次
  await owner.waitForSelector('#modal #temp-pins');
  const pins = Object.fromEntries(await owner.locator('#modal [data-pin]').evaluateAll((els) => els.map((el) => [el.dataset.pin, el.textContent])));
  ok(Object.keys(pins).length === 8 && Object.values(pins).every((p) => /^\d{6}$/.test(p)), '開通後顯示 8 組臨時 PIN');
  await shot(owner, '01b-temp-pins');
  await owner.locator('#modal [data-act=close]').click();

  // 員工（手機）：第一次登入要改 PIN → 打卡 → 勾任務 → 請假
  await login(mei, url, '王小美', pins['王小美'], '246813');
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
  await login(mgr, url, '陳怡君', pins['陳怡君'], '135792');
  ok((await mgr.locator('#nav a').count()) === 7, '店長有 7 個功能');
  ok(/請假/.test(await mgr.locator('main').innerText()), '店長首頁看到請假待處理');
  // 公告併在通知裡：店長從通知發布
  await mgr.locator('.bell').click();
  await mgr.locator('#modal [data-act=noteNew]').click();
  await mgr.fill('#nt-title', '週末加推酸辣湯餃');
  await mgr.fill('#nt-body', '週六日備料多準備 20 份');
  ok(await act(mgr, '[data-act=noteSend]') === 200, '店長從通知發布公告');
  await mgr.locator('.bell').click();
  ok(/週末加推酸辣湯餃/.test(await mgr.locator('#modal').innerText()), '通知裡看得到公告與已讀人數');
  await shot(mgr, '03b-manager-inbox-tablet');
  await mgr.locator('#modal [data-act=close]').last().click();
  await mgr.goto(`${url}#schedule`);
  await mgr.waitForSelector('[data-act=leave]');
  ok(await act(mgr, '[data-act=leave][data-ok="1"]') === 200, '店長核准請假');
  await mgr.locator('[data-act=week][data-w="1"]').click();
  ok(await act(mgr, '[data-act=auto]') === 200, 'AI 排下週');
  ok((await mgr.locator('.shift.draft').count()) > 10, '下週有草稿班');
  ok(await act(mgr, '[data-act=publish]') === 200, '發布下週班表');
  ok((await mgr.locator('.shift.draft').count()) === 0, '發布後沒有草稿');
  // 跨過午夜的班：下班選單有「隔天 02:00」，存成 22:00–02:00
  await mgr.locator('main .shift[data-act=shift]').first().click();
  await mgr.waitForSelector('#modal #sh-e');
  ok(/隔天 02:00/.test(await mgr.locator('#modal #sh-e').innerText()), '下班時間可以選到隔天');
  await mgr.selectOption('#sh-s', '1320');
  await mgr.selectOption('#sh-e', '1560');
  ok(await act(mgr, '#modal [data-act=shiftSave]') === 200, '排一個 22:00–02:00 的班');
  ok(await mgr.locator('main .shift', { hasText: '22:00–02:00' }).count() === 1, '班表上看到 22:00–02:00');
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
  ok(!(await mgr.locator('main [data-count]').count()), '庫存頁不再重複列一次盤點表');
  await mgr.locator('[data-act=countOpen]').click();
  await mgr.locator('#modal [data-count]').first().fill('9');
  ok(await act(mgr, '[data-act=count]') === 200, '盤點（對話框）');
  // 照建議叫貨：一次送出，伺服器版也一樣
  await mgr.locator('main [data-act=orderOpen]').click();
  await mgr.waitForSelector('#modal [data-oa]');
  ok(await mgr.locator('#modal [data-oa]:checked').count() > 0, '照建議叫貨：預設全部勾選');
  ok(await act(mgr, '#modal [data-act=orderAllSend]') === 200, '照建議叫貨送出');
  ok(/已送出 \d+ 張叫貨單/.test(await toast(mgr)), '照建議叫貨：提示送出幾張');
  ok(!(await mgr.locator('main [data-act=orderOpen]').count()), '叫完就沒有建議了');
  await mgr.goto(`${url}#today`);
  await mgr.waitForSelector('#flow li');
  ok(await mgr.locator('#flow li').count() >= 5, '店長今天的流程');
  ok(await mgr.locator('#flow li:has(b:has-text("打烊三步")) .pt').count() === 3, '流程裡有打烊三步');
  await mgr.goto(`${url}#stock`);
  await mgr.waitForSelector('[data-act=countOpen]');
  await shot(mgr, '04b-manager-stock-tablet');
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
  await mgr.fill('#sf-pin', '147036');
  ok(await act(mgr, '[data-act=staffSave]') === 200, '店長新增員工');
  // 換日時間：預設凌晨 4:00，可以改
  await mgr.goto(`${url}#settings`);
  await mgr.waitForSelector('#set-day');
  ok(await mgr.locator('#set-day').inputValue() === '240', '換日時間預設 04:00');
  await mgr.selectOption('#set-day', '300');
  ok(await act(mgr, '[data-act=settings]') === 200, '改成 05:00 換日');
  ok(await mgr.evaluate(() => window.OS.live.cut === 300 && window.OS.lD.now.cut === 300), '畫面的時鐘照新的換日時間');
  await mgr.selectOption('#set-day', '240');
  ok(await act(mgr, '[data-act=settings]') === 200, '改回 04:00 換日');

  // 員工：重新整理後看到請假核准通知、下週班表
  await mei.goto(`${url}#today`);
  await mei.reload();
  await mei.waitForSelector('#nav a');
  ok(/週末加推酸辣湯餃/.test(await mei.locator('main').innerText()), '員工今天頁看到新公告');
  ok(await act(mei, 'main [data-act=readNote]') === 200, '員工按已讀');
  ok(!/新公告/.test(await mei.locator('main').innerText()), '已讀後今天頁不再顯示公告');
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
  await owner.waitForSelector('.chain .node');
  ok(/48,200/.test(await owner.locator('main').innerText()), '老闆看到日結營收');
  await shot(owner, '07-owner-sales');
  await owner.goto(`${url}#team`);
  ok(/新同事/.test(await owner.locator('main').innerText()), '老闆看到店長新增的員工');
  ok(!(await mei.evaluate(() => Object.values(window.OS.lD.v.staff || []).some((s) => s.pin))), '員工端沒有任何 PIN');
  ok(await mei.evaluate(() => window.OS.lD.inv.length > 0 && window.OS.lD.inv.every((i) => i.cost === 0)), '員工端食材單價都是 0');
  for (const v of ['today', 'schedule', 'stock', 'sop']) {
    await mei.goto(`${url}#${v}`);
    await mei.waitForSelector('#nav a');
    const text = await mei.locator('main').innerText();
    ok(!/NaN|undefined|Infinity/.test(text), `員工 ${v} 頁沒有 NaN／undefined`);
    ok(!/NT\$/.test(v === 'schedule' ? text.replace(/預估 NT\$[\d,]+/g, '') : text), `員工 ${v} 頁沒有金額`);
  }
  ok(await mei.evaluate(() => !(window.OS.lD.month && window.OS.lD.month.rev)), '員工端看不到營收');
  await owner.goto(`${url}#today`);
  await shot(owner, '08-owner-today');

  // 數字說明：每張數字卡都能點開；說明裡相連的數字可以一路點下去再回上一個
  const openWhy = async (page, loc, label) => {
    await loc.click();
    await page.waitForSelector('#modal .why');
    const t = await page.locator('#modal').innerText();
    ok(/怎麼算/.test(t) && /從這些數字來/.test(t) && /會影響這些數字/.test(t), `${label} 有怎麼算、來源、影響`);
    await page.locator('#modal [data-act=close]').last().click();
    ok(await page.locator('#modal').isHidden(), `${label} 說明可以關閉`);
  };
  for (const v of ['today', 'schedule', 'stock']) {
    await owner.goto(`${url}#${v}`);
    await owner.waitForSelector('main .kpis');
    const cards = owner.locator('main button.kpi');
    const n = await cards.count();
    ok(n >= 2, `${v} 頁的數字卡可以點（${n} 張）`);
    for (let k = 0; k < n; k += 1) await openWhy(owner, cards.nth(k), `${v} 第 ${k + 1} 張數字卡`);
  }
  await owner.goto(`${url}#today`);
  await owner.locator('main button.kpi[data-k=fc]').click();
  await owner.waitForSelector('#modal .why');
  await shot(owner, '09-owner-why-forecast');
  await owner.locator('#modal .links > div:nth-child(2) .lk').first().click();
  ok((await owner.locator('#modal [data-act=whyBack]').count()) === 1, '點相連的數字後有「上一個」');
  await owner.locator('#modal [data-act=whyBack]').click();
  ok(/預估單量/.test(await owner.locator('#modal h2').innerText()), '「上一個」回到原本的數字');
  await owner.locator('#modal [data-act=close]').last().click();
  await openWhy(owner, owner.locator('main button.ring'), '任務完成圓圈');
  await owner.goto(`${url}#schedule`);
  await owner.locator('.heat td button').nth(12).click();
  await owner.waitForSelector('#modal .why');
  ok(/人力/.test(await owner.locator('#modal h2').innerText()), '熱圖每格都能看怎麼算');
  await owner.locator('#modal [data-act=close]').last().click();
  // 數字地圖（在報表裡）：四條鏈，每個點都能點開；舊的 #map 連結也會到報表
  await owner.goto(`${url}#map`);
  await owner.waitForSelector('#dc-date');
  await owner.waitForSelector('.chain .node');
  const nodes = owner.locator('.chain .node');
  const nn = await nodes.count();
  ok(nn >= 18, `老闆的數字地圖有 ${nn} 個點`);
  await shot(owner, '10-owner-map');
  for (let k = 0; k < nn; k += 1) await openWhy(owner, nodes.nth(k), `數字地圖第 ${k + 1} 點`);
  // 頁尾：寫出最後一次「成功」同步的時間；同步失敗時標示離線，恢復後拿掉
  await owner.goto(`${url}#today`);
  await owner.waitForSelector('main #foot');
  ok(/最後同步 \d\d:\d\d/.test(await owner.locator('#foot').innerText()), '頁尾寫出最後同步時間');
  ok(!(await owner.locator('#foot .off').count()), '連得上時頁尾沒有離線標示');
  await owner.route(/\/api\/state$/, (r) => r.abort());
  await owner.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await owner.waitForSelector('#foot .off');
  ok(/離線/.test(await owner.locator('#foot').innerText()) && /最後同步 \d\d:\d\d/.test(await owner.locator('#foot').innerText()), '同步失敗時頁尾標示離線，仍寫出最後成功同步的時間');
  await shot(owner, '08b-owner-offline-foot');
  await owner.unroute(/\/api\/state$/);
  await owner.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await owner.waitForSelector('#foot .off', { state: 'detached' });

  // 員工：沒有報表；預估和老闆看到的一樣
  await mei.goto(`${url}#sales`);
  await mei.waitForSelector('#nav a');
  ok(!(await mei.locator('.chain .node').count()) && !(await mei.locator('#dc-date').count()), '員工打不開報表與數字地圖');
  ok((await mei.evaluate(() => window.OS.lD.fc.n)) === (await owner.evaluate(() => window.OS.lD.fc.n)), '員工和老闆看到同一個今日預估');
  await shot(mei, '11-staff-today-phone');
  await mei.goto(`${url}#today`);
  await mei.locator('main button.kpi[data-k=fc]').click();
  await mei.waitForSelector('#modal .why');
  ok(!/NT\$/.test(await mei.locator('#modal').innerText()), '員工的數字說明沒有金額');
  await shot(mei, '12-staff-why-phone');
  await mei.locator('#modal [data-act=close]').last().click();

  // 登出 → 伺服器把這個 token 記成已登出 → 回到選人畫面；舊的 token 拿去用也沒用
  const meiTok = await mei.evaluate(() => localStorage.getItem('restaurant-os-live-token'));
  await mei.locator('[data-act=account]').click();
  ok(await mei.locator('#modal [data-act=logoutAll]').count() === 1, '帳號視窗有「登出所有裝置」');
  const out = mei.waitForResponse((r) => /\/api\/logout$/.test(r.url()));
  await mei.locator('#modal [data-act=logout]').click();
  ok((await out).status() === 200, '登出有通知伺服器');
  await mei.waitForSelector('[data-act=pick]');
  ok((await mei.locator('[data-act=pick]').count()) === 10, '登入名單有 10 人');
  ok(!(await mei.evaluate(() => localStorage.getItem('restaurant-os-live-token'))), '登出後手機上沒有 token');
  const reuse = await mei.evaluate(async (t) => (await fetch('api/state', { headers: { Authorization: `Bearer ${t}` } })).status, meiTok);
  ok(reuse === 401, '登出後舊的 token 不能再用');
  // 沒網路時登出：先清掉這台的登入，連上伺服器後再把 token 作廢
  await login(mei, url, '王小美', '246813');
  const offTok = await mei.evaluate(() => localStorage.getItem('restaurant-os-live-token'));
  await meiCtx.setOffline(true);
  await mei.locator('[data-act=account]').click();
  await mei.locator('#modal [data-act=logout]').click();
  await mei.waitForSelector('[data-act=pick]');
  ok(await mei.evaluate(() => !localStorage.getItem('restaurant-os-live-token') && !!localStorage.getItem('restaurant-os-live-revoke')), '沒網路時登出：清掉登入、記下待作廢的 token');
  await meiCtx.setOffline(false);
  await mei.reload();
  await mei.waitForSelector('[data-act=pick]');
  await mei.waitForFunction(() => !localStorage.getItem('restaurant-os-live-revoke'), null, { timeout: 5000 }).catch(() => {});
  ok(await mei.evaluate(() => !localStorage.getItem('restaurant-os-live-revoke')), '連上後送出作廢');
  ok(await mei.evaluate(async (t) => (await fetch('api/state', { headers: { Authorization: `Bearer ${t}` } })).status, offTok) === 401, '沒網路時登出的 token，連上後也不能再用');

  // 伺服器沒接資料庫：不改用單機模式（資料只會存在這支手機），紅色提醒寫出要接的專案、環境和目前的部署，可以重試
  const ndCtx = await browser.newContext({ ...devices['iPhone 13'] });
  await ndCtx.route(/\/restaurant-os\/api\/config/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'no_database', seen: [], project: 'shop.example.app', env: 'production', deployment: 'AbCd1234' }) }));
  const nd = await ndCtx.newPage();
  await nd.goto(url);
  await nd.waitForSelector('[data-act=retry]');
  const ndBanner = await nd.locator('.banner.bad').first().innerText();
  ok(/shop\.example\.app/.test(ndBanner) && /Production/.test(ndBanner) && /AbCd1234/.test(ndBanner), '沒接資料庫時提醒寫出專案、環境和部署');
  ok(!(await nd.locator('[data-form=setup]').count()) && !/單機模式/.test(await nd.locator('body').innerText()), '沒接資料庫時不改用單機模式、不出現開通表單');
  await shot(nd, '13-no-database-phone');
  await ndCtx.close();

  // 伺服器出錯（500）或連不上：不改用單機模式，顯示「連不上伺服器」和重試；按重試連上後回到登入名單
  const dnCtx = await browser.newContext({ ...devices['iPhone 13'] });
  let down = 'error';
  await dnCtx.route(/\/restaurant-os\/api\/config/, (r) => {
    if (down === 'error') return r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' });
    if (down === 'abort') return r.abort();
    return r.continue();
  });
  const dn = await dnCtx.newPage();
  dn.on('pageerror', (e) => errors.push(`連不上: ${e.message}`));
  await dn.goto(url);
  await dn.waitForSelector('[data-act=retry]');
  ok(/連不上伺服器/.test(await dn.locator('main').innerText()), '伺服器 500：顯示連不上伺服器');
  ok(!(await dn.locator('[data-form=setup]').count()) && !(await dn.locator('[data-act=pick]').count()) && !/單機模式/.test(await dn.locator('body').innerText()), '伺服器 500：不改用單機模式');
  await shot(dn, '15-server-down-phone');
  down = 'abort';
  await dn.reload();
  await dn.waitForSelector('[data-act=retry]');
  ok(/連不上伺服器/.test(await dn.locator('main').innerText()) && !(await dn.locator('[data-form=setup]').count()), '連不上（網路斷線）：顯示連不上伺服器');
  down = 'ok';
  await dn.locator('[data-act=retry]').click();
  await dn.waitForSelector('[data-act=pick]');
  ok((await dn.locator('[data-act=pick]').count()) === 10, '按重試、連上之後回到登入名單');
  // 明確加 ?local=1 才用單機模式
  await dn.goto(`${url}?local=1`);
  await dn.waitForSelector('[data-form=setup]');
  ok(/單機模式/.test(await dn.locator('body').innerText()), '?local=1 才是單機模式');
  await dnCtx.close();

  // 正式主機沒設定開通碼：不出現開通表單，紅色提醒寫出要加的 Vercel 環境變數和專案
  const nkCtx = await browser.newContext({ ...devices['iPhone 13'] });
  await nkCtx.route(/\/restaurant-os\/api\/config/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, ready: false, staff: [], persistent: true, needKey: true, noKey: true, project: 'shop.example.app', env: 'production', deployment: 'AbCd1234' }) }));
  const nk = await nkCtx.newPage();
  await nk.goto(url);
  await nk.waitForSelector('[data-act=retry]');
  const nkBanner = await nk.locator('.banner.bad').first().innerText();
  ok(/RESTAURANT_SETUP_KEY/.test(nkBanner) && /shop\.example\.app/.test(nkBanner) && /Production/.test(nkBanner), '沒設定開通碼時提醒寫出要加的環境變數和專案');
  ok(!(await nk.locator('[data-form=setup]').count()), '沒設定開通碼時沒有開通表單');
  await shot(nk, '14-no-setup-key-phone');
  await nkCtx.close();

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('live ok');
})().catch((e) => { console.error(e); process.exit(1); });
