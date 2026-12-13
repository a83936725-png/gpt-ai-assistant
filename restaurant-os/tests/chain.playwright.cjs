// 加盟連鎖試用（index.html?demo=1&chain=1）端到端：總部＋3 家範例店。
// 總部四頁（總覽、門市、總部標準、加盟策略）和每個數字說明都打開；總部看到的權利金＝加盟店財務頁的那一筆；
// 分享設定真的會改變總部看得到的數字；總部公告發到每一家店的員工；開加盟店後新店套用總部標準；
// 時間往後撥時新店還在；單店 ↔ 加盟連鎖切換（單店設定頁有「開加盟店」按鈕和因素彙整）；手機不用橫向捲動；全程不碰伺服器。
// 執行：node restaurant-os/tests/chain.playwright.cjs [截圖資料夾]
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
  // 每一則提示都記下來：程式錯誤被接住後會變成提示（例如 Cannot read properties），最後檢查
  page.addInitScript(() => {
    window.__toasts = [];
    document.addEventListener('DOMContentLoaded', () => {
      const t = document.querySelector('#toast');
      new MutationObserver(() => window.__toasts.push(t.textContent)).observe(t, { childList: true, characterData: true, subtree: true });
    });
  });
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_/.test(m.text())) errors.push(`${who}: ${m.text()}`); });
}
const shot = async (page, name, full = true) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); };
const HQV = [['hq', '總部總覽'], ['hqStores', '門市'], ['hqBills', '對帳'], ['hqAudit', '巡店'], ['hqSupply', '中央採購'], ['hqLib', '菜單和 SOP'], ['hqStd', '總部標準'], ['hqTeam', '總部人員'], ['hqPlan', '加盟策略']];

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

  const toastHas = (re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#toast').textContent), re.source, { timeout: 15000 });
  const goView = async (v) => { await page.evaluate((x) => { location.hash = x; }, v); await page.waitForSelector(`#nav a[href="#${v}"][aria-current=page]`); };
  const toStore = async (id) => {
    await page.locator(`#demo [data-act=demoStore][data-id=${id}]`).click();
    await page.waitForSelector(`#demo [data-act=demoStore][data-id=${id}][aria-pressed=true]`);
  };
  const row = (short) => page.locator(`main table.hqt tbody tr:has(th:has-text("${short}"))`);
  const hqData = () => page.evaluate(() => {
    const meta = JSON.parse(localStorage.getItem('restaurant-os-demo-chain'));
    return { meta, at: localStorage.getItem('restaurant-os-demo-chain-at') };
  });

  /* ---------- 1. 直接進加盟連鎖試用：總部總覽 ---------- */
  await page.goto(`${base}?demo=1&chain=1`);
  await page.waitForSelector('main h1:has-text("總部總覽")', { timeout: 20000 });
  ok(!/chain=1/.test(page.url()) && /demo=1/.test(page.url()), '網址改回 ?demo=1（之後切換不會被網址蓋掉）');
  ok(/日日麵飯館 總部/.test(await page.locator('#store').innerText()), '標題列是品牌總部');
  ok(await page.locator('#demo [data-act=demoStore][data-id=hq][aria-pressed=true]').count() === 1, '試用列：在總部');
  ok(await page.locator('#demo [data-act=demoMode][data-v=single][aria-pressed=false]').count() === 1, '試用列：可以切回單店');
  ok(await page.locator('#demo [data-act=demoStore]').count() === 4, '試用列：總部＋3 家店');
  ok(await page.locator('#demo [data-act=demoMe]').count() === 0, '在總部時沒有門市角色');
  ok(await page.locator('#nav a').count() === 9, '總部管理的選單 9 項');
  ok(await page.locator('main table.hqt tbody tr').count() === 3, '各店比較 3 家');
  ok(await row('板橋店').locator('td.over').count() >= 1, '板橋店有超標（食材成本率）');
  ok(/未分享/.test(await row('板橋店').innerText()), '加盟店的淨利預設不分享');
  ok(!/未分享/.test(await row('信義店').innerText()), '直營店全部看得到');
  const flags = await page.locator('main .pn:has(h2:has-text("需要總部處理")) .li b').allInnerTexts();
  ok(flags.some((f) => /板橋店 食材成本率/.test(f)), `提醒：板橋店食材成本率（${flags.join('／')}）`);
  ok(flags.some((f) => /台中公益店 \d+ 件客訴超過期限/.test(f)), '提醒：台中公益店客訴逾期');
  ok(!flags.some((f) => /淨利率/.test(f)), '沒分享淨利時，總部不會有淨利提醒');
  await shot(page, 'chain-01-總部總覽');

  /* ---------- 2. 每一頁、每個數字說明 ---------- */
  let whys = 0;
  for (const [v, title] of HQV) {
    await goView(v);
    ok((await page.locator('main h1').innerText()).includes(title), `打開 ${title}`);
    const n = await page.locator('main [data-act=hqWhy]').count();
    for (let i = 0; i < n; i += 1) {
      await page.locator('main [data-act=hqWhy]').nth(i).click();
      const box = page.locator('#modal .why');
      ok(await box.isVisible(), `${title} 第 ${i + 1} 個數字說明打開`);
      ok(await box.locator('.calc li').count() >= 1, `${title} 第 ${i + 1} 個說明有算法`);
      await page.locator('#modal [data-act=close]').last().click();
      whys += 1;
    }
  }
  ok(whys >= 20, `總部的數字說明都打得開（${whys} 個）`);
  await goView('hq');
  await row('板橋店').locator('[data-k=food]').click();
  ok(/總部標準 35% 以內/.test(await page.locator('#modal .why').innerText()), '食材成本率說明：寫出總部標準');
  await page.locator('#modal [data-act=close]').last().click();
  await row('板橋店').locator('[data-k=net]').click();
  ok(/沒有分享淨利/.test(await page.locator('#modal .why').innerText()), '未分享的說明：講清楚是加盟主沒分享');
  await page.locator('#modal [data-act=close]').last().click();

  /* ---------- 3. 總部的權利金＝加盟店財務頁的那一筆 ---------- */
  const hqRoy = await page.evaluate(() => {
    const r = Array.from(document.querySelectorAll('main table.hqt tbody tr')).find((tr) => /板橋店/.test(tr.querySelector('th').textContent));
    return r.querySelector('[data-k=roy]').textContent;
  });
  await row('板橋店').locator('[data-k=roy]').click();
  await page.locator('#modal [data-act=hqStore]').click(); // 從說明「看這家店」
  await page.waitForSelector('#demo [data-act=demoStore][data-id=s2][aria-pressed=true]');
  ok(await page.locator('#demo [data-act=demoMe][data-id=u1][aria-pressed=true]:has-text("加盟主")').count() === 1, '看這家店＝加盟主的畫面');
  ok(/加盟店/.test(await page.locator('#store').innerText()), '標題列標示加盟店');
  await goView('finance');
  const fin = await page.evaluate(() => ({ roy: window.OS.lD.fin.royalty, deliv: window.OS.lD.fin.delivFee, fee: window.OS.lD.fin.fee, rev: window.OS.lD.month.rev }));
  ok(`NT$${fin.roy.toLocaleString('en-US')}` === hqRoy.trim(), `權利金一致：總部 ${hqRoy}、加盟店 ${fin.roy}`);
  ok(fin.roy === Math.round(fin.rev * 0.07), '權利金＝營收 × 7%（5%＋行銷基金 2%）');
  ok(fin.fee === fin.deliv + fin.roy, '抽成＋權利金＝外送抽成＋權利金');
  ok(/抽成＋權利金/.test(await page.locator('main').innerText()), '財務頁寫「抽成＋權利金」');
  await page.locator('main button:has-text("抽成＋權利金")').first().click();
  ok(/權利金/.test(await page.locator('#modal .why').innerText()), '財務頁的說明拆出權利金');
  await page.locator('#modal [data-act=close]').last().click();
  await shot(page, 'chain-02-板橋店-財務', false);
  await goView('settings');
  const card = await page.locator('main .pn:has(h2:has-text("經營方式"))').innerText();
  ok(/加盟店（加盟主 黃志明）/.test(card) && /不分享：淨利/.test(card), '加盟店設定頁：看得到總部看得到哪些');

  /* ---------- 4. 分享設定：打開「淨利」，總部就看得到、也會提醒 ---------- */
  await toStore('hq');
  await page.waitForSelector('main h1:has-text("總部")');
  await goView('hqStd');
  await page.locator('#hp-net').check();
  await page.locator('[data-act=hqPolicySave]').click();
  await toastHas(/總部標準已儲存/);
  await goView('hq');
  ok(!/未分享/.test(await row('板橋店').innerText()), '分享淨利後，總部看得到板橋店淨利');
  const flags2 = await page.locator('main .pn:has(h2:has-text("需要總部處理")) .li b').allInnerTexts();
  // 範例資料跟著今天的日期產生：叫貨日不同，板橋店月初可能小賺或小賠，但都低於總部標準（固定日期的虧損在 chain.test.js 驗）
  ok(flags2.some((f) => /板橋店 淨利率 -?\d/.test(f)), `分享後才發現板橋店淨利率低於總部標準（${flags2.join('／')}）`);
  await shot(page, 'chain-03-分享淨利之後');
  // 權利金改成 6%：加盟店的數字跟著變
  await goView('hqStd');
  await page.locator('#hp-roy').fill('6');
  await page.locator('[data-act=hqPolicySave]').click();
  await toastHas(/總部標準已儲存/);
  const roy6 = await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('restaurant-os-demo-chain')); const s = JSON.parse(localStorage.getItem('restaurant-os-demo-chain-s3')); return [m.policy.roy, s.fin.roy.pct]; });
  ok(roy6[0] === 6 && Math.abs(roy6[1] - 0.06) < 1e-9, '權利金 6% 套用到加盟店');
  await page.locator('#hp-roy').fill('99');
  await page.locator('[data-act=hqPolicySave]').click();
  await toastHas(/權利金.*0–15/);
  ok(true, '權利金超出範圍會擋下來');

  /* ---------- 5. 總部公告：每家店的員工都收到 ---------- */
  await page.locator('#hn-title').fill('冬季新品 12/15 上市');
  await page.locator('#hn-body').fill('牛肉湯麵改用新配方，請各店 12/14 前完成試做');
  await page.locator('[data-act=hqNoteSend]').click();
  await toastHas(/已發布到 3 家門市/);
  ok(/發布總部公告/.test(await page.locator('main').innerText()), '總部紀錄有這則公告');
  await toStore('s3');
  await page.locator('#demo [data-act=demoMe][data-id=u4]').click();
  await page.waitForSelector('#demo [data-act=demoMe][data-id=u4][aria-pressed=true]');
  await goView('today');
  ok(/冬季新品 12\/15 上市/.test(await page.locator('main').innerText()), '台中公益店的外場在今天頁看到總部公告');
  await page.locator('#who [data-act=inbox]').click();
  const inbox = await page.locator('#modal').innerText();
  ok(/冬季新品/.test(inbox) && /總部/.test(inbox), '通知裡有總部公告，發布者是總部');
  await page.locator('#modal [data-act=close]').last().click();
  await shot(page, 'chain-04-台中公益店-外場-總部公告', false);

  /* ---------- 6. 開加盟店：新店套用總部標準 ---------- */
  await toStore('hq');
  await goView('hqStores');
  await page.locator('main [data-act=hqOpen]').click();
  await page.locator('#modal [data-act=hqOpenSend]').click();
  await toastHas(/請填門市名稱/);
  await page.locator('#ho-name').fill('新竹店');
  await page.locator('#ho-owner').fill('陳先生');
  await page.locator('#modal [data-act=hqOpenSend]').click();
  await toastHas(/已開設 新竹店/);
  ok(await page.locator('main .store').count() === 4, '門市變成 4 家');
  ok(await page.locator('#demo [data-act=demoStore]').count() === 5, '試用列多了新竹店');
  await shot(page, 'chain-05-開加盟店之後');
  await page.locator('main .store:has(h2:has-text("新竹店")) [data-act=hqStore]').click();
  await page.waitForSelector('#demo [data-act=demoStore][data-id=s4][aria-pressed=true]');
  ok(await page.locator('#demo [data-act=demoMe]').count() === 1, '新店只有加盟主一個角色');
  ok(/新竹店/.test(await page.locator('#store').innerText()), '標題列是新竹店');
  const s4 = await page.evaluate(() => JSON.parse(localStorage.getItem('restaurant-os-demo-chain-s4')));
  ok(s4.tasks.length >= 10 && s4.docs.length >= 10 && s4.ing.length >= 10, `新店套用總部標準：任務 ${s4.tasks.length}、SOP ${s4.docs.length}、食材 ${s4.ing.length}`);
  ok(s4.fin.roy && Math.abs(s4.fin.roy.pct - 0.06) < 1e-9, '新加盟店照現在的總部標準收權利金');
  for (const v of ['today', 'finance', 'stock', 'settings']) { await goView(v); ok((await page.locator('main h1').count()) === 1, `新店 ${v} 頁打得開`); }
  ok(s4.notes.some((n) => n.by === 'hq' && /歡迎加入日日麵飯館/.test(n.title)), '新店收到總部的歡迎公告');

  /* ---------- 7. 時間往後撥：新店還在；往前會重新產生 ---------- */
  await toStore('hq');
  await page.locator('#demo [data-act=demoTime][data-i="4"]').click();
  await page.waitForSelector('#demo [data-act=demoTime][data-i="4"][aria-pressed=true]', { timeout: 20000 });
  ok((await hqData()).meta.stores.length === 4, '時間往後撥：新開的店還在');
  ok(await page.locator('main h1:has-text("總部")').count() === 1, '時間往後撥：還在總部');
  const d0 = dialogs;
  await page.locator('#demo [data-act=demoTime][data-i="0"]').click();
  await page.waitForSelector('#demo [data-act=demoTime][data-i="0"][aria-pressed=true]', { timeout: 20000 });
  ok(dialogs === d0 + 1, '時間往前要確認');
  ok((await hqData()).meta.stores.length === 3, '時間往前：重新產生回 3 家');

  /* ---------- 7b. 第二階段：對帳單、巡店、SOP 同步、中央採購、總部角色 ---------- */
  const toHq = async (mid) => {
    if (await page.locator('#demo [data-act=demoStore][data-id=hq][aria-pressed=true]').count() === 0) await toStore('hq');
    await page.locator(`#demo [data-act=demoHq][data-id=${mid}]`).click();
    await page.waitForSelector(`#demo [data-act=demoHq][data-id=${mid}][aria-pressed=true]`);
  };
  const asMe = async (sid) => { await page.locator(`#demo [data-act=demoMe][data-id=${sid}]`).click(); await page.waitForSelector(`#demo [data-act=demoMe][data-id=${sid}][aria-pressed=true]`); };
  await toHq('h1');
  await goView('hqBills');
  ok(await page.locator('main table.bills tbody tr').count() === 2, '對帳：2 家加盟店');
  ok(/加盟主有疑問/.test(await page.locator('main table.bills tbody tr:has(th:has-text("板橋店"))').innerText()), '板橋店對帳單有疑問');
  await page.locator('main [data-act=hqReplyOpen]').first().click();
  await page.fill('#br-note', '可以分兩期：12/10、12/25 各付一半');
  await page.locator('#modal [data-act=hqReplySend]').click();
  await toastHas(/已重開 1 家的 11 月對帳單/);
  await toStore('s2');
  await asMe('u1');
  await goView('finance');
  ok(/分兩期/.test(await page.locator('#hqbills').innerText()), '加盟主在財務頁看到總部的回覆');
  await page.locator('main [data-act=billOk]').click();
  await toastHas(/已確認 11 月對帳單/);
  await toHq('h1');
  await goView('hqBills');
  await page.locator('main [data-act=hqPayOpen]').first().click();
  const amt = Number(await page.inputValue('#bp-amt'));
  await page.fill('#bp-amt', String(Math.round(amt / 2)));
  await page.locator('#modal [data-act=hqPaySend]').click();
  await toastHas(/已登記，板橋店還差 NT\$/);
  await shot(page, 'chain-05b-對帳');
  // 巡店：信義店 1 項不合格 → 改善事項通知店長；確認板橋店等確認的那一項
  await goView('hqAudit');
  await page.locator('main tr:has(th:has-text("信義店")) [data-act=hqAuditOpen]').click();
  await page.locator('#modal input[name=au-b1][value=bad]').check();
  await page.fill('#au-n-b1', '冷藏冰箱 9 度');
  await page.locator('#modal [data-act=hqAuditSend]').click();
  await toastHas(/信義店 巡店完成：\d+ 分，1 項改善已通知店長/);
  await page.locator('main [data-act=hqFixOk]').first().click();
  await toastHas(/已結案/);
  // SOP：總部更新一份，3 家同步；板橋店員工按已讀
  await goView('hqLib');
  await page.locator('main [data-act=hqDocEdit][data-id="SOP-01"]').click();
  await page.fill('#hd-steps', `${await page.inputValue('#hd-steps')}\n開店前量冰箱溫度（4 度以下）`);
  await page.fill('#hd-chg', '開店前要量冰箱溫度');
  await page.locator('#modal [data-act=hqDocSend]').click();
  await toastHas(/已同步到 3 家：SOP-01/);
  await toStore('s2');
  await asMe('u4');
  await goView('sop');
  ok(/新版・請閱讀/.test(await page.locator('main').innerText()), '員工在知識中心看到總部更新');
  await page.locator('main [data-act=doc][data-id="SOP-01"]').click();
  await page.locator('#modal [data-act=docAck]').click();
  await toastHas(/已讀 SOP-01/);
  // 中央廚房：只有採購和 SOP，全部出貨；督導：4 頁、看不到對帳
  await toHq('h3');
  ok(await page.locator('#nav a').count() === 2, '中央廚房的選單 2 項');
  await goView('hqSupply');
  const ship = page.locator('main [data-act=hqShipAll]');
  if (await ship.count()) { await ship.click(); await toastHas(/已出貨 \d+ 家 \d+ 張/); }
  await toHq('h2');
  const supNav = await page.locator('#nav a').allInnerTexts();
  ok(supNav.length === 4 && !supNav.some((x) => /對帳/.test(x)), `督導的選單：${supNav.join(',')}`);
  ok(await page.locator('main table.hqt tbody tr').count() === 2, '督導只看負責的 2 家');
  await toHq('h1');

  /* ---------- 8. 加盟策略：因素彙整、準備度 ---------- */
  await goView('hqPlan');
  ok(await page.locator('main table.fac tbody tr').count() >= 10, '因素彙整 10 項以上');
  ok(await page.locator('main .pn:has(h2:has-text("準備度")) .li').count() === 7, '開放加盟前的準備度 7 項');
  await shot(page, 'chain-06-加盟策略');

  /* ---------- 9. 切回單店：設定頁有「開加盟店」按鈕和因素彙整 ---------- */
  await page.locator('#demo [data-act=demoMode][data-v=single]').click();
  await page.waitForSelector('#demo [data-act=demoMe]', { timeout: 20000 });
  await page.waitForSelector('#demo [data-act=demoMode][data-v=single][aria-pressed=true]');
  ok(await page.locator('#demo [data-act=demoStore]').count() === 0, '單店沒有門市切換');
  ok(await page.locator('#demo [data-act=demoMode][data-v=chain]').count() === 1, '單店的試用列可以切到加盟連鎖');
  ok(!/加盟/.test(await page.locator('#store').innerText()), '單店標題列不寫加盟');
  await page.locator('#demo [data-act=demoMe][data-id=u1]').click();
  await page.waitForSelector('#demo [data-act=demoMe][data-id=u1][aria-pressed=true]');
  await goView('settings');
  const mc = page.locator('main .pn:has(h2:has-text("經營方式"))');
  ok(/目前：單店/.test(await mc.innerText()), '單店設定頁：經營方式');
  ok(await mc.locator('.li').count() === 7, '單店設定頁：開放加盟前的準備度 7 項');
  await mc.locator('[data-act=factors]').click();
  ok(await page.locator('#modal table.fac tbody tr').count() >= 10, '單店也看得到因素彙整');
  await page.locator('#modal [data-act=close]').last().click();
  await shot(page, 'chain-07-單店設定-經營方式', false);
  await mc.locator('[data-act=demoMode][data-v=chain]').click();
  await page.waitForSelector('main h1:has-text("總部總覽")', { timeout: 20000 });
  ok(true, '單店的「開加盟店」按鈕 → 加盟連鎖試用');

  /* ---------- 10. 手機：總部各頁、門市都不用橫向捲動 ---------- */
  const phone = await browser.newContext({ ...devices['iPhone 13'] });
  const ph = await phone.newPage();
  watch(ph, '手機');
  ph.on('dialog', (d) => d.accept());
  await ph.goto(`${base}?demo=1&chain=1`);
  await ph.waitForSelector('main h1:has-text("總部總覽")', { timeout: 20000 });
  for (const [v, title] of HQV) {
    await ph.evaluate((x) => { location.hash = x; }, v);
    await ph.waitForSelector(`#nav a[href="#${v}"][aria-current=page]`);
    ok(await ph.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `手機 ${title}：沒有橫向捲動`);
  }
  const right = await ph.locator('#demo button').evaluateAll((bs) => Math.max(...bs.map((b) => b.getBoundingClientRect().right)));
  ok(right <= 390, `手機：試用列每個按鈕都在畫面內（${Math.round(right)}）`);
  await ph.evaluate(() => { location.hash = 'hq'; });
  await shot(ph, 'chain-08-手機-總部總覽');
  await ph.locator('#demo [data-act=demoStore][data-id=s2]').click();
  await ph.waitForSelector('#demo [data-act=demoStore][data-id=s2][aria-pressed=true]');
  ok(await ph.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '手機 板橋店：沒有橫向捲動');
  const right2 = await ph.locator('#demo button').evaluateAll((bs) => Math.max(...bs.map((b) => b.getBoundingClientRect().right)));
  ok(right2 <= 390, `手機 板橋店：試用列每個按鈕都在畫面內（${Math.round(right2)}）`);
  await shot(ph, 'chain-09-手機-板橋店', false);
  const badPh = (await ph.evaluate(() => window.__toasts)).filter((t) => /Cannot|undefined|null|TypeError|NaN/.test(t));
  ok(!badPh.length, `手機：提示裡沒有程式錯誤（${badPh.slice(0, 3).join('／')}）`);
  await phone.close();

  /* ---------- 11. 不碰伺服器；離開試用清乾淨 ---------- */
  ok(apiCalls.length === 0, `加盟連鎖試用沒有呼叫伺服器（${apiCalls.slice(0, 3).join(', ')}）`);
  const bad = (await page.evaluate(() => window.__toasts)).filter((t) => /Cannot|undefined|null|TypeError|NaN/.test(t));
  ok(!bad.length, `提示裡沒有程式錯誤（${bad.slice(0, 3).join('／')}）`);
  await page.locator('#who [data-act=account]').click();
  await page.locator('#modal [data-act=demoExit]').click();
  await page.waitForSelector('[data-form=setup]');
  ok(await page.evaluate(() => !Object.keys(localStorage).some((x) => x.startsWith('restaurant-os-demo'))), '離開試用：清掉總部和各店的試用資料');
  ok(await page.locator('a[href="?demo=1&chain=1"]').count() >= 1, '開通畫面有「試用加盟連鎖」');

  await browser.close();
  server.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(`加盟連鎖試用端到端測試通過：總部 9 頁、${whys} 個數字說明、開加盟店、分享設定、總部公告、對帳收款、巡店改善、SOP 同步、中央廚房出貨、總部角色、單店 ↔ 加盟切換`);
})().catch((e) => { console.error(e); process.exit(1); });
