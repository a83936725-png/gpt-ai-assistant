// 整個流程端到端：照「教學」頁的順序，從一家空白的店走到做行銷（單機模式 ?local=1：資料只在瀏覽器，不碰伺服器）。
// 1. 開通（不放範例）→ 今天頁提醒「開店設定還差幾步」→ 教學頁「下一步」一路按下去：
//    門市資料 → 員工帳號（3 位員工＋1 位店長）→ 可上班時段 → 一次放 4 個檔（食材清單、配方、日結、每道菜銷售；故意亂放，系統照順序匯）
//    → 固定成本 → 開店設定全部打勾。
// 2. 每週：發問卷 → 員工登入（改 PIN）填問卷「想多排一點」→ 店長照問卷排班 → 發布。
// 3. 每天：員工打卡、任務打勾；打烊三步（盤點 → 日結 → 照建議叫貨）。
// 4. 有空：菜單分析、建議、行銷（推薦有成本、先做便宜的）→ 開始一個活動。
// 執行：node restaurant-os/tests/flow.playwright.cjs [截圖資料夾]
//   正式網站：FLOW_BASE=https://…/restaurant-os/ node restaurant-os/tests/flow.playwright.cjs（只允許 GET，其他請求一律擋掉）
const path = require('path');
const { chromium, devices } = require('playwright');
const { fixClocks } = require('./e2e-clock.cjs');

const shots = process.argv[2];
const BASE = process.env.FLOW_BASE || '';
const errors = [];
const blocked = [];
const ok = (cond, msg) => { if (!cond) errors.push(`斷言失敗：${msg}`); };

function startServer() {
  const express = require('express');
  const root = path.join(__dirname, '..', '..');
  const app = express();
  app.use('/restaurant-os', express.static(path.join(root, 'restaurant-os')));
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}
async function guard(ctx) {
  // 正式網站只讀：不是 GET、或是排程／LINE webhook 的請求一律擋掉
  await ctx.route('**/*', (route) => {
    const r = route.request();
    if (r.method() !== 'GET' || /\/(cron|line|webhook)\b/i.test(r.url())) { blocked.push(`${r.method()} ${r.url()}`); return route.abort(); }
    return route.continue();
  });
}
function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_|favicon/.test(m.text())) errors.push(`${who}: ${m.text()}`);
  });
  page.on('dialog', (d) => d.accept());
}
const shot = async (page, name, full = true) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); };
// 按下去，等提示出現（單機模式：動作在瀏覽器裡做完就提示）
async function act(page, sel) {
  await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await page.locator(sel).first().click();
  await page.waitForFunction(() => document.getElementById('toast').textContent.trim() !== '', null, { timeout: 8000 });
  await page.waitForTimeout(60);
  return page.locator('#toast').innerText();
}
const go = async (page, v) => { await page.evaluate((h) => { location.hash = h; }, v); await page.waitForFunction((h) => document.querySelector(`#nav a[href="#${h}"][aria-current]`), v); };
const guide = (page) => page.evaluate(() => { const { live: L, lS: st, lD: D } = window.OS; return L.guide(st, D).map((x) => ({ k: x.k, ph: x.ph, done: x.done, opt: x.opt })); });
const done = async (page, k) => (await guide(page)).find((x) => x.k === k).done;
// 教學頁：按某一步的按鈕（去填／去看）
async function fromGuide(page, k) {
  await go(page, 'guide');
  await page.locator(`main #g-${k} .ga button`).click();
  await page.waitForTimeout(150);
}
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
    ok(/PIN/.test(await act(page, '[data-act=pinSave]')), `${name} 改 PIN`);
  }
}
async function logout(page) {
  await page.locator('#who [data-act=account]').click();
  await page.locator('#modal [data-act=logout]').click();
  await page.waitForSelector('[data-act=pick]');
}
const csv = (rows) => Buffer.from(`﻿${rows.map((r) => r.join(',')).join('\r\n')}\r\n`, 'utf8');

(async () => {
  const server = BASE ? null : await startServer();
  const root = BASE || `http://127.0.0.1:${server.address().port}/restaurant-os/`;
  const url = `${root}index.html?local=1`;
  const browser = fixClocks(await chromium.launch());
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  if (BASE) await guard(ctx);
  const page = await ctx.newPage();
  watch(page, '老闆');
  const t0 = Date.now();

  /* ---------- 1. 開通一家空白的店 ---------- */
  await page.goto(url);
  await page.waitForSelector('[data-form=setup]');
  await page.fill('#su-store', '日日麵飯館 信義店');
  await page.fill('#su-name', '林老闆');
  await page.fill('#su-pin', '567800');
  await page.fill('#su-pin2', '567800');
  await page.locator('#su-sample').uncheck();
  await page.locator('[data-form=setup] button[type=submit]').click();
  await page.waitForSelector('#nav a');
  ok(await page.locator('#nav a[href="#guide"]').count() === 1, '選單有「教學」');
  await page.waitForSelector('main #guidetop');
  const top = (await page.locator('main #guidetop').innerText()).replace(/\s+/g, ' ');
  ok(/開店設定還差 \d+ 步/.test(top) && /下一步：門市資料/.test(top), `今天頁提醒開店設定：${top.replace(/\s+/g, ' ').slice(0, 60)}`);
  await shot(page, 'f01-today-blank');
  await go(page, 'guide');
  const g0 = await guide(page);
  ok(g0.filter((x) => x.ph === 'set' && !x.opt && x.done).length <= 1, '空白的店：開店設定幾乎都還沒做');
  ok(/下一步/.test(await page.locator('main #g-store').innerText()), '教學頁：第一步是門市資料');
  await shot(page, 'f02-guide-blank');

  // ① 門市資料
  await fromGuide(page, 'store');
  await page.waitForSelector('#set-target');
  await page.fill('#set-target', '60000');
  await page.fill('#set-base', '200');
  ok(/已儲存/.test(await act(page, '[data-act=settings]')), '儲存門市資料');
  ok(await done(page, 'store'), '門市資料打勾');

  // ② 員工帳號：3 位員工＋1 位店長
  await fromGuide(page, 'staff');
  await page.waitForSelector('main [data-act=staffNew]');
  const people = [
    { name: '王小美', title: '外場兼職', area: 'floor', ft: '0', pin: '258000' },
    { name: '陳大廚', title: '廚師', area: 'kitchen', ft: '1', pin: '369000' },
    { name: '林小芳', title: '外場兼職', area: 'floor', ft: '0', pin: '147000' },
    { name: '張店長', title: '店長', area: 'manager', ft: '1', pin: '741000', role: 'manager' },
  ];
  for (const p of people) {
    await page.locator('main [data-act=staffNew]').first().click();
    await page.fill('#sf-name', p.name);
    await page.fill('#sf-title', p.title);
    if (p.role) await page.selectOption('#sf-role', p.role);
    await page.selectOption('#sf-area', p.area);
    await page.selectOption('#sf-ft', p.ft);
    await page.fill('#sf-pin', p.pin);
    ok(/已|新增/.test(await act(page, '#modal [data-act=staffSave]')), `新增 ${p.name}`);
  }
  ok(await done(page, 'staff'), '員工帳號打勾');

  // ③ 可上班時段：每個人改一天
  await fromGuide(page, 'avail');
  const sids = await page.evaluate(() => window.OS.live.crew(window.OS.lS).map((s) => s.id));
  for (const sid of sids) {
    await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
    await page.selectOption(`main select[data-avail="6"][data-sid="${sid}"]`, sid === sids[0] ? 'pm' : 'all');
    await page.waitForFunction(() => document.getElementById('toast').textContent.trim() !== '');
  }
  ok(await done(page, 'avail'), '可上班時段打勾');

  // ④⑤⑥ 一次放 4 個檔（故意亂放：配方在食材清單前面）→ 系統照建議的順序排 → 全部匯入
  const today = await page.evaluate(() => window.OS.live.clock().date);
  const back = (k) => page.evaluate(([d, n]) => window.OS.live.addDays(d, -n), [today, k]);
  const ings = [['食材', '單位', '進價', '安全量', '標準量', '目前庫存', '供應商', '叫貨單位'],
    ['牛腱', 'kg', '380', '4', '10', '6', '東昇肉品', '1'], ['拉麵條', '包', '28', '12', '30', '20', '麵條行', '5'],
    ['豬五花', 'kg', '260', '3', '8', '5', '東昇肉品', '1'], ['白米', 'kg', '45', '10', '25', '18', '米行', '5'],
    ['青菜', 'kg', '60', '2', '6', '3', '菜市場', '1'], ['雞腿', '支', '42', '15', '40', '25', '東昇肉品', '10']];
  const recipes = [['菜名', '食材', '用量', '售價'],
    ['紅燒牛肉麵', '牛腱', '0.12', '200'], ['紅燒牛肉麵', '拉麵條', '1', ''], ['紅燒牛肉麵', '青菜', '0.03', ''],
    ['滷肉飯', '豬五花', '0.08', '60'], ['滷肉飯', '白米', '0.15', ''],
    ['雞腿飯', '雞腿', '1', '130'], ['雞腿飯', '白米', '0.15', ''], ['雞腿飯', '青菜', '0.05', ''],
    ['燙青菜', '青菜', '0.2', '40']];
  const days = [['日期', '營業額', '單數', '內用', '外帶', '外送']];
  const sales = [['日期', '品項', '數量', '金額']];
  for (let k = 14; k >= 1; k -= 1) {
    const d = await back(k);
    const n = 180 + ((k * 37) % 50);
    days.push([d.replace(/-/g, '/'), String(n * 105), String(n), String(n * 60), String(n * 30), String(n * 15)]);
    [['紅燒牛肉麵', 0.32, 200], ['滷肉飯', 0.38, 60], ['雞腿飯', 0.22, 130], ['燙青菜', 0.18, 40]].forEach(([nm, r, p]) => { const q = Math.round(n * r); sales.push([d, nm, String(q), String(q * p)]); });
  }
  await fromGuide(page, 'ing');
  await page.waitForSelector('main .head [data-act=impOpen]');
  await page.locator('main .head [data-act=impOpen]').click();
  await page.waitForSelector('#modal #imp-file', { state: 'attached' });
  await page.setInputFiles('#modal #imp-file', [
    { name: 'recipes.csv', mimeType: 'text/csv', buffer: csv(recipes) },
    { name: 'sales-items.csv', mimeType: 'text/csv', buffer: csv(sales) },
    { name: 'ingredients.csv', mimeType: 'text/csv', buffer: csv(ings) },
    { name: 'day-close.csv', mimeType: 'text/csv', buffer: csv(days) },
  ]);
  await page.waitForSelector('#modal [data-act=impAll]');
  const q = await page.locator('#modal #imp-q').innerText();
  ok(/全部匯入（4 張）/.test(q), `4 個檔都可以匯入：${q.replace(/\s+/g, ' ').slice(0, 160)}`);
  const order = await page.locator('#modal #imp-q [data-act=impPick] b').allInnerTexts();
  ok(order.join() === 'ingredients.csv,recipes.csv,day-close.csv,sales-items.csv', `照建議的順序排：${order.join('→')}`);
  ok(/等食材清單先匯入/.test(q), '配方：標出要等食材清單先匯入');
  await shot(page, 'f03-import-4-files', false);
  ok(/全部匯入：4 張表/.test(await act(page, '#modal [data-act=impAll]')), '全部匯入 4 張表');
  await page.locator('#modal [data-act=close]').first().click().catch(() => {});
  const S1 = await page.evaluate(() => { const st = window.OS.lS; return { ing: st.ing.length, menu: (st.menu || []).length, rec: (st.menu || []).every((m) => Object.keys(m.rec || {}).length), sales: Object.keys(st.sales).length, items: Object.keys(st.items || {}).length, imports: (st.imports || []).length }; });
  ok(S1.ing === 6 && S1.menu === 4 && S1.rec && S1.sales === 14 && S1.items === 14 && S1.imports === 4, `匯入結果：${JSON.stringify(S1)}`);
  ok(await done(page, 'ing') && await done(page, 'menu') && await done(page, 'hist'), '食材、配方、日結都打勾');

  // ⑦ 固定成本（老闆）
  await fromGuide(page, 'fixed');
  await page.waitForSelector('#fixed .fx-n');
  await page.locator('#fixed .fx-n').first().fill('房租');
  await page.locator('#fixed .fx-a').first().fill('90000');
  ok(/固定成本|已儲存/.test(await act(page, '[data-act=finSave]')), '儲存固定成本');
  ok(await done(page, 'fixed'), '固定成本打勾');
  const g1 = await guide(page);
  ok(g1.filter((x) => x.ph === 'set' && !x.opt).every((x) => x.done), `開店設定全部打勾：${g1.filter((x) => x.ph === 'set' && !x.opt && !x.done).map((x) => x.k)}`);
  await go(page, 'today');
  ok(!(await page.locator('main #guidetop').count()), '設定做完，今天頁不再提醒');
  await go(page, 'guide');
  ok(/都完成了/.test(await page.locator('main .kpis').innerText()), '教學頁：開店設定都完成了');
  await shot(page, 'f04-guide-setup-done');

  /* ---------- 2. 每週：問卷 → 員工填 → 照問卷排班 → 發布 ---------- */
  await fromGuide(page, 'survey');
  await page.waitForSelector('main #survey [data-act=svSendOpen]');
  await page.locator('main #survey [data-act=svSendOpen]').click();
  ok(/問卷已發出/.test(await act(page, '#modal [data-act=svSend]')), '發問卷');
  ok(await done(page, 'survey'), '問卷打勾');
  await logout(page);
  // 員工：第一次登入改 PIN → 教學頁（員工版）→ 填問卷「想多排一點」→ 打卡、任務打勾
  await login(page, url, '王小美', '258000', '864200');
  await go(page, 'guide');
  const gs = await guide(page);
  ok(gs.some((x) => x.k === 'pin' && x.done) && gs.some((x) => x.k === 'avail' && !x.done), '員工的教學：PIN 改好了、問卷還沒填');
  await fromGuide(page, 'avail');
  await page.waitForSelector('main #survey [data-act=svFillOpen]');
  await page.locator('main #survey [data-act=svFillOpen]').click();
  await page.waitForSelector('#modal #sv-want');
  await page.selectOption('#modal #sv-want', '1');
  ok(/已送出/.test(await act(page, '#modal [data-act=svFillSend]')), '員工填問卷（想多排一點）');
  ok(/想多排一點/.test(await page.locator('main #survey').innerText()), '員工看到自己勾了「想多排一點」');
  ok(await done(page, 'avail'), '員工的問卷打勾');
  await go(page, 'today');
  ok(/上班/.test(await act(page, 'main [data-act=clockIn]')), '員工臨時上班打卡');
  await page.locator('main [data-task]').first().check();
  await page.waitForTimeout(150);
  ok(await page.locator('main [data-task]').first().isChecked(), '任務打勾');
  await shot(page, 'f05-staff-today', false);
  await logout(page);
  // 老闆：照問卷排班 → 發布
  await login(page, url, '林老闆', '567800');
  await fromGuide(page, 'pub');
  await page.waitForSelector('main #survey [data-act=svRun]');
  ok(/照問卷排好/.test(await act(page, 'main #survey [data-act=svRun]')), '照問卷排班');
  await page.waitForSelector('main [data-act=publish]:not([disabled])');
  ok(/發布/.test(await act(page, 'main [data-act=publish]')), '發布下週班表');
  ok(await done(page, 'pub'), '發布打勾');
  const want = await page.evaluate(() => { const st = window.OS.lS; const mon = window.OS.live.svMon(window.OS.live.clock()); const sv = st.survey[mon]; const me = st.staff.find((s) => s.name === '王小美'); return { want: sv.ans[me.id] && sv.ans[me.id].want, n: st.shifts.filter((x) => x.sid === me.id && x.date >= mon).length }; });
  ok(want.want === 1 && want.n > 0, `問卷的「想多排一點」存起來、也排到班：${JSON.stringify(want)}`);
  await shot(page, 'f06-schedule-published');

  /* ---------- 3. 每天：打烊三步 ---------- */
  await fromGuide(page, 'close');
  await page.waitForSelector('main #flow [data-act=closeStep]');
  await page.locator('main #flow [data-act=closeStep]').first().click();
  await page.waitForSelector('#modal [data-count]');
  const cnt = await page.locator('#modal [data-count]').count();
  for (let i = 0; i < cnt; i += 1) await page.locator('#modal [data-count]').nth(i).fill(String([5, 18, 4, 15, 2, 20][i] ?? 1));
  ok(/盤點/.test(await act(page, '#modal [data-act=count]')), '打烊三步①盤點');
  await page.waitForSelector('#modal #cm-rev');
  await page.fill('#modal #cm-rev', '21800');
  await page.fill('#modal #cm-orders', '205');
  ok(/日結|已/.test(await act(page, '#modal [data-act=closeSend]')), '打烊三步②日結');
  await page.waitForTimeout(200);
  if (await page.locator('#modal [data-act=orderAllSend]').count()) ok(/叫貨/.test(await act(page, '#modal [data-act=orderAllSend]')), '打烊三步③照建議叫貨');
  ok(await done(page, 'close'), '打烊三步打勾');
  await shot(page, 'f07-closed', false);

  /* ---------- 4. 有空：菜單分析、建議、行銷 ---------- */
  await fromGuide(page, 'mix');
  await page.waitForSelector('main #mix');
  const mix = await page.locator('main #mix').innerText();
  ok(/招牌|人氣但薄利|好賺但少人點|考慮調整/.test(mix), '菜單分析有分類');
  await shot(page, 'f08-menu-mix', false);
  await go(page, 'advice');
  ok(await page.locator('main .adv, main .empty').count() > 0, '建議頁');
  await fromGuide(page, 'mkt');
  await page.waitForSelector('main #mklib');
  const mk = await page.locator('main').innerText();
  ok(/線上活動/.test(mk) && /線下活動/.test(mk) && /先從成本低的做起/.test(mk), '行銷頁：線上、線下活動和「先做成本低的」提醒');
  const recCost = await page.locator('main #mkt .mkr, main #mkt .chip').allInnerTexts();
  ok(recCost.some((t) => /免費|千元內|五千內|要預算/.test(t)), '推薦都寫了成本');
  await page.locator('main [data-act=campOpen][data-id]').first().click();
  await page.waitForSelector('#modal #cp-mk');
  ok(/成本：/.test(await page.locator('#modal #cp-info').innerText()), '開始活動：寫出成本');
  ok(/開始|已/.test(await act(page, '#modal [data-act=campSend]')), '開始一個活動');
  ok(await done(page, 'mkt'), '行銷打勾');
  await go(page, 'guide');
  const gEnd = await guide(page);
  await shot(page, 'f09-guide-end');
  ok(gEnd.filter((x) => !x.opt && !x.done).every((x) => ['recv', 'adv', 'open', 'mix'].includes(x.k)), `走完一輪：還沒打勾的只剩要看當天狀況的：${gEnd.filter((x) => !x.opt && !x.done).map((x) => x.k)}`);

  // 手機：教學頁不用橫向捲動
  const ph = await browser.newContext({ ...devices['iPhone 13'] });
  if (BASE) await guard(ph);
  const mp = await ph.newPage();
  watch(mp, '手機');
  await mp.goto(`${root}index.html?demo=1#guide`);
  await mp.waitForSelector('#demo [data-act=demoMe]');
  await mp.locator('#demo [data-act=demoMe][data-id=u2]').click();
  await go(mp, 'guide');
  await mp.waitForSelector('main ol.guide');
  ok(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '手機：教學頁不用橫向捲動');
  await shot(mp, 'f10-guide-phone');
  await ph.close();

  console.log(`整個流程走完：${((Date.now() - t0) / 1000).toFixed(1)} 秒${BASE ? `（${BASE}，擋下 ${blocked.length} 個非 GET 請求）` : ''}`);
  await browser.close();
  if (server) server.close();
  if (BASE && blocked.length) console.log('擋下：', blocked.slice(0, 5).join('\n'));
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('flow.playwright：全部通過');
})().catch((e) => { console.error(e); process.exit(1); });
