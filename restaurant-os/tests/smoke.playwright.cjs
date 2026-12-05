// 冒煙測試（示範版 demo.html）：所有頁面、三個角色、主要聯動動作都跑一遍，不能有 console 錯誤。
// 執行：node restaurant-os/tests/smoke.playwright.cjs [截圖資料夾]
const path = require('path');
const { chromium } = require('playwright');

const url = `file://${path.join(__dirname, '..', 'demo.html')}`;
const shots = process.argv[2];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.text()) && !/ERR_/.test(m.text())) errors.push(m.text()); });
  const ok = (cond, msg) => { if (!cond) { errors.push(`斷言失敗：${msg}`); } };
  const text = (sel) => page.locator(sel).first().innerText();

  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${url}#home`);
  await page.waitForSelector('.ai .aic');
  ok((await text('#time')) === '12:30', '起始時間 12:30');
  ok((await page.locator('.aic').count()) === 3, '工作台有 3 張 AI 建議');
  if (shots) await page.screenshot({ path: `${shots}/home-manager.png`, fullPage: false });

  // 聯動 1：標記遲到同事到班 → 在班人數增加
  const before = await page.evaluate(() => OS.D.onDuty.length);
  await page.locator('.aic button', { hasText: '標記到班' }).click();
  ok(await page.evaluate((b) => OS.D.onDuty.length === b + 1, before), '標記到班後在班 +1');

  // 聯動 2：一鍵叫貨 → 叫貨在途、廚房多一個驗收任務
  const tasks0 = await page.evaluate(() => OS.D.tasks.length);
  await page.locator('.aic button', { hasText: '一鍵叫貨' }).first().click();
  ok(await page.evaluate(() => OS.D.st.pos.length === 1), '叫貨單建立');
  ok(await page.evaluate((n) => OS.D.tasks.length === n + 1, tasks0), '驗收任務建立');

  // 聯動 3：補晚間人力 → 缺口消失、人力成本增加
  const labor0 = await page.evaluate(() => OS.D.laborToday);
  await page.locator('.aic button', { hasText: '支援' }).first().click();
  ok(await page.evaluate(() => !OS.D.gaps.some((g) => g.h === 18)), '18 點缺口補上');
  ok(await page.evaluate((l) => OS.D.laborToday > l, labor0), '人力成本增加');

  // 任務打勾
  await page.locator('input[data-task="t7"]').check();
  ok(await page.evaluate(() => OS.D.st.tasks.find((t) => t.id === 't7').done), '任務打勾');

  // 所有頁面
  for (const v of ['sales', 'schedule', 'ops', 'reviews', 'knowledge', 'flow']) {
    await page.goto(`${url}#${v}`);
    await page.waitForSelector('.head h1');
    if (shots) await page.screenshot({ path: `${shots}/${v}-manager.png` });
  }
  // 評論回覆
  await page.goto(`${url}#reviews`);
  const un0 = await page.evaluate(() => OS.D.rv.unreplied.length);
  await page.locator('.rv button', { hasText: 'AI 回覆草稿' }).first().click();
  await page.locator('.rv button', { hasText: '送出回覆' }).click();
  ok(await page.evaluate((u) => OS.D.rv.unreplied.length === u - 1, un0), '回覆後待回覆 -1');

  // 知識中心
  await page.goto(`${url}#knowledge`);
  await page.fill('#q', '客人說湯太鹹怎麼辦');
  await page.press('#q', 'Enter');
  ok((await text('.ans')).includes('SOP-04'), '問答找到 SOP-04');
  await page.fill('#q', '停車位在哪');
  await page.press('#q', 'Enter');
  ok(await page.evaluate(() => OS.D.tasks.some((t) => t.title.startsWith('補充 SOP')), '查不到變成補充 SOP 任務'));

  // 今日情境：寒流 → 預估單量增加
  await page.goto(`${url}#home`);
  const fc0 = await page.evaluate(() => OS.D.hours.reduce((n, x) => n + x.f, 0));
  await page.selectOption('select[data-factor="weather"]', 'cold');
  ok(await page.evaluate((f) => OS.D.hours.reduce((n, x) => n + x.f, 0) > f, fc0), '寒流讓預估單量增加');
  await page.selectOption('select[data-factor="weather"]', 'sun');

  // 排班中心：手動加班
  await page.goto(`${url}#schedule`);
  ok((await page.locator('.heat td').count()) === 70, '人力需求熱圖 7 天 × 10 小時');
  await page.locator('button.add').first().click();
  await page.selectOption('#sh-s', String(17 * 60));
  await page.selectOption('#sh-e', String(20 * 60));
  await page.locator('[data-act="shift-save"]').click();
  ok(await page.evaluate(() => OS.D.st.log[0].text.includes('加排班')), '手動加班寫入紀錄');

  // AI 排下週班表 → 草稿、沒有勞基法違規 → 發布、LINE 通知
  await page.locator('[data-act="week"][data-w="1"]').first().click();
  await page.locator('[data-act="auto"]').first().click();
  ok(await page.evaluate(() => { const L = OS.sched.shifts(OS.D.st, 1); return L.length > 30 && L.every((x) => x.draft); }), 'AI 產生下週草稿');
  ok(await page.evaluate(() => OS.sched.stats(OS.D.st, 1).bad === 0), '下週草稿沒有勞基法違規');
  ok((await page.locator('.shift.draft').count()) > 30, '草稿以虛線顯示');
  if (shots) await page.screenshot({ path: `${shots}/schedule-next-manager.png`, fullPage: true });
  await page.locator('[data-act="publish"]').first().click();
  ok(await page.evaluate(() => OS.D.st.pub && OS.D.st.msgs.some((m) => m.text.startsWith('【班表】'))), '發布並通知員工');

  // 盤點 → 耗損紀錄、盤點任務完成
  await page.goto(`${url}#ops`);
  await page.locator('[data-act="count"]').click();
  ok(await page.evaluate(() => OS.D.st.counts.length === 5 && OS.D.st.tasks.find((t) => t.id === 't13').done), '盤點寫入耗損、任務完成');

  // 老闆
  await page.locator('.seg button[data-r="owner"]').click();
  for (const v of ['overview', 'trends']) {
    await page.goto(`${url}#${v}`);
    await page.waitForSelector('.fig svg polyline', { state: 'attached' });
    if (shots) await page.screenshot({ path: `${shots}/${v}-owner.png` });
  }
  await page.goto(`${url}#overview`);
  await page.locator('.aic button', { hasText: '試算調價' }).click();
  ok(await page.evaluate(() => OS.D.st.menu.find((m) => m.id === 'm1').price === 190), '調價生效');

  // 員工：沒有財務頁，可以申請換班
  await page.locator('.seg button[data-r="staff"]').click();
  ok(!(await page.locator('#nav a[href="#overview"]').count()), '員工看不到營運總覽');
  await page.goto(`${url}#overview`);
  ok((await text('main')).includes('需要更高權限'), '員工進營運總覽被擋');
  await page.goto(`${url}#schedule`);
  ok(!(await page.locator('.heat').count()), '員工看不到人力成本熱圖');
  const own = page.locator('.shift.me[data-act="shift"]');
  ok(await own.count(), '員工看得到自己下週的班');
  await own.first().click();
  await page.locator('[data-act="swap-send"]').click();
  ok(await page.evaluate(() => OS.D.pendingSwaps.length === 1), '換班申請送出');
  await page.fill('#lv-why', '期末考');
  await page.locator('[data-act="leave-send"]').click();
  ok(await page.evaluate(() => OS.D.pendingLeaves.length === 1), '請假申請送出');
  await page.selectOption('select[data-avail="6"]', 'off');
  ok(await page.evaluate(() => OS.D.st.avail.s3[6] === 'off'), '可上班時段更新');
  if (shots) await page.screenshot({ path: `${shots}/schedule-staff.png`, fullPage: true });
  await page.goto(`${url}#home`);
  if (shots) await page.screenshot({ path: `${shots}/home-staff.png` });

  // 店長核准換班，模擬到打烊
  await page.locator('.seg button[data-r="manager"]').click();
  await page.goto(`${url}#schedule`);
  await page.locator('[data-act="swap"][data-ok="1"]').first().click();
  ok(await page.evaluate(() => OS.D.pendingSwaps.length === 0), '換班核准');
  const sh0 = await page.evaluate(() => OS.D.st.shifts.length);
  const had = await page.evaluate(() => { const l = OS.D.pendingLeaves[0]; return OS.D.st.shifts.filter((x) => x.sid === l.sid && (x.w || 0) === l.w && x.d === l.d).length; });
  await page.locator('[data-act="leave"][data-ok="1"]').first().click();
  ok(await page.evaluate((n) => OS.D.pendingLeaves.length === 0 && OS.D.st.shifts.length === n, sh0 - had), '請假核准、當天的班移除');
  if (shots) await page.screenshot({ path: `${shots}/schedule-manager.png`, fullPage: true });
  await page.locator('[data-act="toclose"]').click();
  await page.waitForSelector('.modal .box');
  ok((await text('.modal .box')).includes('今日日結'), '打烊出現日結');
  if (shots) await page.screenshot({ path: `${shots}/dayend.png` });
  await page.locator('.modal [data-act="close"]').click();
  await page.locator('[data-act="log"]').first().click();
  ok((await page.locator('.lg').count()) > 10, '聯動紀錄有內容');
  if (shots) await page.screenshot({ path: `${shots}/log.png` });
  await page.locator('[data-act="dtab"][data-t="line"]').click();
  ok((await page.locator('.msg').count()) > 5, 'LINE 通知預覽有內容');
  if (shots) await page.screenshot({ path: `${shots}/line.png` });

  // 手機寬度
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  phone.on('pageerror', (e) => errors.push(`phone: ${e.message}`));
  for (const v of ['home', 'schedule', 'ops', 'flow']) {
    await phone.goto(`${url}#${v}`);
    await phone.waitForSelector('.head h1');
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok(wide <= 1, `手機 ${v} 沒有橫向捲動（多 ${wide}px）`);
    if (shots) await phone.screenshot({ path: `${shots}/${v}-phone.png`, fullPage: v === 'home' });
  }

  await browser.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('smoke ok');
})();
