// 數字說明覆蓋率＋互動質感端到端（index.html?demo=1，不碰伺服器）：
// 1. 單店 4 個角色 × 3 個時間、加盟總部 3 個角色、加盟店與直營店的員工，每一頁畫面上「有數字的字」都要點得開怎麼算，
//    而且每個點得開的數字都真的算得出來：有標題、有怎麼算、有原因，沒有 NaN／undefined。
// 2. 說明裡往下點有「說明路徑」，點路徑或「上一個」回得去；總部也一樣。
// 3. 滑鼠停一下有預覽，按下去就收起來；換時間後有變的數字閃一下、標出變多少，但不會混進數字的文字。
// 4. 鍵盤：Tab 到數字按 Enter 打開、Esc 關掉後焦點回到原本的數字。
// 5. 通知看得到（字和底色不同）、往下捲上方紅條還在、減少動態效果時不做動畫、手機不出現預覽也不用橫向捲動。
// 執行：node restaurant-os/tests/why.playwright.cjs
const path = require('path');
const { chromium, devices } = require('playwright');
const { fixClocks } = require('./e2e-clock.cjs');

const errors = [];
const ok = (cond, msg) => { if (!cond) errors.push(`斷言失敗：${msg}`); };

function startServer() {
  const express = require('express');
  const root = path.join(__dirname, '..', '..');
  const app = express();
  app.use('/restaurant-os', express.static(path.join(root, 'restaurant-os')));
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}
function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_/.test(m.text())) errors.push(`${who}: ${m.text()}`);
  });
}

// 畫面上有數字、卻點不開怎麼算的字；以及點得開但算不出來的數字
const scan = (page) => page.evaluate(() => {
  const W = '[data-act=why],[data-act=hqWhy]';
  const out = [];
  const walker = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.textContent.trim();
    if (!/\d/.test(t)) continue;
    const el = n.parentElement;
    if (el.closest(W) || el.closest('[data-nowhy]') || el.closest('input,select,textarea,option,.vh,script,style,.foot,h1 + p')) continue;
    const act = el.closest('[data-act]');
    if (act && !/^(go|why|hqWhy)$/.test(act.dataset.act)) continue; // 動作按鈕（核准、出貨…）不是數據
    // 純日期、時間、單號、版本
    if (/^(\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}|v\d+(\.\d+)?|[A-Z]{2,4}-\d+|PO-\d+)([\s、・（）()\-–~～]*(\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}|週.|（.）|v\d+(\.\d+)?))*[\s・]*$/.test(t)) continue;
    const sec = el.closest('section');
    const h2 = sec && sec.querySelector('h2') ? sec.querySelector('h2').childNodes[0].textContent.trim().slice(0, 14) : '';
    out.push(`點不開：${h2}｜<${el.tagName.toLowerCase()}> ${t.slice(0, 60)}`);
  }
  const seen = new Set();
  // 說明裡的「從這些數字來／會影響／相關的數字」也要點得開：一路往下追，每個只查一次
  const check = (key, fn, links) => {
    if (seen.has(key)) return;
    seen.add(key);
    let w = null;
    try { w = fn(); } catch (e) { out.push(`算不出來：${key} ${e.message}`); return; }
    if (!w) out.push(`算不出來：${key} 沒有說明`);
    else if (!w.title || !w.calc.length || !w.why.length) out.push(`說明不完整：${key}`);
    else if (/NaN|undefined|Infinity|\[object/.test(JSON.stringify(w))) out.push(`說明有錯字：${key}`);
    else links(w).forEach(([k, a]) => { const f2 = () => fn.again(k, a); f2.again = fn.again; check(`${k}~${a}`, f2, links); });
  };
  const OS = window.OS;
  if (OS.lS) {
    const one = (k, a) => OS.live.why(OS.lS, OS.lD, k, a);
    const links = (w) => [...(w.from || []), ...(w.to || [])].map((r) => [r.k, r.a]);
    document.querySelectorAll('main [data-act=why]').forEach((e) => { const f = () => one(e.dataset.k, e.dataset.a); f.again = one; check(`${e.dataset.k}~${e.dataset.a}`, f, links); });
  } else if (OS.lH) {
    const h = OS.lH;
    const one = (k, id) => OS.live.chain.why(h.meta, h.dash, k, id, h);
    const links = (w) => (w.rel || []).map((r) => [r.k, r.id]);
    document.querySelectorAll('main [data-act=hqWhy]').forEach((e) => { const f = () => one(e.dataset.k, e.dataset.id); f.again = one; check(`${e.dataset.k}~${e.dataset.id}`, f, links); });
  }
  return { bad: out, n: seen.size };
});

(async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/restaurant-os/index.html?demo=1`;
  const browser = fixClocks(await chromium.launch());
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  watch(page, '電腦');
  page.on('dialog', (d) => d.accept());
  const apiCalls = [];
  page.on('request', (r) => { if (/\/api\//.test(r.url())) apiCalls.push(r.url()); });

  const pressed = (sel) => page.waitForSelector(`${sel}[aria-pressed=true]`, { timeout: 15000 });
  const as = async (act, id) => { await page.locator(`#demo [data-act=${act}][data-id=${id}]`).click(); await pressed(`#demo [data-act=${act}][data-id=${id}]`); };
  const at = async (i) => { await page.locator(`#demo [data-act=demoTime][data-i="${i}"]`).click(); await pressed(`#demo [data-act=demoTime][data-i="${i}"]`); };
  const go = async (v) => { await page.evaluate((x) => { location.hash = x; }, v); await page.waitForSelector(`#nav a[href="#${v}"][aria-current=page]`); };
  const navs = () => page.$$eval('#nav a', (xs) => xs.map((a) => a.getAttribute('href').slice(1)));
  let pages = 0;
  let whys = 0;
  const sweep = async (tag) => {
    for (const v of await navs()) {
      await go(v);
      const r = await scan(page);
      pages += 1;
      whys += r.n;
      r.bad.slice(0, 5).forEach((b) => errors.push(`${tag} ${v}：${b}`));
    }
  };

  /* ---------- 1. 覆蓋率：每一頁的每個數字 ---------- */
  await page.goto(base);
  await page.waitForSelector('#demo [data-act=demoMe]');
  for (const i of [0, 1, 4]) {
    await at(i);
    for (const id of ['u1', 'u2', 'u4', 'u3']) { await as('demoMe', id); await sweep(`單店 時間${i} ${id}`); }
  }
  await page.locator('#demo [data-act=demoMode][data-v=chain]').click();
  await page.waitForSelector('main h1:has-text("總部總覽")', { timeout: 30000 });
  for (const id of ['h1', 'h2', 'h3']) { await as('demoHq', id); await sweep(`總部 ${id}`); }
  for (const s of ['s2', 's1']) {
    await as('demoStore', s);
    for (const id of ['u1', 'u2', 'u4']) { await as('demoMe', id); await sweep(`${s} ${id}`); }
  }
  ok(whys > 1500, `點得開的數字夠多（${whys}）`);

  /* ---------- 2. 總部說明路徑 ---------- */
  await as('demoStore', 'hq');
  await as('demoHq', 'h1'); // 剛剛最後是中央廚房（只有採購和文件兩頁），換回總監
  await go('hq');
  await page.locator('main .kpi[data-act=hqWhy]').first().click();
  await page.waitForSelector('#modal .why');
  const hqTitle = await page.locator('#modal h2').first().innerText();
  const rel = page.locator('#modal .lk');
  if (await rel.count()) {
    await rel.first().click();
    await page.waitForSelector('#modal .crumbs button[data-act=whyJump]');
    ok(await page.locator('#modal .crumbs button').count() === 1, '總部：往下點一層，路徑有 1 個');
    ok((await page.locator('#modal .crumbs button').first().innerText()).trim() === hqTitle.trim(), '總部：路徑第一個是剛剛的數字');
    await page.locator('#modal [data-act=hqWhyBack]').click();
    await page.waitForFunction((t) => document.querySelector('#modal h2') && document.querySelector('#modal h2').innerText.trim() === t, hqTitle.trim());
    ok(await page.locator('#modal .crumbs').count() === 0, '總部：上一個回到第一層，路徑消失');
  } else ok(false, '總部第一個數字的說明有相關數字可以點');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#modal', { state: 'hidden' });

  /* ---------- 3. 門市說明路徑、鍵盤 ---------- */
  await page.locator('#demo [data-act=demoMode][data-v=single]').click();
  await page.waitForSelector('#demo [data-act=demoMe][data-id=u2]');
  await as('demoMe', 'u2');
  await at(1);
  await go('today');
  const k = page.locator('main .kpi[data-act=why]').nth(1);
  await k.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('#modal .why');
  ok(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('box')), '鍵盤打開：焦點在說明框');
  const t0 = (await page.locator('#modal h2').first().innerText()).trim();
  ok(await page.locator('#modal .calc li').count() > 0, '說明有「怎麼算」');
  await page.locator('#modal .lk').first().click();
  await page.waitForSelector('#modal .crumbs');
  ok(await page.locator('#modal .box.swap').count() === 1, '換內容：說明框標成換頁（淡入，不是整個彈出）');
  const t1 = (await page.locator('#modal h2').first().innerText()).trim();
  if (await page.locator('#modal .lk').count()) {
    await page.locator('#modal .lk').first().click();
    await page.waitForFunction((n) => document.querySelectorAll('#modal .crumbs button').length === n, 2);
    const names = await page.locator('#modal .crumbs button').allInnerTexts();
    ok(names[0].trim() === t0 && names[1].trim() === t1, `路徑照點的順序（${names.join(' › ')}）`);
    await page.locator('#modal [data-act=whyBack]').click();
    await page.waitForFunction((t) => document.querySelector('#modal h2').innerText.trim() === t, t1);
    ok(await page.locator('#modal .box.swap.sb').count() === 1, '上一個：從左邊回來');
  }
  await page.locator('#modal .crumbs [data-act=whyJump][data-i="0"]').click();
  await page.waitForFunction((t) => document.querySelector('#modal h2').innerText.trim() === t, t0);
  ok(await page.locator('#modal .crumbs').count() === 0, '點路徑第一個：回到最開始，路徑消失');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#modal', { state: 'hidden' });
  ok(await page.evaluate(() => document.activeElement && document.activeElement.matches('.kpi[data-act=why]')), 'Esc 關掉：焦點回到原本的數字');

  /* ---------- 4. 懸停預覽 ---------- */
  await page.mouse.move(5, 890);
  await k.hover();
  await page.waitForSelector('.peek.on', { timeout: 3000 }).catch(() => {});
  const peek = await page.locator('.peek').innerText().catch(() => '');
  ok(peek.includes('點一下看怎麼算'), `滑鼠停一下有預覽（${peek.slice(0, 30)}）`);
  ok(await page.locator('.peek').getAttribute('aria-hidden') === 'true', '預覽不進讀屏（按下去才是完整說明）');
  const pr = await page.locator('.peek').boundingBox();
  const kr = await k.boundingBox();
  ok(pr && kr && (pr.y + pr.height <= kr.y + 1 || pr.y >= kr.y + kr.height - 1), '預覽不蓋住數字本身');
  await page.mouse.down();
  ok(await page.locator('.peek').isHidden(), '按下去預覽就收起來');
  await page.mouse.up();
  await page.waitForSelector('#modal .why');
  await page.keyboard.press('Escape');

  /* ---------- 5. 數字變動提示、通知、上方紅條 ---------- */
  await page.mouse.move(5, 890);
  const before = await page.locator('main .kpi .v').allInnerTexts();
  await at(3);
  await page.waitForTimeout(100);
  const after = await page.locator('main .kpi .v').allInnerTexts();
  const changed = after.filter((x, i) => x !== before[i]).length;
  ok(changed > 0, `換時間後有數字變了（${before.join('/')} → ${after.join('/')}）`);
  ok(await page.locator('main .kpi.chg').count() === changed, '有變的數字閃一下（沒變的不閃）');
  const dl = await page.locator('main .kpi .v[data-dlt]').evaluateAll((xs) => xs.map((x) => ({ d: x.dataset.dlt, t: x.innerText })));
  ok(dl.length > 0 && dl.every((x) => /^[+−]/.test(x.d) && !x.t.includes(x.d)), `標出變多少，不混進數字文字（${JSON.stringify(dl)}）`);
  const tc = await page.evaluate(() => { const t = document.getElementById('toast'); const s = getComputedStyle(t); return { on: t.classList.contains('on'), c: s.color, b: s.backgroundColor, text: t.textContent }; });
  ok(tc.on && tc.c !== tc.b, `通知看得到：字 ${tc.c}、底 ${tc.b}（${tc.text}）`);
  await go('finance');
  await page.evaluate(() => window.scrollTo(0, 2000));
  await page.waitForTimeout(50);
  ok(await page.evaluate(() => Math.round(document.querySelector('.top').getBoundingClientRect().top)) === 0, '往下捲：上方紅條還在');
  await go('today');
  await page.waitForTimeout(50);
  ok(await page.evaluate(() => document.querySelector('main').classList.contains('pg-in')), '換頁：內容淡入');
  ok(apiCalls.length === 0, `試用不碰伺服器（${apiCalls.slice(0, 2).join(', ')}）`);

  /* ---------- 6. 減少動態效果 ---------- */
  const calm = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' })).newPage();
  watch(calm, '減少動態');
  await calm.goto(base);
  await calm.waitForSelector('#demo [data-act=demoMe]');
  await calm.locator('#demo [data-act=demoTime][data-i="3"]').click();
  await calm.waitForSelector('#demo [data-act=demoTime][data-i="3"][aria-pressed=true]');
  ok(await calm.locator('main .kpi.chg, main .kpi .v[data-dlt]').count() === 0, '減少動態效果：數字不閃');
  ok(await calm.evaluate(() => !document.querySelector('main').classList.contains('pg-in')), '減少動態效果：換頁不淡入');
  await calm.locator('main .kpi[data-act=why]').first().click();
  await calm.waitForSelector('#modal .why');
  ok(await calm.evaluate(() => getComputedStyle(document.querySelector('#modal .box')).animationName) === 'none', '減少動態效果：說明框不彈出');
  await calm.close();

  /* ---------- 7. 手機 ---------- */
  const ph = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  watch(ph, '手機');
  await ph.goto(base);
  await ph.waitForSelector('#demo [data-act=demoMe]');
  ok(await ph.locator('.peek').count() === 0, '手機：沒有懸停預覽');
  await ph.locator('main .kpi[data-act=why]').nth(1).tap();
  await ph.waitForSelector('#modal .why');
  await ph.locator('#modal .lk').first().tap();
  await ph.waitForSelector('#modal .crumbs');
  ok(await ph.evaluate(() => { const b = document.querySelector('#modal .box'); return b.scrollWidth <= b.clientWidth + 1; }), '手機：有路徑的說明框不用橫向捲動');
  ok(await ph.evaluate(() => [...document.querySelectorAll('#modal .crumbs button')].every((b) => b.getBoundingClientRect().height >= 24)), '手機：路徑按鈕夠大（≥24px）');
  await ph.close();

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.slice(0, 40).join('\n')); console.error(`共 ${errors.length} 個問題`); process.exit(1); }
  console.log(`數字說明與互動端到端測試通過：${pages} 頁、${whys} 個數字說明（含說明裡往下點的，每個都有怎麼算和原因；畫面上 0 個數字點不開）、說明路徑、預覽、變動提示、鍵盤、減少動態、手機`);
})().catch((e) => { console.error(e); process.exit(1); });
