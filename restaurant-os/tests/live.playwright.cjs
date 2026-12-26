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
// 開通後的臨時 PIN 清單（只顯示這一次）：讀下來、按「我抄好了」關掉。回傳 { 名字: PIN }
async function readTempPins(page) {
  await page.waitForSelector('#modal table');
  const rows = await page.locator('#modal tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim())));
  await page.locator('#modal [data-act=close]').click();
  return Object.fromEntries(rows.map((r) => [r[0], r[2]]));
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
  await owner.fill('#su-pin', '567800');
  await owner.fill('#su-pin2', '567800');
  await owner.locator('[data-form=setup] button[type=submit]').click();
  await owner.waitForSelector('#nav a');
  const tmp = await readTempPins(owner);
  ok(Object.keys(tmp).length >= 6 && Object.values(tmp).every((x) => /^\d{6}$/.test(x)) && new Set(Object.values(tmp)).size > 1, `開通後列出每位範例員工各自的臨時 PIN（${Object.keys(tmp).length} 位）`);
  ok((await owner.locator('#nav a').count()) === 15, '老闆有 15 個功能（數字地圖在報表裡；行事曆、財務、建議、行銷、客訴、評論、法規、教學各自一頁）');
  ok(/林老闆・老闆/.test(await owner.locator('#who').innerText()), '右上角是老闆');

  // 員工（手機）：第一次登入要改 PIN → 打卡 → 勾任務 → 請假
  await login(mei, url, '王小美', tmp['王小美'], '246800');
  await shot(mei, '02-login-staff-phone');
  ok((await mei.locator('#nav a').count()) === 8, '員工有 8 個功能（多了行事曆、客訴、法規和教學；不是客服同事，沒有評論）');
  ok(await act(mei, '[data-act=clockIn]') === 200, '員工打卡上班');
  ok(/上班/.test(await toast(mei)), '打卡提示');
  ok(await mei.locator('#flow [data-act=clockOut]').count() === 1 && await mei.locator('[data-act=clockIn]').count() === 0, '今天的流程：上班打卡完成，換成下班打卡');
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
  await login(mgr, url, '陳怡君', tmp['陳怡君'], '135700');
  ok((await mgr.locator('#nav a').count()) === 15, '店長有 15 個功能（多了行事曆、評論、行銷、法規、教學）');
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
  const lk = mgr.locator('main select[id^=lk-]').first();
  ok(await lk.inputValue() === '', '員工沒選假別：店長核准時預設不分假別');
  await lk.selectOption('personal');
  ok(await act(mgr, '[data-act=leave][data-ok="1"]') === 200, '店長核准請假（改成事假）');
  ok(await mgr.evaluate(() => window.OS.lS.leaves.some((l) => l.kind === 'personal' && l.st === 'ok' && l.h > 0)), '伺服器存的請假：事假、有時數');
  await mgr.locator('[data-act=week][data-w="1"]').click();
  ok(await act(mgr, '[data-act=auto]') === 200, 'AI 排下週');
  // 排好直接演分析過程（正式版：紀錄從伺服器來）；略過動畫，從「接下來」直接發布
  await mgr.waitForSelector('#modal .aa');
  await mgr.locator('#modal [data-act=aaSkip]').click();
  await mgr.waitForSelector('#modal .aa.end');
  ok(+(await mgr.locator('#modal [data-n=n]').innerText()) === (await mgr.evaluate(() => window.OS.lS.autoRun.res.shifts)), '正式版：排班過程的班數＝伺服器存的結果');
  ok((await mgr.locator('.shift.draft').count()) > 10, '下週有草稿班');
  ok(await act(mgr, '#modal .aa-flow [data-act=publish]') === 200, '從排班過程的「接下來」直接發布下週班表');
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
  // 財務：店長登記支出；看不到固定成本和淨利
  await mgr.goto(`${url}#finance`);
  await mgr.waitForSelector('#ex-amt');
  await mgr.selectOption('#ex-cat', 'supply');
  await mgr.fill('#ex-amt', '3600');
  await mgr.fill('#ex-note', '外帶餐盒');
  ok(await act(mgr, '[data-act=expAdd]') === 200, '店長登記支出');
  ok(/外帶餐盒/.test(await mgr.locator('.exl').innerText()), '支出紀錄看得到剛登記的');
  ok((await mgr.locator('.plr').count()) === 6 && !(await mgr.locator('#fixed').count()), '店長的損益到「扣掉變動成本後」，看不到固定成本和淨利');
  await shot(mgr, '04c-manager-finance-tablet');
  await mgr.goto(`${url}#team`);
  await mgr.waitForSelector('[data-act=staffNew]');
  await mgr.locator('[data-act=staffNew]').click();
  await mgr.fill('#sf-name', '新同事');
  await mgr.fill('#sf-title', '外場兼職');
  await mgr.selectOption('#sf-ft', '0');
  await mgr.fill('#sf-pin', '147000');
  ok(await act(mgr, '[data-act=staffSave]') === 200, '店長新增員工');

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
  ok(await mei.evaluate(() => !('autoRun' in window.OS.lS)) && !(await mei.locator('[data-act=autoAnim]').count()), '員工拿不到排班過程（有時薪），也沒有「看排班過程」');
  // 申請換班：代班同事照「接不接得了」排，接不了的（時間重疊、請假、勞基法）選不了、寫原因，和引擎同一套規則
  await mei.locator('.shift.me[data-act=shift]').first().click();
  await mei.waitForSelector('#modal #sw-to');
  const swo = await mei.evaluate(() => {
    const { lS: s, lD: d, live: L } = window.OS;
    const btn = document.querySelector('#modal [data-act=swapSend]');
    const sh = s.shifts.find((x) => x.id === btn.dataset.id);
    const opts = [...document.querySelectorAll('#sw-to option')].filter((o) => o.value).map((o) => ({ id: o.value, off: o.disabled, txt: o.textContent }));
    const k = opts.findIndex((o) => o.off);
    return {
      n: opts.length,
      order: k < 0 || opts.slice(k).every((o) => o.off),
      same: opts.every((o) => o.off === !!L.canTake(s, d.now, d.me.id, sh, o.id, { anyTime: true })),
      why: opts.every((o) => o.off === /不能接：/.test(o.txt)),
      send: btn.disabled === !opts.some((o) => !o.off),
    };
  });
  ok(swo.n > 0 && swo.order && swo.same && swo.why && swo.send, `申請換班：${swo.n} 位同事，接不了的排後面、選不了、寫原因`);
  await mei.locator('#modal [data-act=close]').first().click();
  // 員工排班習慣：員工只看得到自己的（指定別人也只會打開自己的），沒有其他人的名字可以點
  const habMe = await mei.evaluate(() => { const { lS: s, lD: d, lv: v } = window.OS; const other = s.staff.find((x) => x.id !== d.me.id && x.area !== 'owner'); const h = document.createElement('div'); h.innerHTML = v.habit(s, d, other.id, { w: 1 }); return { me: d.me.name, who: (h.querySelector('.hb-hd b') || {}).textContent, pick: h.querySelectorAll('.hb-p').length, cmp: h.querySelectorAll('.hb-cmp').length }; });
  ok(habMe.who === habMe.me && habMe.pick === 0 && habMe.cmp === 0 && !(await mei.locator('#pref .hb-nm').count()), '員工的排班習慣只看得到自己的，看不到別人的、也沒有和排班比');
  await shot(mei, '06-staff-schedule-phone');

  // 老闆：看到日結營收、叫貨成本、新員工；員工看不到營收
  const synced = owner.waitForResponse((r) => /\/api\/state(\?|$)/.test(r.url()));
  await owner.goto(`${url}#sales`); // 換頁就會同步
  await synced;
  await owner.waitForTimeout(100);
  await owner.waitForSelector('.chain .node');
  ok(/48,200/.test(await owner.locator('main').innerText()), '老闆看到日結營收');
  await shot(owner, '07-owner-sales');
  // 沒有人改資料：換頁同步時只回「沒變」，不用重新下載整份資料
  const again = owner.waitForResponse((r) => /\/api\/state\?rev=\d+$/.test(r.url()));
  await owner.goto(`${url}#today`);
  const quiet = await (await again).text();
  ok(JSON.parse(quiet).same === true && quiet.length < 60, `資料沒變時同步只回 ${quiet.length} 個字元`);
  await owner.goto(`${url}#sales`);
  await owner.goto(`${url}#team`);
  ok(/新同事/.test(await owner.locator('main').innerText()), '老闆看到店長新增的員工');
  ok(!(await mei.evaluate(() => Object.values(window.OS.lD.v.staff || []).some((s) => s.pin))), '員工端沒有任何 PIN');
  ok(await mei.evaluate(() => !(window.OS.lD.month && window.OS.lD.month.rev)), '員工端看不到營收');
  await owner.goto(`${url}#today`);
  await shot(owner, '08-owner-today');
  // 財務：老闆看到店長登記的支出；設定固定成本後淨利重算
  await owner.goto(`${url}#finance`);
  await owner.waitForSelector('#fixed');
  ok(/外帶餐盒/.test(await owner.locator('main').innerText()), '老闆看到店長登記的支出');
  ok(/【支出】/.test(await owner.evaluate(() => window.OS.lD.msgs.map((m) => m.text).join())), '3,000 元以上的支出通知老闆');
  await owner.locator('#fixed .fx-n').first().fill('房租');
  await owner.locator('#fixed .fx-a').first().fill('150000');
  await owner.locator('[data-act=finRow]').click();
  ok((await owner.locator('#fixed [data-fx]:not([hidden])').count()) === 4, '再加一項：多出一列');
  ok(await act(owner, '[data-act=finSave]') === 200, '老闆儲存固定成本');
  ok(/150,000/.test(await owner.locator('#fixed h2').innerText()), '固定成本合計更新');
  ok((await owner.locator('.plr').count()) === 8, '老闆的損益有 8 列（含固定成本、淨利）');
  await shot(owner, '08b-owner-finance');
  // 自動備份：開通那天伺服器留了一份；還原要 PIN，PIN 錯就不換
  await owner.goto(`${url}#settings`);
  await owner.locator('main [data-act=baks]').click();
  await owner.waitForSelector('#modal [data-act=bakRestore]');
  ok(/每天/.test(await owner.locator('#modal').innerText()), '自動備份清單有每天的那一份');
  await shot(owner, '08c-owner-backups');
  const dlg = (d) => (d.type() === 'prompt' ? d.accept('000000') : d.accept());
  owner.on('dialog', dlg);
  const bakTry = owner.waitForResponse((r) => /\/api\/backups\/restore$/.test(r.url()));
  await owner.locator('#modal [data-act=bakRestore]').first().click();
  ok((await bakTry).status() === 403, '從自動備份還原：PIN 錯不換');
  owner.off('dialog', dlg);
  await owner.waitForTimeout(80);
  ok(/PIN 不對/.test(await toast(owner)), 'PIN 錯時提示');
  ok(/外帶餐盒/.test(await owner.evaluate(() => JSON.stringify(window.OS.lS.exp))), 'PIN 錯時資料沒變');
  ok(await owner.locator('#modal [data-act=bakRestore]').count() > 0, 'PIN 錯時清單還開著，可以再試');
  await owner.locator('#modal [data-act=close]').click();
  // 建議：依資料算出來；採用後移到「已處理」，放回又出現；店長也看得到老闆採用的
  await owner.goto(`${url}#advice`);
  await owner.waitForSelector('main .adv, main .empty');
  const advN = await owner.locator('main .adv').count();
  ok(advN >= 1, `老闆有 ${advN} 則建議`);
  ok(await owner.evaluate(() => window.OS.lD.advice.every((x) => x.how.length && x.calc.length)), '每則建議都有怎麼做和怎麼算');
  const card = owner.locator('main .adv').first();
  const advT = await card.locator('h3').innerText();
  const why = card.locator('.imp, [data-k=adv]').first();
  await why.click();
  await owner.waitForSelector('#modal .why');
  ok(/怎麼算/.test(await owner.locator('#modal').innerText()), '建議點得開怎麼算');
  await owner.locator('#modal [data-act=close]').last().click();
  ok(await act(owner, 'main .adv:first-of-type [data-act=advMark][data-st=done]') === 200, '老闆採用建議');
  ok((await owner.locator('main .adv').count()) === advN - 1, '採用後卡片移走');
  ok((await owner.locator('main .li', { hasText: advT }).count()) === 1, '已處理裡看得到');
  await mgr.goto(`${url}#advice`);
  await mgr.waitForSelector('main h1');
  await mgr.waitForFunction((t) => [...document.querySelectorAll('main .li b')].some((b) => b.textContent === t), advT);
  ok(true, '店長看得到老闆採用的建議');
  ok(await act(owner, `main .li:has-text("${advT}") [data-act=advMark][data-st=undo]`) === 200, '放回待處理');
  ok((await owner.locator('main .adv').count()) === advN, '放回後卡片回來');
  await shot(owner, '08c-owner-advice');

  // 數字說明：每張數字卡都能點開；說明裡相連的數字可以一路點下去再回上一個
  const openWhy = async (page, loc, label) => {
    await loc.click();
    await page.waitForSelector('#modal .why');
    const t = await page.locator('#modal').innerText();
    ok(/怎麼算/.test(t) && /從這些數字來/.test(t) && /會影響這些數字/.test(t), `${label} 有怎麼算、來源、影響`);
    await page.locator('#modal [data-act=close]').last().click();
    ok(await page.locator('#modal').isHidden(), `${label} 說明可以關閉`);
  };
  for (const v of ['today', 'schedule', 'stock', 'finance']) {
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
  await owner.goto(`${url}#finance`);
  await owner.waitForSelector('.plr');
  const pls = owner.locator('.plr');
  for (let k = 0; k < (await pls.count()); k += 1) await openWhy(owner, pls.nth(k), `損益第 ${k + 1} 列`);
  // 員工：沒有財務頁（網址打 #finance 也只回到今天）
  await mei.goto(`${url}#finance`);
  await mei.waitForSelector('#nav a');
  ok(!(await mei.locator('.plr, #ex-amt').count()), '員工打不開財務頁');
  await mei.goto(`${url}#advice`);
  await mei.waitForSelector('#nav a');
  ok(!(await mei.locator('main .adv, #nav a[href="#advice"]').count()), '員工沒有建議頁');
  ok(await mei.evaluate(() => window.OS.lD.advice === null), '員工端沒有建議資料');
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

  // 客訴：員工登記 → 店長看到、結案補償 → 財務出現「客訴補償」→ 員工看到已結案（看不到金額和顧客資料）
  await mei.goto(`${url}#cmp`);
  await mei.waitForSelector('main [data-act=cmpNew]');
  await mei.locator('main [data-act=cmpNew]').click();
  await mei.waitForSelector('#cp-text');
  ok(!(await mei.locator('#cp-to, #cp-sid').count()), '員工登記客訴不能指派');
  await mei.selectOption('#cp-ch', 'floor');
  await mei.selectOption('#cp-cat', 'slow');
  await mei.fill('#cp-text', '午餐等了 30 分鐘還沒上，催了兩次');
  await mei.fill('#cp-ref', 'A3');
  await mei.fill('#cp-cn', '王先生');
  ok(await act(mei, '#modal [data-act=cmpAdd]') === 200, '員工登記客訴');
  ok(await mei.locator('#modal').isHidden(), '登記完對話框關閉');
  ok(/午餐等了 30 分鐘/.test(await mei.locator('main .cmps').innerText()), '員工看到自己登記的客訴');
  ok(!/王先生/.test(await mei.locator('main').innerText()), '員工看不到顧客姓名');
  await shot(mei, '12b-staff-complaint-phone');
  const mgrSync = mgr.waitForResponse((r) => /\/api\/state(\?|$)/.test(r.url()));
  await mgr.goto(`${url}#cmp`);
  await mgrSync;
  await mgr.waitForSelector('main .cmps .cmp');
  const cCard = mgr.locator('main .cmps .cmp', { hasText: '午餐等了 30 分鐘' });
  ok((await cCard.count()) === 1, '店長看到員工登記的客訴');
  ok(/王先生/.test(await cCard.innerText()), '店長看得到顧客姓名');
  ok((await mgr.locator('#nav a[href="#cmp"] .n').innerText()) === '1', '選單「客訴」有待處理數字');
  await cCard.locator('[data-act=cmpCloseOpen]').click();
  await mgr.waitForSelector('#cc-how');
  await mgr.selectOption('#cc-how', 'coupon');
  await mgr.fill('#cc-amt', '60');
  ok((await mgr.inputValue('#cc-cause')) === 'staff', '出餐太慢預設原因「人手不足」');
  await mgr.selectOption('#cc-cause', '');
  await mgr.locator('#modal [data-act=cmpClose]').click();
  ok(/請選原因/.test(await toast(mgr)) && await mgr.locator('#modal').isVisible(), '沒選原因不能結案');
  await mgr.selectOption('#cc-cause', 'staff');
  await mgr.fill('#cc-prev', '午餐尖峰多排 1 人');
  ok(await act(mgr, '#modal [data-act=cmpClose]') === 200, '店長結案，補償折價券 60 元');
  ok(/記到支出/.test(await toast(mgr)), '結案提示補償記到支出');
  ok(!(await mgr.locator('main .cmps .cmp', { hasText: '午餐等了 30 分鐘' }).count()), '結案後不在待處理');
  await openWhy(mgr, mgr.locator('main button.kpi[data-k=cmpComp]'), '本月補償');
  await openWhy(mgr, mgr.locator('main button.kpi[data-k=cmpOpen]'), '待處理客訴');
  await mgr.goto(`${url}#finance`);
  await mgr.waitForSelector('.exl');
  ok(/客訴補償/.test(await mgr.locator('.exl').innerText()), '補償記到財務的支出「客訴補償」');
  await mei.reload();
  await mei.waitForSelector('main [data-act=cmpF]');
  await mei.locator('main [data-act=cmpF][data-v=done]').click();
  const done = await mei.locator('main .cmps').innerText();
  ok(/午餐等了 30 分鐘/.test(done) && /已結案/.test(done) && /折價券/.test(done), '員工看到自己登記的已結案');
  ok(!/NT\$60/.test(done), '員工看不到補償金額');
  ok(/\d/.test(await mei.locator('.bell').innerText()), '員工收到結案通知');

  // 沒網路時打卡：先記下按的時間，連上網路自動補傳（伺服器標「離線補傳」）；
  // 用過伺服器的手機連不上時顯示「連不上伺服器」，不會悄悄變成單機模式；第二次打開用手機裡存的程式（sw.js）
  const offCtx = await browser.newContext({ ...devices['iPhone 13'] });
  const off = await offCtx.newPage();
  watch(off, '離線員工');
  await login(off, url, '張家豪', tmp['張家豪'], '135700');
  ok(await off.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active)), '離線快取裝好了');
  await offCtx.setOffline(true);
  await off.locator('#flow [data-act=clockIn]').click();
  await off.waitForTimeout(150);
  const queued = await toast(off);
  ok(/沒有網路：已記下 \d\d:\d\d 的上班打卡，連上網路會自動補傳/.test(queued), `沒網路打卡先記下（${queued}）`);
  ok(/1 筆打卡等網路補傳：上班打卡 \d\d:\d\d/.test(await off.locator('main .banner').first().innerText()), '畫面上方寫等補傳的打卡');
  // 截圖給總覽用：測試伺服器沒接資料庫的紅色提醒跟這個功能無關，拍照時藏起來
  if (shots) { await off.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('main .banner.bad').forEach((x) => { x.hidden = true; }); }); await off.waitForTimeout(500); await off.screenshot({ path: `${shots}/14a-offline-queued.png`, clip: { x: 0, y: 0, width: 390, height: 664 } }); }
  await off.locator('#flow [data-act=clockIn]').click();
  await off.waitForTimeout(150);
  ok(/已經記下/.test(await toast(off)), '再按一次不會重複記');
  await off.reload();
  await off.waitForSelector('[data-act=retryNet]');
  const offTxt = await off.locator('main').innerText();
  ok(/連不上伺服器/.test(offTxt) && /1 筆打卡等網路補傳/.test(offTxt) && !/單機模式/.test(offTxt), '沒網路重新打開：用手機裡存的程式，顯示連不上、不是單機模式');
  ok(await off.locator('[data-act=offPunch][data-v=clockOut]').count() === 1, '連不上時也按得到打卡');
  if (shots) { await off.waitForTimeout(500); await off.screenshot({ path: `${shots}/14b-offline-screen.png`, clip: { x: 0, y: 0, width: 390, height: 664 } }); }
  const sent = off.waitForResponse((r) => /\/api\/action$/.test(r.url()) && r.request().method() === 'POST', { timeout: 15000 });
  await offCtx.setOffline(false);
  ok((await sent).status() === 200, '連上網路自動補傳');
  await off.waitForSelector('#flow [data-act=clockOut]');
  await off.waitForTimeout(150);
  // 剛恢復連線時瀏覽器可能把同一個請求重送一次（網路不穩的手機也會）：伺服器第二次回「已經收到了」，紀錄只有一筆
  const sentMsg = await toast(off);
  ok(/上班打卡完成（離線補傳）|\d\d:\d\d 的上班打卡已經收到了/.test(sentMsg), `補傳成功的提示（${sentMsg}）`);
  ok(!/等網路補傳/.test(await off.locator('main').innerText()), '補傳完，等補傳的提示不見');
  ok(await off.evaluate(() => !localStorage.getItem('restaurant-os-live-outbox')), '手機裡的待補傳清空');
  await offCtx.close();
  await mgr.reload();
  await mgr.waitForSelector('#nav a');
  await mgr.locator('.bell').click();
  const mgrNote = await mgr.locator('#modal').innerText();
  ok(/張家豪 離線時 \d\d:\d\d 打卡上班，\d\d:\d\d 連上網路補傳/.test(mgrNote), '店長收到離線補傳的通知');
  ok((mgrNote.match(/張家豪 離線時/g) || []).length === 1, '重送也只有一筆');
  await mgr.keyboard.press('Escape');

  // 登出 → 回到選人畫面
  await mei.locator('[data-act=account]').click();
  await mei.locator('#modal [data-act=logout]').click();
  await mei.waitForSelector('[data-act=pick]');
  ok((await mei.locator('[data-act=pick]').count()) === 10, '登入名單有 10 人');

  // 伺服器沒接資料庫：改用單機模式，紅色提醒寫出要接的專案、環境和目前的部署
  const ndCtx = await browser.newContext({ ...devices['iPhone 13'] });
  await ndCtx.route(/\/restaurant-os\/api\/config/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'no_database', seen: [], project: 'shop.example.app', env: 'production', deployment: 'AbCd1234' }) }));
  const nd = await ndCtx.newPage();
  await nd.goto(url);
  await nd.waitForSelector('[data-form=setup]');
  const ndBanner = await nd.locator('.banner.bad').first().innerText();
  ok(/單機模式/.test(ndBanner) && /shop\.example\.app/.test(ndBanner) && /Production/.test(ndBanner) && /AbCd1234/.test(ndBanner), '沒接資料庫時提醒寫出專案、環境和部署');
  await shot(nd, '13-no-database-phone');
  // 單機模式的資料就在這台裝置：沒網路照常用，不會顯示「連不上伺服器」
  await nd.fill('#su-store', '單機測試店');
  await nd.fill('#su-name', '單機老闆');
  await nd.fill('#su-pin', '567800');
  await nd.fill('#su-pin2', '567800');
  await nd.locator('[data-form=setup] button[type=submit]').click();
  await nd.waitForSelector('#nav a');
  await nd.evaluate(() => navigator.serviceWorker.ready);
  await ndCtx.unroute(/\/restaurant-os\/api\/config/);
  await ndCtx.setOffline(true);
  await nd.reload();
  await nd.waitForSelector('#nav a, [data-act=retryNet], [data-act=pick]');
  const ndOff = await nd.locator('main').innerText();
  ok(!/連不上伺服器/.test(ndOff) && /單機模式/.test(ndOff), `單機模式沒網路照常用（${ndOff.slice(0, 40)}）`);
  await ndCtx.close();

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('live ok');
})().catch((e) => { if (errors.length) console.error(errors.join("\n")); console.error(e); process.exit(1); });
