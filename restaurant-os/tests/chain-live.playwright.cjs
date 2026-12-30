// 加盟連鎖正式版（index.html＋伺服器）端到端：老闆把單店改成加盟連鎖 → 總部開加盟店、新增督導、更新 SOP →
// 加盟主和督導各用自己的裝置登入（先選總部或門市）→ 巡店、回報改善、確認結案 → 原本的員工照常登入 → 總部管理清除全部。
// 執行：node restaurant-os/tests/chain-live.playwright.cjs [截圖資料夾]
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
    if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_|status of 40[013]/.test(m.text())) errors.push(`${who}: ${m.text()}`);
  });
}
async function act(page, selector, re = /\/api\/action$/) {
  const done = page.waitForResponse((r) => re.test(r.url()));
  await page.locator(selector).first().click();
  const r = await done;
  await page.waitForTimeout(100);
  return r.status();
}
const toast = (page) => page.locator('#toast').innerText();
const go = async (page, v) => { await page.evaluate((x) => { location.hash = x; }, v); await page.waitForTimeout(250); };
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
// 連鎖登入：先選地方，再選名字、輸入 PIN；newPin 給了就處理「第一次登入要改 PIN」
async function login(page, url, place, name, pin, newPin, hqPin) {
  await page.goto(url);
  await page.locator('[data-act=pickAt]', { hasText: place }).click();
  await page.locator('[data-act=pick]', { hasText: name }).click();
  await page.fill('#pin', pin);
  await page.locator('[data-form=login] button[type=submit]').click();
  await page.waitForSelector('#nav a');
  if (newPin) {
    await page.waitForSelector('#pn-1');
    await page.fill('#pn-1', newPin);
    await page.fill('#pn-2', newPin);
    ok(await act(page, hqPin ? '[data-act=hqPinSave]' : '[data-act=pinSave]') === 200, `${name} 改 PIN`);
    ok(await page.locator('#modal').isHidden(), `${name} 改完 PIN 對話框關閉`);
  }
}

(async () => {
  const server = await startServer();
  const url = `http://127.0.0.1:${server.address().port}/restaurant-os/index.html`;
  const browser = await chromium.launch();
  const owner = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  const fr = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  const sup = await (await browser.newContext({ ...devices['iPad Mini'] })).newPage();
  const mei = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  [[owner, '老闆／總部'], [fr, '加盟主'], [sup, '督導'], [mei, '員工']].forEach(([p, w]) => { watch(p, w); p.on('dialog', (d) => (d.type() === 'prompt' ? d.accept('567800') : d.accept())); });

  // 1. 老闆開通單店（含範例員工）
  await owner.goto(url);
  await owner.fill('#su-store', '日日麵飯館 信義店');
  await owner.fill('#su-name', '林老闆');
  await owner.fill('#su-pin', '567800');
  await owner.fill('#su-pin2', '567800');
  await owner.locator('[data-form=setup] button[type=submit]').click();
  await owner.waitForSelector('#nav a');
  // 範例員工的臨時 PIN（只顯示這一次）：記下王小美的，關掉清單
  await owner.waitForSelector('#modal table');
  const meiTmp = (await owner.locator('#modal tbody tr', { hasText: '王小美' }).locator('td').nth(2).innerText()).trim();
  await owner.locator('#modal [data-act=close]').click();

  // 2. 設定 → 改成加盟連鎖（要 PIN）→ 直接到總部
  await go(owner, 'settings');
  await owner.locator('[data-act=upgradeOpen]').click();
  await owner.fill('#ug-brand', '日日麵飯館');
  await owner.fill('#ug-short', '信義店');
  await owner.fill('#ug-pin', '0000');
  ok(await act(owner, '[data-act=upgradeSend]', /\/api\/upgrade$/) === 403, '升級 PIN 錯要擋');
  ok(/PIN 不對/.test(await toast(owner)), `升級 PIN 錯的提示：${await toast(owner)}`);
  await owner.fill('#ug-pin', '567800');
  ok(await act(owner, '[data-act=upgradeSend]', /\/api\/upgrade$/) === 200, '升級成功');
  await owner.waitForSelector('main h1:has-text("總部總覽")');
  ok((await owner.locator('#who').innerText()).includes('林老闆・總部管理'), '升級後是總部管理');
  ok((await owner.locator('#store').innerText()).includes('日日麵飯館 總部'), '標題是品牌總部');
  ok(!(await owner.locator('#store').innerText()).includes('試用'), '正式版不顯示試用');
  await shot(owner, 'c1-hq');

  // 3. 開加盟店（要給加盟主臨時 PIN）、新增督導、更新一份 SOP
  await go(owner, 'hqStores');
  await owner.locator('main [data-act=hqOpen]').click();
  await owner.fill('#ho-name', '板橋店');
  await owner.fill('#ho-owner', '黃志明');
  ok(await act(owner, '[data-act=hqOpenSend]') === 400, '沒給 PIN 不能開店');
  await owner.fill('#ho-pin', '258000');
  ok(await act(owner, '[data-act=hqOpenSend]') === 200, '開加盟店');
  ok((await owner.locator('main').innerText()).includes('板橋店'), '門市列表有板橋店');
  await go(owner, 'hqTeam');
  await owner.locator('main [data-act=hqTeamEdit]:not([data-id])').click();
  await owner.fill('#ht-name', '吳督導');
  await owner.locator('#modal input[name=ht-role][value=sup]').check();
  await owner.fill('#ht-pin', '111100');
  ok(await act(owner, '[data-act=hqTeamSend]') === 200, '新增督導');
  ok((await owner.locator('main').innerText()).includes('臨時（第一次登入要改）'), '督導的 PIN 是臨時的');
  ok(await owner.locator('main [data-act=hqWipe]').count() === 1, '總部管理有清除全部資料');
  await go(owner, 'hqLib');
  await owner.locator('main [data-act=hqDocEdit][data-id]').first().click();
  const steps = await owner.inputValue('#hd-steps');
  await owner.fill('#hd-steps', `${steps}\n開店前量冰箱溫度（4 度以下）`);
  await owner.fill('#hd-chg', '開店前要量冰箱溫度');
  ok(await act(owner, '[data-act=hqDocSend]') === 200, '更新 SOP');
  ok(/已同步到 2 家/.test(await toast(owner)), `SOP 同步提示：${await toast(owner)}`);
  await shot(owner, 'c2-lib');

  // 4. 加盟主用手機登入：先選板橋店，第一次登入改 PIN；看到總部 SOP 更新
  await fr.goto(url);
  const places = await fr.locator('[data-act=pickAt]').allInnerTexts();
  ok(places.length === 3 && /總部/.test(places[0]) && /信義店/.test(places[1]) && /板橋店/.test(places[2]), `登入地點：${places.join(' | ')}`);
  await shot(fr, 'c3-places');
  await login(fr, url, '板橋店', '黃志明', '258000', '135700');
  ok((await fr.locator('#store').innerText()).includes('日日麵飯館 板橋店'), '加盟主在板橋店');
  await go(fr, 'sop');
  ok((await fr.locator('main').innerText()).includes('新版・請閱讀'), '加盟主看到總部更新的 SOP');
  await go(fr, 'finance');
  await shot(fr, 'c4-fr-finance');

  // 5. 督導用平板登入總部、第一次改 PIN；只有督導的頁面；巡店板橋店（1 項不合格）
  await login(sup, url, '總部', '吳督導', '111100', '999900', true);
  const nav = await sup.locator('#nav a').allInnerTexts();
  ok(nav.some((x) => /巡店/.test(x)) && !nav.some((x) => /對帳|總部人員/.test(x)), `督導的頁面：${nav.join(',')}`);
  await go(sup, 'hqAudit');
  await sup.locator('main [data-act=hqAuditOpen]').last().click();
  await sup.locator('#modal input[name=au-b1][value=bad]').check();
  await sup.fill('#au-n-b1', '冰箱溫度 9 度');
  ok(await act(sup, '[data-act=hqAuditSend]') === 200, '督導巡店');
  ok(/板橋店 巡店完成/.test(await toast(sup)), `巡店提示：${await toast(sup)}`);
  await shot(sup, 'c5-sup-audit');

  // 6. 加盟主看到巡店改善、回報；督導確認結案
  await go(fr, 'today');
  await fr.reload();
  await fr.waitForSelector('#nav a');
  ok((await fr.locator('main').innerText()).includes('冰箱溫度 9 度'), '加盟主今天頁看到巡店改善');
  await fr.locator('main [data-act=auditFixOpen]').first().click();
  await fr.fill('#af-note', '請廠商換壓縮機，量到 4 度');
  ok(await act(fr, '[data-act=auditFixSend]') === 200, '加盟主回報改善');
  await sup.reload();
  await sup.waitForSelector('#nav a');
  await go(sup, 'hqAudit');
  ok(await act(sup, 'main [data-act=hqFixOk]') === 200, '督導確認改善');

  // 7. 原本的員工照常登入第一家店（開通時拿到的臨時 PIN）
  await login(mei, url, '信義店', '王小美', meiTmp, '246800');
  ok((await mei.locator('#store').innerText()).includes('日日麵飯館 信義店'), '員工在信義店');
  await go(mei, 'sop');
  ok((await mei.locator('main').innerText()).includes('總部'), '員工看到總部 SOP 標記');

  // 8. 登出後記得上次的地點；總部管理清除全部資料 → 回到開通畫面
  await fr.locator('[data-act=account]').click();
  await fr.locator('#modal [data-act=logout]').click();
  await fr.waitForSelector('[data-act=pick]');
  ok((await fr.locator('main').innerText()).includes('板橋店'), '登出後還在板橋店的名單');
  await go(owner, 'hqTeam');
  await owner.reload();
  await owner.waitForSelector('main [data-act=hqWipe]');
  const wiped = owner.waitForResponse((r) => /\/api\/wipe$/.test(r.url()));
  await owner.locator('main [data-act=hqWipe]').click();
  ok((await wiped).status() === 200, '清除全部資料');
  await owner.waitForSelector('[data-form=setup]');
  await mei.reload();
  await mei.waitForSelector('[data-form=setup]');
  ok(true, '員工也回到開通畫面');

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('chain-live ok');
})().catch((e) => { console.error(e); console.error(errors.join('\n')); process.exit(1); });
