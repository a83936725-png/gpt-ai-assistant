// 試用模式（index.html?demo=1）端到端：不用登入，老闆／店長／外場／廚房 × 一天五個時間全部切一遍，
// 每個角色的每一頁都打開、點數字說明；再照「今天的流程」走一天：廚房驗收到貨、外場補做逾時任務、
// 店長核准請假換班、打烊三步（盤點 → 日結 → 照建議叫貨）一路接下去，老闆和廚房收到通知。
// 時間往後撥會照行程進行，往前會重新產生；手機版試用列不用橫向捲動；離開試用回到正式版，全程不碰伺服器。
// 執行：node restaurant-os/tests/demo.playwright.cjs [截圖資料夾]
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
    if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_/.test(m.text())) errors.push(`${who}: ${m.text()}`);
  });
}
const shot = async (page, name, full = true) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); };
const toast = (page) => page.locator('#toast').innerText();
const ROLES = [['u1', '林老闆', 7], ['u2', '陳怡君', 7], ['u4', '王小美', 4], ['u3', '林志豪', 4]];
const TIMES = ['09:35', '12:15', '15:00', '18:30', '21:05'];

(async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/restaurant-os/index.html`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  watch(page, '電腦');
  let dialogs = 0;
  page.on('dialog', (d) => { dialogs += 1; d.accept(); });
  const apiCalls = [];
  page.on('request', (r) => { if (/\/api\//.test(r.url())) apiCalls.push(r.url()); });

  // 角色、時間：按試用列，等畫面換好
  const asRole = async (sid) => {
    await page.locator(`#demo [data-act=demoMe][data-id=${sid}]`).click();
    await page.waitForSelector(`#demo [data-act=demoMe][data-id=${sid}][aria-pressed=true]`);
  };
  const atTime = async (i) => {
    await page.locator(`#demo [data-act=demoTime][data-i="${i}"]`).click();
    await page.waitForSelector(`#demo [data-act=demoTime][data-i="${i}"][aria-pressed=true]`, { timeout: 15000 });
    await page.waitForFunction(() => !/產生範例資料中/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
  };
  const goView = async (v) => { await page.evaluate((x) => { location.hash = x; }, v); await page.waitForTimeout(60); };
  const flowStep = (k) => page.locator(`#flow li:has(b:has-text("${k}"))`).first();
  const alerts = () => page.evaluate(() => (window.OS.lD.alerts || []).map((a) => a.text));

  /* ---------- 1. 打開就是試用：範例店、試用列、預設店長・午間尖峰 ---------- */
  await page.goto(`${base}?demo=1`);
  await page.waitForSelector('#demo [data-act=demoMe]');
  ok(/日日麵飯館/.test(await page.locator('#store').innerText()), '範例店名');
  ok(/試用模式/.test(await page.locator('#store').innerText()), '標題列標示試用模式');
  ok(await page.locator('#demo [data-act=demoMe]').count() === 4, '試用列 4 個角色');
  ok(await page.locator('#demo [data-act=demoTime]').count() === 5, '試用列 5 個時間');
  ok(await page.locator('#demo [data-id=u2][aria-pressed=true]').count() === 1, '預設是店長');
  ok(/^12:1\d$/.test(await page.locator('#time').innerText()), '預設時間午間尖峰 12:15');
  ok(/試用模式：範例店/.test(await page.locator('.banner').first().innerText()), '今天頁有試用說明');
  ok(await page.locator('#flow li').count() >= 5, '店長的今天流程有 5 步以上');
  const histDays = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('restaurant-os-demo-v1')).sales).length);
  ok(histDays >= 28, `範例資料有 4 週日結（${histDays} 天）`);
  await shot(page, 'demo-01-店長-午間尖峰', false);

  /* ---------- 2. 全部切一遍：5 個時間 × 4 個角色 × 每一頁 × 數字說明 ---------- */
  let pages = 0;
  let whys = 0;
  for (let i = 0; i < TIMES.length; i += 1) {
    const before = dialogs;
    await atTime(i);
    ok(dialogs === before + (i === 0 ? 1 : 0), `${TIMES[i]}：${i === 0 ? '往前要確認' : '往後不用確認'}`);
    ok((await page.locator('#time').innerText()).slice(0, 4) === TIMES[i].slice(0, 4), `時鐘跳到 ${TIMES[i]}`);
    for (const [sid, name, navN] of ROLES) {
      await asRole(sid);
      await goView('today');
      ok((await page.locator('main h1').innerText()).includes(name), `${TIMES[i]} ${name}：今天頁是他的`);
      ok(await page.locator('#nav a').count() === navN, `${TIMES[i]} ${name}：選單 ${navN} 項`);
      const steps = await page.locator('#flow li').count();
      // 員工今天沒有班（例如週日）時只有「任務」一步；有班或店長、老闆至少 2 步
      const hasShift = await page.evaluate(() => window.OS.lD.myToday.length > 0);
      ok(steps >= (hasShift || navN === 7 ? 2 : 1), `${TIMES[i]} ${name}：今天的流程（${steps} 步）`);
      const views = await page.locator('#nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href').slice(1)));
      for (const v of views) {
        await goView(v);
        ok(await page.locator(`#nav a[href="#${v}"][aria-current=page]`).count() === 1, `${TIMES[i]} ${name}：打開 ${v}`);
        const text = await page.locator('main').innerText();
        ok(!/NaN|undefined|Infinity/.test(text), `${TIMES[i]} ${name} ${v}：畫面沒有 NaN／undefined`);
        // 員工：除了排班頁「我本週／下週」自己的預估薪資，畫面上沒有任何金額
        if (navN === 4) ok(!/NT\$/.test(v === 'schedule' ? text.replace(/預估 NT\$[\d,]+/g, '') : text), `${TIMES[i]} ${name} ${v}：員工畫面沒有金額`);
        pages += 1;
        const k = page.locator('main .kpi.lnk, main .node, main button.ring').first();
        if (await k.count()) {
          await k.click();
          ok(await page.locator('#modal .why').isVisible(), `${TIMES[i]} ${name} ${v}：數字說明打開`);
          await page.locator('#modal [data-act=close]').last().click();
          whys += 1;
        }
      }
      if (i === 1 || i === 4) await shot(page, `demo-02-${TIMES[i].replace(':', '')}-${name}`, false);
    }
  }
  ok(pages >= 5 * (7 + 7 + 4 + 4), `每個角色每一頁都打開（${pages} 頁）`);
  ok(whys >= 60, `數字說明都打得開（${whys} 次）`);

  /* ---------- 2b. 員工點得到的每個數字說明（含裡面再點一層）：沒有金額（自己的薪資除外）、沒有 NaN ---------- */
  await atTime(1);
  let staffWhys = 0;
  const whyKeys = (scope) => page.locator(`${scope} [data-act=why]`).evaluateAll((els) => [...new Set(els.map((e) => JSON.stringify([e.dataset.k, e.dataset.a])))].map((x) => JSON.parse(x)));
  const openWhy = async (scope, k, a) => {
    await page.locator(`${scope} [data-act=why][data-k="${k}"][data-a="${a}"]`).first().click();
    await page.waitForSelector('#modal .why');
    return page.locator('#modal').innerText();
  };
  const cleanWhy = (who, k, text) => {
    ok(!/NaN|undefined|Infinity/.test(text), `${who} 數字說明 ${k}：沒有 NaN／undefined`);
    if (k !== 'myWeek') ok(!/NT\$/.test(text), `${who} 數字說明 ${k}：沒有金額`);
    staffWhys += 1;
  };
  for (const [sid, name] of ROLES.filter((r) => r[2] === 4)) {
    await asRole(sid);
    const views = await page.locator('#nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href').slice(1)));
    for (const v of views) {
      await goView(v);
      for (const [k, a] of await whyKeys('main')) {
        cleanWhy(name, k, await openWhy('main', k, a));
        for (const [k2, a2] of (await whyKeys('#modal')).slice(0, 4)) {
          cleanWhy(name, k2, await openWhy('#modal', k2, a2));
          await page.locator('#modal [data-act=whyBack]').click();
        }
        await page.locator('#modal [data-act=close]').last().click();
      }
    }
  }
  ok(staffWhys >= 20, `員工的數字說明都檢查過（${staffWhys} 個）`);

  /* ---------- 3. 時間有意義：同一天不同時間，狀況不一樣 ---------- */
  await atTime(0);
  await asRole('u2');
  await goView('today');
  let al = await alerts();
  ok(al.some((a) => /青菜 低於安全量/.test(a)), '開店前：青菜低於安全量（昨天用量暴增）');
  ok(al.some((a) => /青菜 用量比平常多/.test(a)), '開店前：青菜用量異常');
  ok(/待驗收/.test(await flowStep('驗收與庫存').innerText()), '開店前：店長流程提醒有貨待驗收');
  await atTime(1);
  al = await alerts();
  ok(al.some((a) => /還沒打卡/.test(a)), '午間尖峰：有人該上班還沒打卡');
  ok(/還沒打卡/.test(await flowStep('開店出勤').innerText()), '午間尖峰：開店出勤這步標出未打卡');
  await atTime(2);
  al = await alerts();
  ok(!al.some((a) => /青菜 低於安全量/.test(a)), '下午：青菜 13:20 到貨驗收後不再缺');
  await atTime(4);
  al = await alerts();
  ok(al.some((a) => /今天還沒日結/.test(a)), '打烊：提醒今天還沒日結');
  ok(await page.locator('#flow li.now:has(b:has-text("打烊三步"))').count() === 1, '打烊：打烊三步變成「該做了」');

  /* ---------- 4. 照流程走一天 ---------- */
  // 廚房 09:35：驗收到貨
  await atTime(0);
  await asRole('u3');
  await goView('today');
  const recv = flowStep('驗收到貨');
  ok(/應該到了/.test(await recv.innerText()), '廚房流程：貨應該到了');
  await recv.locator('.btn').click();
  await page.waitForSelector('main [data-act=receive]');
  const waiting = await page.locator('main [data-act=receive]').count();
  await page.locator('main [data-act=receive]').first().click();
  await page.locator('#modal [data-act=receiveOk]').click();
  await page.waitForTimeout(80);
  ok(/已入庫/.test(await toast(page)), '廚房驗收入庫');
  ok(await page.locator('main [data-act=receive]').count() === waiting - 1, '等待驗收少一張');
  await shot(page, 'demo-03-廚房-驗收');

  // 外場 12:15：補做逾時任務、讀公告
  await atTime(1);
  await asRole('u4');
  await goView('today');
  const tasks = flowStep('外場任務');
  ok(await page.locator('#flow li.next:has(b:has-text("外場任務"))').count() === 1, '外場：下一步是外場任務');
  await tasks.locator('[data-act=scrollTo]').click();
  await page.waitForTimeout(400);
  ok(await page.evaluate(() => { const r = document.getElementById('tasks').getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }), '看任務會捲到任務清單');
  ok(await page.locator('main .chk.late').count() === 1, '外場：1 項逾時任務');
  await page.locator('main .chk.late input').click();
  await page.waitForTimeout(80);
  ok(/已完成/.test(await toast(page)), '勾掉逾時任務');
  ok(await page.locator('main .chk.late').count() === 0, '逾時任務清掉了');
  ok(await page.locator('main [data-act=readNote]').count() === 1, '外場看得到新公告');
  await page.locator('main [data-act=readNote]').click();
  await page.waitForTimeout(80);
  ok(await page.locator('main [data-act=readNote]').count() === 0, '公告按已讀後收起來');
  await goView('sales');
  ok(!(await page.locator('main h1').innerText()).includes('報表'), '外場打不開報表');
  ok(await page.locator('main .kpi', { hasText: '今天日結' }).count() === 0, '外場看不到日結金額');

  // 店長 12:15：核准請假與換班
  await asRole('u2');
  await goView('today');
  const req = flowStep('請假與換班');
  ok(/1 筆請假、1 筆換班待核准/.test(await req.innerText()), '店長流程：1 請假 1 換班待核准');
  await req.locator('.btn').click();
  await page.waitForSelector('main [data-act=leave][data-ok="1"]');
  await page.locator('main [data-act=leave][data-ok="1"]').click();
  await page.waitForTimeout(80);
  ok(/已核准請假/.test(await toast(page)), '核准請假');
  await page.locator('main [data-act=swap][data-ok="1"]').click();
  await page.waitForTimeout(80);
  ok(/已核准/.test(await toast(page)), '核准換班');
  await goView('today');
  ok(await page.locator('#flow li.done:has(b:has-text("請假與換班"))').count() === 1, '請假與換班這步完成');

  // 店長 21:05：打烊三步一路接下去
  await atTime(4);
  await goView('today');
  await page.locator('#flow [data-act=closeStep]').click();
  await page.waitForSelector('#modal [data-count]');
  const nIng = await page.locator('#modal [data-count]').count();
  await page.locator('#modal [data-act=countFill]').click();
  ok(await page.locator('#modal [data-count]').evaluateAll((els) => els.every((e) => e.value !== '')), '帶入預估剩量：每項都填好');
  await shot(page, 'demo-04-打烊-盤點', false);
  await page.locator('#modal [data-act=count]').click();
  await page.waitForSelector('#modal #cm-rev');
  ok(/盤點完成/.test(await toast(page)), `盤點送出（${nIng} 項）`);
  ok(Number(await page.inputValue('#cm-rev')) > 0 && Number(await page.inputValue('#cm-orders')) > 0, '日結：試用模式先帶入範例數字');
  const rev = Number(await page.inputValue('#cm-rev'));
  await page.locator('#modal [data-act=closeSend]').click();
  await page.waitForSelector('#modal [data-oa]');
  ok(/日結/.test(await toast(page)), '日結完成');
  const nOrder = await page.locator('#modal [data-oa]').count();
  ok(nOrder >= 5, `照建議叫貨：${nOrder} 項建議`);
  const sum0 = await page.locator('#oa-sum').innerText();
  await page.locator('#modal [data-oa]').first().click();
  ok(await page.locator('#oa-sum').innerText() !== sum0, '取消一項，合計跟著變');
  await shot(page, 'demo-05-打烊-叫貨', false);
  await page.locator('#modal [data-act=orderAllSend]').click();
  await page.waitForTimeout(120);
  ok(/已送出 \d+ 張叫貨單.*打烊三步都完成了/.test(await toast(page)), `叫貨送出、打烊三步完成（${await toast(page)}）`);
  ok(await page.locator('#modal').isHidden(), '三步做完對話框關閉');
  ok(await page.locator('#flow li.done:has(b:has-text("打烊三步"))').count() === 1, '打烊三步標成完成');
  ok(!(await alerts()).some((a) => /今天還沒日結/.test(a)), '日結後「還沒日結」提醒消失');
  await shot(page, 'demo-06-打烊完成');

  // 老闆：看到今天的日結與通知；廚房：收到叫貨通知
  await asRole('u1');
  await goView('today');
  const k = await page.locator('main .kpi', { hasText: '今天日結' }).innerText();
  ok(k.includes(rev.toLocaleString('en-US')), '老闆今天頁看到日結營收');
  ok(/\d/.test(await page.locator('.bell b').innerText().catch(() => '')), '老闆有新通知');
  await page.locator('.bell').click();
  ok(/【日結】/.test(await page.locator('#modal').innerText()), '老闆收到日結通知');
  await page.locator('#modal [data-act=close]').last().click();
  await goView('sales');
  ok((await page.locator('main tbody tr').first().innerText()).includes(rev.toLocaleString('en-US')), '報表第一列是今天');
  await asRole('u3');
  await page.locator('.bell').click();
  ok(/【叫貨】一次送出/.test(await page.locator('#modal').innerText()), '廚房收到一次送出的叫貨通知');
  await page.locator('#modal [data-act=close]').last().click();

  /* ---------- 5. 往前＝重新產生；重設 ---------- */
  await asRole('u2');
  const d0 = dialogs;
  await atTime(0);
  ok(dialogs === d0 + 1, '往前撥要確認');
  ok(await page.evaluate(() => !window.OS.lD.closed), '回到開店前：今天還沒日結（剛才的操作重來）');
  ok(await page.locator('#demo [data-id=u2][aria-pressed=true]').count() === 1, '重新產生後角色不變');
  await page.locator('#demo [data-act=demoReset]').click();
  await page.waitForFunction(() => /已重設/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
  ok(dialogs === d0 + 2, '重設要確認');
  ok(await page.locator('#demo [data-act=demoTime][data-i="0"][aria-pressed=true]').count() === 1, '重設後時間不變');

  /* ---------- 6. 手機：試用列兩行、不用橫向捲動 ---------- */
  const phone = await browser.newContext({ ...devices['iPhone 13'] });
  const ph = await phone.newPage();
  watch(ph, '手機');
  ph.on('dialog', (d) => d.accept());
  await ph.goto(`${base}?demo=1`);
  await ph.waitForSelector('#demo [data-act=demoMe]');
  for (const [sid, name] of ROLES) {
    await ph.locator(`#demo [data-act=demoMe][data-id=${sid}]`).click();
    await ph.waitForSelector(`#demo [data-id=${sid}][aria-pressed=true]`);
    ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `手機 ${name}：沒有橫向捲動`);
    const right = await ph.locator('#demo button').evaluateAll((bs) => Math.max(...bs.map((b) => b.getBoundingClientRect().right)));
    ok(right <= 390, `手機 ${name}：試用列每個按鈕都在畫面內（${Math.round(right)}）`);
  }
  await ph.locator('#demo [data-id=u4]').click();
  await ph.waitForSelector('#demo [data-id=u4][aria-pressed=true]');
  await shot(ph, 'demo-07-手機-外場');
  await phone.close();

  /* ---------- 7. 試用不碰伺服器；離開試用回到正式版 ---------- */
  ok(apiCalls.length === 0, `試用模式沒有呼叫伺服器（${apiCalls.slice(0, 3).join(', ')}）`);
  await page.locator('#demo [data-act=demoExit]').click();
  await page.waitForSelector('[data-form=setup]');
  ok(!/demo=1/.test(page.url()), '離開試用：網址回到正式版');
  ok(await page.evaluate(() => !Object.keys(localStorage).some((x) => x.startsWith('restaurant-os-demo'))), '離開試用：清掉試用資料');
  ok(await page.locator('#demo').isHidden(), '正式版沒有試用列');
  await page.locator('a[href="?demo=1"]').first().click();
  await page.waitForSelector('#demo [data-act=demoMe]');
  ok(/日日麵飯館/.test(await page.locator('#store').innerText()), '開通畫面可以再進入試用');

  /* ---------- 8. 營業日：半夜打開試用，範例店還是前一天（4:00 才換日） ---------- */
  const night = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await night.clock.install({ time: new Date('2026-12-05T00:30:00+08:00') }); // 週六 00:30
  const np = await night.newPage();
  watch(np, '半夜');
  await np.goto(`${base}?demo=1`);
  await np.waitForSelector('#demo [data-act=demoMe]');
  const nightDay = await np.evaluate(() => JSON.parse(localStorage.getItem('restaurant-os-demo-v1')).demo.day);
  ok(nightDay === '2026-12-04', `週六 00:30 打開試用，範例店的「今天」是週五（${nightDay}）`);
  ok(/12\/4（五）/.test(await np.locator('main .head p').first().innerText()), '半夜打開試用，標題的日期是週五');
  await night.close();

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(`試用模式端到端測試通過：${pages} 頁、${whys} 個數字說明、5 個時間 × 4 個角色`);
})().catch((e) => { console.error(e); process.exit(1); });
