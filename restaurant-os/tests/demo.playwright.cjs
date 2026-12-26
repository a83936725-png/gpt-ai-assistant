// 試用模式（index.html?demo=1）端到端：不用登入，老闆／店長／外場／廚房 × 一天五個時間全部切一遍，
// 每個角色的每一頁都打開、點數字說明；再照「今天的流程」走一天：廚房驗收到貨、外場補做逾時任務、
// 店長核准請假換班、打烊三步（盤點 → 日結 → 照建議叫貨）一路接下去，老闆和廚房收到通知。
// 時間往後撥會照行程進行，往前會重新產生；手機版試用列不用橫向捲動；離開試用回到正式版，全程不碰伺服器。
// 執行：node restaurant-os/tests/demo.playwright.cjs [截圖資料夾]
const path = require('path');
const { chromium, devices } = require('playwright');
const { fixClocks } = require('./e2e-clock.cjs');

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
const ROLES = [['u1', '林老闆', 15], ['u2', '陳怡君', 15], ['u4', '王小美', 9], ['u3', '林志豪', 8]]; // 王小美是客服同事，多了「評論」；每個人都有「行事曆」「法規」和「教學」，老闆店長多了「行銷」
const TIMES = ['09:35', '12:15', '15:00', '18:30', '21:05'];

(async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/restaurant-os/index.html`;
  const browser = fixClocks(await chromium.launch());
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
      ok((await page.locator('main h1').innerText()).includes(name), `${TIMES[i]} ${name}：今天頁是本人的`);
      ok(await page.locator('#nav a').count() === navN, `${TIMES[i]} ${name}：選單 ${navN} 項`);
      const steps = await page.locator('#flow li').count();
      ok(steps >= 2, `${TIMES[i]} ${name}：今天的流程（${steps} 步）`);
      const views = await page.locator('#nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href').slice(1)));
      for (const v of views) {
        await goView(v);
        ok(await page.locator(`#nav a[href="#${v}"][aria-current=page]`).count() === 1, `${TIMES[i]} ${name}：打開 ${v}`);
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
  ok(pages >= 5 * (10 + 10 + 5 + 5), `每個角色每一頁都打開（${pages} 頁）`);
  ok(whys >= 60, `數字說明都打得開（${whys} 次）`);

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
  // 有些日子外場的班 12:30 才開始（例如週二）：12:15 到店時下一步是上班打卡，先打卡
  const punch = page.locator('#flow li.next:has(b:has-text("上班打卡")) [data-act=clockIn]');
  if (await punch.count()) {
    await punch.click();
    await page.waitForTimeout(80);
    ok(/上班打卡完成/.test(await toast(page)), '外場：班還沒開始先打卡');
  }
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
  // 請假那天有班、有人能代：列出備選／備用，「核准並找代班」一次做完（下週還沒排的日子就只有「核准」）
  const cover = page.locator('main [data-act=leave][data-cover="1"]');
  if (await cover.count()) {
    ok(/備選 \S+/.test(await page.locator('main .li:has([data-act=leave][data-cover="1"])').innerText()), '待核准的請假列出備選');
    await cover.click();
    await page.waitForTimeout(80);
    ok(/已核准，\S+ 代班/.test(await toast(page)), '核准請假並找代班');
  } else {
    await page.locator('main [data-act=leave][data-ok="1"]:not([data-cover])').click();
    await page.waitForTimeout(80);
    ok(/已核准請假/.test(await toast(page)), '核准請假');
  }
  // 換班：核准前再檢查代班同事接不接得了（時間重疊、請假、勞基法）；可上班時段只提醒
  const swRow = page.locator('main .li:has([data-act=swap][data-ok="1"])');
  ok(await swRow.count() === 1 && !(await swRow.locator('.chip.red').count()), '待核准的換班：代班同事接得了，有「核准」');
  // 代班同事後來被排了同一時段的班：只剩「退回」、寫原因（在複本上算，不動試用資料）
  const blk = await page.evaluate(() => {
    const { lS, lD, lv: V } = window.OS;
    const s2 = JSON.parse(JSON.stringify(lS));
    const w = s2.swaps.find((x) => x.st === 'pending');
    const sh = s2.shifts.find((x) => x.id === w.shift);
    s2.shifts.push({ id: 'zz', sid: w.to, date: sh.date, s: sh.s, e: sh.e });
    s2.rev += 1;
    const box = document.createElement('div');
    box.innerHTML = V.schedule(s2, lD);
    const row = box.querySelector(`.li:has([data-act=swap][data-id="${w.id}"])`);
    return { chip: (row.querySelector('.chip.red') || {}).textContent || '', okBtn: !!row.querySelector('[data-ok="1"]'), noBtn: !!row.querySelector('[data-ok="0"].p') };
  });
  ok(/不能接：時間重疊，核准不了/.test(blk.chip) && !blk.okBtn && blk.noBtn, `代班同事時間重疊：寫「${blk.chip}」、只剩退回`);
  await swRow.locator('[data-act=swap][data-ok="1"]').click();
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

  /* ---------- 4c. 五種版型圖表：瀑布圖、甘特圖、四象限、魚骨圖、組織圖 ---------- */
  await asRole('u1');
  await goView('finance');
  ok(await page.locator('.pl.wf .plr').count() === 8, '財務：損益是瀑布圖，8 段從營收扣到淨利');
  const wl = await page.locator('.pl.wf .plr .bar i').evaluateAll((is) => is.map((i) => [parseFloat(i.style.left), parseFloat(i.style.width)]));
  ok(Math.abs(wl[1][0] + wl[1][1] - (wl[0][0] + wl[0][1])) < 0.3 && Math.abs(wl[2][0] + wl[2][1] - wl[1][0]) < 0.3, '瀑布圖：食材從營收的尾巴扣、人力從食材剩下的地方扣');
  await asRole('u2');
  await goView('today');
  ok(await page.locator('#floor .gt .gr[role=row]').count() >= 5, '今天：現場出勤是甘特圖，每人一列');
  ok(await page.locator('#floor .gt .gw').count() >= 3, '甘特圖畫出實際打卡');
  await goView('advice');
  const qi = page.locator('#advq .qi').first();
  const qt = await qi.locator('.tt').innerText();
  await qi.click();
  await page.waitForTimeout(500);
  ok((await page.locator('.adv.flash h3').innerText().catch(() => '')) === qt, `四象限：點「${qt}」跳到那張建議卡`);
  await goView('cmp');
  ok(await page.locator('.fish .bn').count() >= 4, '客訴：魚骨圖至少 4 根骨頭（人、流程、食材、外部）');
  const fc = page.locator('[data-act=fishCat]');
  if (await fc.count() > 1) {
    const name = (await fc.nth(1).innerText()).replace(/\s*\d+$/, '');
    await fc.nth(1).click();
    ok((await page.locator('.fh b').innerText()) === name && await fc.nth(1).getAttribute('aria-pressed') === 'true', `魚骨圖切換到「${name}」`);
  }
  await goView('team');
  ok(await page.locator('#org .on').count() >= 5 && await page.locator('#org .on.me').count() === 1, '人員：組織圖列出每個人，自己有標記');
  await shot(page, 'demo-06b-組織圖');

  /* ---------- 4d. 一鍵排班：按下去直接演分析過程（預估 → 人力 → 排班 → 勞基法 → 完成），數字和排班頁一樣 ---------- */
  await asRole('u2');
  await goView('schedule');
  await page.locator('[data-act=week][data-w="1"]').click();
  await page.waitForSelector('[data-act=week][data-w="1"][aria-pressed=true]');
  const aaStep = () => page.evaluate(() => { const li = document.querySelector('#modal .aa-st li.on'); return li ? +li.dataset.st : -1; });
  await page.locator('#sch1 [data-act=auto]').click();
  await page.waitForSelector('#modal .aa');
  ok(await aaStep() === 0, '一鍵排班：排好直接打開分析過程，從「預估」開始');
  ok(await page.locator('#modal .aa-fd').count() === 7, '預估：一週 7 天各一根柱子');
  await page.waitForFunction(() => document.querySelector('#modal .aa-st li.on') && +document.querySelector('#modal .aa-st li.on').dataset.st === 2, null, { timeout: 8000 });
  await page.waitForFunction(() => +document.querySelector('#modal [data-n=n]').textContent > 3, null, { timeout: 8000 });
  const mid = await page.evaluate(() => ({ n: +document.querySelector('#modal [data-n=n]').textContent, on: document.querySelectorAll('#modal .aa-b.on').length, log: document.querySelector('#modal [data-log]').textContent }));
  ok(mid.on === mid.n && /週. \d\d:\d\d–\d\d:\d\d/.test(mid.log), `排班：班一個一個落進週表，計數和畫面上的班一樣（${mid.n}/${mid.on}），旁邊說明這個班為什麼排他`);
  await shot(page, 'demo-06c-一鍵排班-排班中', false);
  await page.locator('#modal [data-act=aaSkip]').click();
  await page.waitForSelector('#modal .aa.end');
  ok(await aaStep() === 4, '略過動畫：直接跳到「完成」');
  const R = await page.evaluate(() => window.OS.lS.autoRun);
  const fin = await page.evaluate(() => ({ n: +document.querySelector('#modal [data-n=n]').textContent, ok: document.querySelector('#modal [data-n=ok]').textContent, cost: document.querySelector('#modal [data-n=cost]').textContent, bars: document.querySelectorAll('#modal .aa-b.on').length, k: [...document.querySelectorAll('#modal .aa-k .v')].map((e) => e.textContent) }));
  ok(fin.n === R.res.shifts && fin.bars === R.res.shifts && +fin.ok === R.res.ok, `最後的計數＝這次排班的結果（${fin.n} 個班、${fin.ok}/${R.res.slots}）`);
  ok(fin.cost === fin.k[2], `排班過程算的成本和結果一樣（${fin.cost}）`);
  ok(await page.locator('#modal .aa-flow [data-act=publish]').count() === 1 && await page.locator('#modal .aa-flow [data-act=fill]').count() === 1, '完成：接下來的操作有一鍵配對、發布並通知');
  await shot(page, 'demo-06d-一鍵排班-完成', false);
  // 結果的數字點得開，和排班頁的 KPI 一樣
  await page.locator('#modal .aa-k button').nth(2).click();
  await page.waitForSelector('#modal .why');
  ok(/人力成本約/.test(await page.locator('#modal .calc').innerText()), '點結果的數字：看這次排班怎麼算');
  await page.keyboard.press('Escape');
  const pageCost = (await page.locator('.kpis .kpi').first().locator('.v').innerText()).trim();
  ok(pageCost === fin.k[2], `排班頁的人力成本＝分析過程的結果（${pageCost}）`);
  // 回去看第 3 步；排班頁可以重播
  ok(await page.locator('#sch1 [data-act=autoAnim]').count() === 1, '排班頁有「看排班過程」');
  await page.locator('#sch1 [data-act=autoAnim]').click();
  await page.waitForSelector('#modal .aa');
  await page.locator('#modal [data-act=aaStage][data-i="3"]').click();
  await page.waitForSelector('#modal .aa.end');
  ok(await aaStep() === 3 && await page.locator('#modal [data-pn="3"]').isVisible(), '點上面的步驟：跳到那一步看');
  ok(await page.locator('#modal .aa-law li').count() === 7, '勞基法：七條規則逐條列出結果');
  await page.keyboard.press('Escape');
  // 減少動態效果：不演，直接顯示結果
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#sch1 [data-act=autoAnim]').click();
  await page.waitForSelector('#modal .aa.end', { timeout: 1500 });
  ok(await aaStep() === 4, '減少動態效果：直接顯示結果');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  /* ---------- 4e. 每個員工點得開：看他的排班習慣（常上的班、星期幾幾點在班、上下班時間），和下週排的班比 ---------- */
  await page.locator('#sch1 [data-act=autoAnim]').click();
  await page.waitForSelector('#modal .aa');
  await page.locator('#modal [data-act=aaStage][data-i="1"]').click();
  await page.waitForSelector('#modal .aa.end');
  const cards = page.locator('#modal [data-pn="1"] .aa-pp[data-act=habit]');
  ok(await cards.count() === R.crew.length, `人力：每個人一張卡、點得開（${await cards.count()} 人）`);
  const card = cards.filter({ hasText: '黃雅婷' });
  ok(/常上 17:30–20:30/.test(await card.innerText()), '人力卡寫出平常的習慣（常上 17:30–20:30）');
  await card.click();
  await page.waitForSelector('#modal .hbt');
  const hb = await page.evaluate(() => ({
    who: document.querySelector('#modal .hb-hd b').textContent, rows: document.querySelectorAll('#modal .hb-row').length, cells: document.querySelectorAll('#modal .hb-row i').length,
    pp: document.querySelectorAll('#modal .hb-p').length, on: document.querySelector('#modal .hb-p.on') && document.querySelector('#modal .hb-p.on').textContent,
    top: document.querySelector('#modal .hb-pat b') && document.querySelector('#modal .hb-pat b').textContent, cmp: document.querySelectorAll('#modal .hb-cl li').length, focus: document.activeElement.classList.contains('hb-p'),
  }));
  const H = await page.evaluate(() => window.OS.live.habit(window.OS.lS, window.OS.lD.now, 'u8'));
  const X = await page.evaluate(() => window.OS.live.habitWeek(window.OS.lS, window.OS.lD.now, 'u2', 'u8', 1));
  ok(hb.who === '黃雅婷' && hb.rows === 7 && hb.cells === 7 * 13, '習慣頁：一週的習慣是 7 天 × 13 個小時');
  ok(hb.pp === R.crew.length && /黃雅婷/.test(hb.on) && hb.focus, '上面一排員工，現在選的是黃雅婷，焦點在她身上');
  ok(hb.top === '17:30–20:30' && H.top.n >= 23, `最常上的班：17:30–20:30（${H.top.n} 次，12/3 那班換給李佳穎代；看到哪天跟著今天的日期）｜畫面 ${hb.top}`);
  ok(hb.cmp === X.n && X.n > 0, `下週排的 ${X.n} 個班逐一和習慣比`);
  await shot(page, 'demo-06e-員工習慣', false);
  // 換人
  await page.locator('#modal .hb-p', { hasText: '吳俊傑' }).click();
  await page.waitForFunction(() => document.querySelector('#modal .hb-hd b').textContent === '吳俊傑');
  ok(/午短/.test(await page.locator('#modal .hb-pat li').first().innerText()), '點上面的名字換人：吳俊傑最常上午短');
  // 點數字看怎麼算，再回到習慣、回到排班過程
  await page.locator('#modal .hb-row .hb-dn').nth(5).click();
  await page.waitForSelector('#modal .why');
  ok(/週六/.test(await page.locator('#modal h2').innerText()) && await page.locator('#modal [data-act=whyHome]').count() === 1, '點星期幾：說明那天上了幾次、有「回吳俊傑的習慣」');
  await page.locator('#modal [data-act=whyHome]').click();
  await page.waitForSelector('#modal .hbt');
  ok((await page.locator('#modal .hb-hd b').innerText()) === '吳俊傑', '回到吳俊傑的習慣');
  await page.locator('#modal [data-act=habitBack]').click();
  await page.waitForSelector('#modal .aa.end');
  ok(await aaStep() === 1, '回排班過程：停在剛剛的「人力」');
  await page.locator('#modal [data-act=aaStage][data-i="4"]').click();
  ok(await page.locator('#modal .aa-pc').count() === R.crew.length, '完成：每個人排到的班，點名字看習慣');
  await page.locator('#modal .aa-pc').first().click();
  await page.waitForSelector('#modal .hbt');
  await page.locator('#modal [data-act=habitBack]').click();
  await page.waitForSelector('#modal .aa.end');
  ok(await aaStep() === 4, '從完成那一步點進去的，回來也在完成');
  await page.keyboard.press('Escape');
  // 排班頁的員工時段分析：點名字
  await page.locator('#pref .hb-nm').nth(1).click();
  await page.waitForSelector('#modal .hbt');
  ok(await page.locator('#modal [data-act=habitBack]').count() === 0 && await page.locator('#modal .hb-cmp').count() === 1, '排班頁的時段分析點名字：看習慣、和這週排的班比');
  await page.keyboard.press('Escape');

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
    ok(await ph.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `手機 ${name}：沒有橫向捲動`);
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

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(`試用模式端到端測試通過：${pages} 頁、${whys} 個數字說明、5 個時間 × 4 個角色`);
})().catch((e) => { console.error(e); process.exit(1); });
