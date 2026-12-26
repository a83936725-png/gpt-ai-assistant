// 第二十二輪端到端（index.html?demo=1，不碰伺服器）：
// 1. 問卷：店長提醒沒填的、幫員工填（自訂時間）、照問卷排班（排出來的班都在填的時間內）、點得開排班結果；員工改自己的問卷；#survey 連結。
// 2. 匯入：選檔案（UTF-8 CSV 每道菜銷售、Big5 CSV 日結、Excel 班表〔日期序號、時間小數〕）、貼上、拖進頁面、範本下載、舊版 .xls（兩張工作表一次匯入）、復原。
// 3. 庫存：照建議叫貨、記經驗、新增／刪除菜色、說的或打字盤點帶入表格。
// 4. 建議頁行銷：推薦、策略庫、開始活動、結束活動。首頁「今日預估」說用途、排班頁「人力成本」說清楚。
// 5. 員工看不到叫貨建議、匯入；拖檔案進來不會打開匯入。手機版對話框不用橫向捲動。
// 執行：node restaurant-os/tests/plus.playwright.cjs [截圖資料夾]
const path = require('path');
const zlib = require('zlib');
const iconv = require('iconv-lite');
const { chromium, devices } = require('playwright');
const { fixClocks } = require('./e2e-clock.cjs');
const makeXls = require('./xls-make.cjs');
const L_addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const shots = process.argv[2];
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
const shot = async (page, name, full = false) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: full }); };

/* ---------- 做一個真的 .xlsx（zip＋XML），測試讀 Excel ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const local = [];
  const central = [];
  let off = 0;
  Object.entries(files).forEach(([name, text]) => {
    const raw = Buffer.from(text, 'utf8');
    const data = zlib.deflateRawSync(raw);
    const nm = Buffer.from(name, 'utf8');
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    local.push(h, nm, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, nm);
    off += 30 + nm.length + data.length;
  });
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...local, cd, e]);
}
function xlsx(rows) {
  const ss = [];
  const si = (s) => { let i = ss.indexOf(s); if (i < 0) { ss.push(s); i = ss.length - 1; } return i; };
  const col = (j) => String.fromCharCode(65 + j);
  const sheet = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => (typeof v === 'number' ? `<c r="${col(j)}${i + 1}"><v>${v}</v></c>` : `<c r="${col(j)}${i + 1}" t="s"><v>${si(v)}</v></c>`)).join('')}</row>`).join('');
  return zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="班表" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${ss.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`,
  });
}
const serial = (date) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse('1899-12-30T00:00:00Z')) / 86400000);

(async () => {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/restaurant-os/index.html`;
  const browser = fixClocks(await chromium.launch());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  watch(page, '電腦');
  page.on('dialog', (d) => d.accept());
  const apiCalls = [];
  page.on('request', (r) => { if (/\/api\//.test(r.url())) apiCalls.push(r.url()); });

  const toast = () => page.locator('#toast').innerText();
  const waitToast = async (re, msg) => {
    try { await page.waitForFunction((s) => new RegExp(s).test(document.querySelector('#toast').textContent), re.source, { timeout: 8000 }); ok(true, msg); } catch (e) { ok(false, `${msg}（提示：${await toast()}）`); }
  };
  const asRole = async (sid) => {
    await page.locator(`#demo [data-act=demoMe][data-id=${sid}]`).click();
    await page.waitForSelector(`#demo [data-act=demoMe][data-id=${sid}][aria-pressed=true]`);
  };
  const goView = async (v) => { await page.evaluate((x) => { location.hash = x; }, v); await page.waitForTimeout(80); };
  const modalOpen = () => page.locator('#modal').isVisible();
  const closeModal = async () => { if (await modalOpen()) await page.keyboard.press('Escape'); };
  const E = (fn, arg) => page.evaluate(fn, arg);

  await page.goto(`${base}?demo=1`);
  await page.waitForSelector('#demo [data-act=demoMe]');
  const info = await E(() => { const L = window.OS.live; const D = window.OS.lD; return { today: D.now.date, mon: L.svMon(D.now), old: L.addDays(D.now.date, -150) }; });

  /* ---------- 0. 首頁和排班頁的說明 ---------- */
  await goView('today');
  ok(/排班、備料、叫貨都用這個/.test(await page.locator('main .kpi:has-text("今日預估")').first().innerText()), '今日預估說用途：排班、備料、叫貨');
  await page.locator('main .kpi:has-text("今日預估")').first().click();
  ok(/這個數字拿來做三件事/.test(await page.locator('#modal').innerText()), '今日預估的說明：拿來做三件事');
  await closeModal();
  await goView('schedule');
  ok(await page.locator('main .kpi:has-text("人力成本（照班表算的薪資）")').count() === 1, '排班頁：人力成本寫清楚是照班表算的薪資');

  /* ---------- 1. 問卷（店長） ---------- */
  const sv = page.locator('main #survey');
  ok(await sv.count() === 1, '排班頁有問卷那一段');
  ok(/已填 5\/7/.test(await sv.locator('h2').innerText()), '問卷：已填 5/7');
  await sv.locator('[data-act=svRemind]').click();
  await waitToast(/已提醒 2 人/, '提醒沒填的 2 人');
  await sv.locator('[data-act=svFillOpen][data-sid]').first().click();
  ok(/幫.+填/.test(await page.locator('#modal h2').innerText()), '幫員工填問卷的對話框');
  ok(await page.locator('#modal [data-svd]').count() === 7, '一週 7 天都要選');
  await page.locator('#modal [data-svd="2"]').selectOption('custom');
  ok(await page.locator('#modal .svd:nth-child(3) .svc').isVisible(), '選自訂時間才出現幾點到幾點');
  await page.locator('#modal [data-svs="2"]').selectOption(String(11 * 60));
  await page.locator('#modal [data-sve="2"]').selectOption(String(15 * 60));
  await page.locator('#modal [data-svd="4"]').selectOption('off');
  await page.locator('#modal #sv-max').fill('16');
  await page.locator('#modal #sv-note').fill('週五要回診');
  await shot(page, 'plus-01-幫員工填問卷');
  await page.locator('#modal [data-act=svFillSend]').click();
  await waitToast(/已送出/, '幫填的問卷送出');
  ok(/已填 6\/7/.test(await sv.locator('h2').innerText()), '問卷：已填 6/7');
  ok(/11:00–15:00/.test(await sv.innerText()), '問卷表格顯示自訂的 11:00–15:00');
  // 照問卷排班
  await sv.locator('[data-act=svRun]').click();
  await waitToast(/照問卷排好 \d+ 個班/, '照問卷排班');
  ok(await page.locator('main [data-act=week][data-w="1"][aria-pressed=true]').count() === 1, '排完切到下週');
  const runLink = page.locator('main #survey button.lnk:has-text("照問卷排了")');
  ok(await runLink.count() === 1, '問卷那段寫出照問卷排了幾個班');
  await runLink.click();
  ok(/照問卷排班/.test(await page.locator('#modal').innerText()), '排班結果點得開怎麼算');
  await closeModal();
  const outside = await E((mon) => {
    const { live: L, sched: Sch } = window.OS;
    const v = L.view(window.OS.lS, window.OS.lD.now, window.OS.lD.me.id);
    const sh = Sch.shifts(v, 1);
    return { n: sh.length, bad: sh.filter((x) => !window.OS.availOk(Sch.avOf(v, 1), x.sid, x.d, x.s, x.e)).length, mon: v.dates[1][0] === mon };
  }, info.mon);
  ok(outside.mon && outside.n > 20 && outside.bad === 0, `照問卷排的 ${outside.n} 個班都在填的時間內（${outside.bad} 個不在）`);
  await shot(page, 'plus-02-照問卷排班', true);
  // #survey 連結：店長捲到問卷那段
  await goView('today');
  await goView('survey');
  ok(await page.locator('#nav a[href="#schedule"][aria-current=page]').count() === 1, '#survey 打開排班頁');

  /* ---------- 2. 問卷（員工） ---------- */
  await asRole('u4');
  await goView('schedule');
  const mine = page.locator('main .sv-me');
  ok(await mine.count() === 1 && /已填/.test(await mine.innerText()), '員工看到自己填過的問卷');
  ok(await page.locator('main [data-act=svRun], main [data-act=svRemind]').count() === 0, '員工沒有排班、提醒的按鈕');
  await mine.locator('[data-act=svFillOpen]').click();
  ok(await page.locator('#modal [data-svd="2"]').inputValue() === 'pm', '帶入上次填的（週三只能晚）');
  await page.locator('#modal [data-svd="0"]').selectOption('off');
  await page.locator('#modal [data-act=svFillSend]').click();
  await waitToast(/已送出/, '員工改問卷');
  ok(/週一 不行/.test(await mine.innerText()), '改完顯示週一不行');
  // 員工：沒有匯入、叫貨建議、記經驗、新增菜色
  await goView('stock');
  ok(await page.locator('main #plan').count() === 0, '員工看不到叫貨建議');
  ok(await page.locator('main #menu').count() === 1, '員工看得到菜單與配方');
  ok(await page.locator('main [data-act=menuOpen], main [data-act=impOpen]').count() === 0, '員工不能改菜單、不能匯入');
  await E(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['食材,實盤\n牛腱,1\n'], 'x.csv', { type: 'text/csv' }));
    document.body.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  ok(!(await modalOpen()), '員工把檔案拖進來不會打開匯入');

  /* ---------- 3. 匯入（店長） ---------- */
  await asRole('u2');
  await goView('sales');
  ok(await page.locator('main #dish').count() === 1, '報表頁有每道菜銷售');
  ok(/近 7 天 [\d.]+ 份/.test(await page.locator('main #dish h2').innerText()), '每道菜銷售：近 7 天幾份');
  ok(await page.locator('main #imports').count() === 1, '報表頁有匯入紀錄');
  const openImp = async () => { await page.locator('main .head [data-act=impOpen]').click(); await page.waitForSelector('#modal #imp-drop'); };
  // a. UTF-8 CSV：每道菜銷售（沒有日期欄、有新的菜、有合計列）
  await openImp();
  await page.setInputFiles('#imp-file', { name: '商品銷售報表.csv', mimeType: 'text/csv', buffer: Buffer.from('﻿商品名稱,數量,銷售額\r\n紅燒牛肉麵,35,"7,000"\r\n麻辣臭豆腐,12,1440\r\n合計,47,8440\r\n', 'utf8') });
  await page.waitForSelector('#modal #imp-prev b');
  let prev = await page.locator('#modal #imp-prev').innerText();
  ok(/每道菜銷售/.test(prev), '自動判斷是每道菜銷售');
  ok(/菜單會新增：麻辣臭豆腐/.test(prev), '預覽列出會新增的菜');
  ok(await page.locator('#modal #imp-date').count() === 1, '沒有日期欄：要選哪一天');
  ok(/合計列/.test(prev), '合計列標成略過');
  ok(await page.locator('#modal #imp-go').innerText() === '匯入 2 列', '匯入按鈕寫幾列');
  await shot(page, 'plus-03-匯入預覽');
  await page.locator('#modal #imp-go').click();
  await waitToast(/已匯入每道菜銷售 2 列，略過 1 列，菜單新增 1 道/, '匯入每道菜銷售');
  ok(/商品銷售報表\.csv/.test(await page.locator('main #imports').innerText()), '匯入紀錄有這個檔案');
  // b. Big5 CSV：日結
  await openImp();
  const old = info.old.replace(/-/g, '/');
  await page.setInputFiles('#imp-file', { name: '日結.csv', mimeType: 'text/csv', buffer: iconv.encode(`日期,營業額,單數,內用,外帶,外送\r\n${old},"41,000",201,22000,11000,8000\r\n`, 'big5') });
  await page.waitForSelector('#modal #imp-prev b');
  prev = await page.locator('#modal #imp-prev').innerText();
  ok(/日結/.test(prev) && /營業額＝「營業額」/.test(prev), 'Big5 的 CSV 讀得出中文表頭');
  await page.locator('#modal #imp-go').click();
  await waitToast(/已匯入日結 1 列/, '匯入 Big5 日結');
  ok(await E((d) => window.OS.lS.sales[d] && window.OS.lS.sales[d].rev, info.old) === 41000, '日結寫進去了（41,000）');
  // c. Excel：下週的班表（日期序號、時間是小數）
  await openImp();
  const d0 = info.mon;
  await page.setInputFiles('#imp-file', { name: '班表.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx([['下週班表'], ['日期', '員工', '上班', '下班'], [serial(d0), '王小美', 6 / 24, 8 / 24], [serial(d0), '路人甲', 0.25, 0.5]]) });
  await page.waitForSelector('#modal #imp-prev b');
  prev = await page.locator('#modal #imp-prev').innerText();
  ok(/班表/.test(prev) && /表頭在第 2 列/.test(prev), 'Excel：判斷是班表，表頭在第 2 列');
  ok(/對不到的名字：路人甲/.test(prev), 'Excel：列出對不到的員工');
  await page.locator('#modal #imp-go').click();
  await waitToast(/已匯入班表 1 列，略過 1 列/, '匯入 Excel 班表');
  ok(await E((d) => window.OS.lS.shifts.some((x) => x.date === d && x.s === 360 && x.e === 480 && x.draft), d0), 'Excel 的班變成下週草稿 06:00–08:00');
  // d. 貼上（從 Excel 複製的是 tab 分隔）：盤點 → 匯入 → 復原
  await openImp();
  await page.locator('#modal #imp-paste').fill('品項\t數量\n牛腱\t6.5\n拉麵條\t22\n');
  await page.waitForSelector('#modal #imp-prev b');
  ok(/盤點/.test(await page.locator('#modal #imp-prev').innerText()), '貼上：名字是食材就判斷成盤點');
  await page.locator('#modal #imp-go').click();
  await waitToast(/已匯入盤點 2 列/, '貼上的盤點匯入');
  const beefNow = await E(() => window.OS.lS.ing.find((i) => i.id === 'beef').stock);
  ok(beefNow === 6.5, '牛腱庫存變 6.5');
  await page.locator('main #imports [data-act=impUndo]').first().click();
  await waitToast(/已復原/, '復原匯入');
  ok(await E(() => window.OS.lS.ing.find((i) => i.id === 'beef').stock) !== 6.5, '復原後牛腱庫存改回來');
  ok(/已復原/.test(await page.locator('main #imports .li').first().innerText()), '匯入紀錄標成已復原');
  // e. 拖進頁面
  await goView('stock');
  await E(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['食材,實盤\n牛腱,7\n'], '盤點.csv', { type: 'text/csv' }));
    document.body.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
    window.__drag = document.body.classList.contains('dragging');
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  ok(await E(() => window.__drag), '拖進來時整頁出現「放開就匯入」');
  await page.waitForSelector('#modal #imp-prev b');
  ok(/盤點\.csv/.test(await page.locator('#modal #imp-prev').innerText()), '把檔案拖進任何一頁就打開匯入並預覽');
  ok(!(await E(() => document.body.classList.contains('dragging'))), '放開後提示消失');
  // f. 範本下載、舊版 .xls
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#modal [data-act=impTpl][data-v=shifts]').click()]);
  ok(dl.suggestedFilename() === 'restaurant-template-shifts.csv', `下載班表範本（${dl.suggestedFilename()}）`);
  const tpl = require('fs').readFileSync(await dl.path(), 'utf8');
  ok(tpl.startsWith('﻿日期,員工,上班,下班'), '範本有 BOM（Excel 打開不亂碼）和表頭');
  // 舊版 Excel（.xls），一個檔裡兩張工作表：盤點＋日結 → 一次全部匯入
  const old2 = L_addDays(info.old, 1);
  await page.setInputFiles('#imp-file', { name: '舊報表.xls', mimeType: 'application/vnd.ms-excel', buffer: makeXls({ sheets: [{ name: '日結', rows: [['日期', '營業額', '單數'], [{ date: old2 }, 39500, 190]] }, { name: '盤點', rows: [['品項', '數量'], ['牛腱', 5.5]] }] }) });
  await page.waitForSelector('#modal #imp-q .impq');
  const q = await page.locator('#modal #imp-q').innerText();
  ok(/1 個檔案、2 張表/.test(q) && /舊報表\.xls・日結/.test(q) && /舊報表\.xls・盤點/.test(q), '舊版 .xls 讀得出來，每張工作表一項');
  await page.locator('#modal [data-act=impAll]').click();
  await waitToast(/全部匯入：2 張表、2 列/, '舊版 .xls 兩張表一次匯入');
  ok(await E((d) => window.OS.lS.sales[d] && window.OS.lS.sales[d].rev, old2) === 39500, '.xls 的日結寫進去了（39,500）');
  ok(await E(() => window.OS.lS.ing.find((i) => i.id === 'beef').stock) === 5.5, '.xls 的盤點寫進去了（牛腱 5.5）');
  await closeModal();

  /* ---------- 4. 庫存：叫貨建議、記經驗、菜單、說的盤點 ---------- */
  await goView('stock');
  ok(await page.locator('main #plan').count() === 1, '店長看得到叫貨建議');
  ok(await page.locator('main #plan tbody tr').count() >= 10, '每項食材一列');
  ok(/多叫 10%/.test(await page.locator('main #plan tr:has-text("牛腱")').innerText()), '牛腱：老手經驗多叫 10%');
  ok(/習慣 ×1\.10/.test(await page.locator('main #plan tr:has-text("雞腿")').innerText()), '雞腿：照習慣 ×1.10');
  await page.locator('main #plan tr:has-text("牛腱") [data-act=why]').first().click();
  ok(/建議/.test(await page.locator('#modal').innerText()), '叫貨建議點得開怎麼算');
  await closeModal();
  await shot(page, 'plus-04-叫貨建議', true);
  await page.locator('main #plan tr:has-text("青菜") [data-act=tipOpen]').click();
  await page.locator('#modal #tp-adj').fill('15');
  await page.locator('#modal #tp-tip').fill('颱風前一天多叫');
  await page.locator('#modal [data-act=tipSend]').click();
  await waitToast(/已記下 青菜 的叫貨經驗/, '記經驗');
  ok(/多叫 15%・颱風前一天多叫/.test(await page.locator('main #plan tr:has-text("青菜")').innerText()), '青菜顯示多叫 15% 和備註');
  if (await page.locator('main [data-act=planOpen]').count()) {
    await page.locator('main [data-act=planOpen]').first().click();
    const n = await page.locator('#modal [data-plan]').count();
    ok(n > 0, `照建議叫貨：${n} 項`);
    await page.locator('#modal [data-pnote]').first().fill('週末多叫');
    await page.locator('#modal [data-act=planSend]').click();
    await waitToast(/已叫 \d+ 項/, '照建議叫貨送出');
    ok(await E(() => window.OS.lS.pos.some((p) => p.note === '週末多叫' && p.sug != null)), '叫貨單記下建議量和備註');
  } else ok(false, '試用資料應該有要叫的貨');
  // 菜單：新增 → 改 → 刪除
  await page.locator('main #menu [data-act=menuOpen]:not([data-id])').click();
  await page.locator('#modal #mn-name').fill('牛肉炒飯');
  await page.locator('#modal #mn-price').fill('160');
  await page.locator('#modal [data-reci]').first().selectOption('beef');
  await page.locator('#modal [data-recq]').first().fill('0.08');
  await page.locator('#modal [data-act=recAdd]').click();
  ok(await page.locator('#modal .recl').count() === 3, '再加一項配方');
  await page.locator('#modal [data-reci]').nth(1).selectOption('rice');
  await page.locator('#modal [data-recq]').nth(1).fill('0.2');
  await page.locator('#modal [data-act=menuSend]').click();
  await waitToast(/已儲存 牛肉炒飯/, '新增菜色');
  ok(/牛腱 0\.08kg、白米 0\.2kg/.test(await page.locator('main #menu tr:has-text("牛肉炒飯")').innerText()), '菜單顯示配方');
  await page.locator('main #menu tr:has-text("牛肉炒飯") [data-act=menuOpen]').click();
  await page.locator('#modal [data-act=menuDel]').click();
  await waitToast(/已刪除 牛肉炒飯/, '刪除菜色');
  // 說的或打字盤點
  await page.locator('main [data-act=countOpen]').first().click();
  ok(await page.locator('#modal .say').count() === 1, '盤點對話框有「用說的或打字」');
  await page.locator('#modal #ct-say').fill('牛腱三點五公斤、拉麵條二十，雞腿80支 青菜一斤半');
  await page.locator('#modal [data-act=sayFill]').click();
  ok(await page.locator('#modal [data-count=beef]').inputValue() === '3.5', '說的盤點：牛腱 3.5');
  ok(await page.locator('#modal [data-count=noodle]').inputValue() === '20', '說的盤點：拉麵條 20');
  ok(await page.locator('#modal [data-count=leg]').inputValue() === '80', '說的盤點：雞腿 80');
  ok(await page.locator('#modal [data-count=veg]').inputValue() === '0.9', '說的盤點：青菜一斤半＝0.9 kg');
  ok(/帶入 4 項/.test(await page.locator('#modal #say-out').innerText()), '說的盤點：顯示帶入幾項');
  await shot(page, 'plus-05-說的盤點');
  await closeModal();

  /* ---------- 5. 行銷 ---------- */
  await goView('advice');
  ok(await page.locator('main #mktTop .li').count() >= 1, '建議頁有前幾個行銷推薦，連到行銷頁');
  await goView('mkt');
  const mk = page.locator('main #mkt');
  ok(await mk.count() === 1, '行銷頁有推薦和活動成效');
  ok(await mk.locator('[data-act=why]').count() >= 3, '推薦和活動成效都點得開');
  ok(/IG 廣告＋招牌菜短影音/.test(await mk.innerText()), '活動成效列出 IG 廣告');
  ok(/先從成本低的做起/.test(await mk.locator('.tipbox').innerText()), '提醒先做成本低的');
  const lib = page.locator('main #mklib');
  const cols = await lib.locator('.mkcol h3').allInnerTexts();
  ok(cols.length === 2 && /線上活動/.test(cols[0]) && /線下活動/.test(cols[1]), '活動分線上、線下兩欄');
  ok(await lib.locator('.mkli').count() >= 12, '可以做的活動：線上＋線下至少 12 個');
  ok(await lib.locator('.mkli [data-act=why]').count() === await lib.locator('.mkli').count(), '每個活動的成本都點得開');
  const TIER = ['免費', '千元內', '五千內', '要預算'];
  for (const col of await lib.locator('.mkcol').all()) {
    const t = (await col.locator('.mkr .chip').evaluateAll((cs) => cs.map((c) => c.textContent))).filter((x) => TIER.includes(x)).map((x) => TIER.indexOf(x));
    ok(t.length >= 6 && t[0] === 0 && t.every((x, i) => !i || x >= t[i - 1]), `活動照成本由低到高排、第一個是免費的（${t.join(',')}）`);
  }
  await lib.locator('.mkli details summary').first().click();
  ok(await lib.locator('.mkli details[open] ol li').count() >= 2, '每個活動寫了怎麼做');
  await mk.locator('.list').first().locator('[data-act=campOpen]').first().click();
  ok(await page.locator('#modal #cp-mk').inputValue() !== '', '從推薦開始：策略帶入');
  ok(/成本/.test(await page.locator('#modal').innerText()), '開始活動前寫出成本');
  await page.locator('#modal #cp-cost').fill('500');
  await page.locator('#modal [data-act=campSend]').click();
  await waitToast(/已記錄活動/, '開始行銷活動');
  ok(await E(() => window.OS.lS.exp.some((x) => x.cat === 'mkt' && x.amt === 500)), '活動花費記到支出');
  await mk.locator('[data-act=campEnd]').first().click();
  await waitToast(/已結束/, '結束活動');
  await shot(page, 'plus-06-行銷', true);

  ok(apiCalls.length === 0, `試用模式不碰伺服器（${apiCalls.length} 次）`);

  /* ---------- 6. 手機 ---------- */
  const mctx = await browser.newContext({ ...devices['iPhone 13'] });
  const mp = await mctx.newPage();
  watch(mp, '手機');
  await mp.goto(`${base}?demo=1#schedule`);
  await mp.waitForSelector('main #survey');
  const wide = () => mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(await wide() <= 0, '手機排班頁（含問卷）不用橫向捲動');
  await mp.locator('main #survey [data-act=svFillOpen][data-sid]').first().click();
  ok(await wide() <= 0, '手機問卷對話框不用橫向捲動');
  await mp.keyboard.press('Escape');
  await mp.evaluate(() => { location.hash = 'sales'; });
  await mp.waitForSelector('main #imports');
  await mp.locator('main .head [data-act=impOpen]').click();
  ok(await wide() <= 0, '手機匯入對話框不用橫向捲動');
  await mp.keyboard.press('Escape');
  await mp.evaluate(() => { location.hash = 'stock'; });
  await mp.waitForSelector('main #plan');
  ok(await wide() <= 0, '手機庫存頁（叫貨建議表在框裡捲）不用橫向捲動');
  if (shots) await mp.screenshot({ path: `${shots}/plus-07-手機問卷.png` });
  await mctx.close();

  // 行事曆：店長看全店的月曆、點日子、篩選、固定事項打勾、下載手機行事曆檔；員工只看自己的班；老闆多了報稅、勞健保
  await asRole('u2');
  await goView('cal');
  await page.waitForSelector('main #calgrid');
  const DAY0 = await E(() => window.OS.lD.now.date);
  const md0 = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  ok(await page.locator('#nav a[href="#cal"]').innerText() === '行事曆', '選單有「行事曆」');
  ok(await page.locator('main .calg .cd').count() % 7 === 0 && await page.locator('main .calg .cd.td').count() === 1, '月曆一週 7 格，今天有標出來');
  ok((await page.locator('main #calday h2').innerText()).includes(md0(DAY0)), '預設看今天');
  ok(await page.locator('main #calday .li').count() >= 1, '今天有事（班、到貨…）');
  const svDay = await E(() => { const L = window.OS.live; const e = L.calRange(window.OS.lS, window.OS.lD, window.OS.lD.now.date, L.addDays(window.OS.lD.now.date, 14)).find((x) => x.kind === 'sv'); return e ? e.date : null; });
  if (svDay && await page.locator(`main .calg [data-act=calDay][data-v="${svDay}"]`).count()) {
    await page.locator(`main .calg [data-act=calDay][data-v="${svDay}"]`).click();
    ok((await page.locator('main #calday h2').innerText()).includes(md0(svDay)) && /問卷截止/.test(await page.locator('main #calday').innerText()), `點 ${md0(svDay)}：問卷截止`);
    ok(await page.locator(`main .calg [data-v="${svDay}"]`).evaluate((e) => e === document.activeElement), '點完焦點還在那一格');
  }
  await page.locator('main [data-act=calF][data-v=rt]').click();
  ok(await page.locator('main .calg .e:not(.g-rt)').count() === 0 && await page.locator('main .calg .e.g-rt').count() > 0, '只看固定事項');
  const mEnd = await E(() => { const L = window.OS.live; const ym = window.OS.lD.now.date.slice(0, 7); return `${ym}-${String(L.calLast(ym)).padStart(2, '0')}`; });
  await page.locator(`main .calg [data-act=calDay][data-v="${mEnd}"]`).click();
  const done0 = page.locator('main #calday [data-act=calDone][data-id=mo-count]');
  ok(await done0.count() === 1 && !(await done0.getAttribute('data-undo')), `${md0(mEnd)} 月底盤點有「完成」按鈕`);
  await done0.click();
  await page.waitForSelector('main #calday [data-act=calDone][data-id=mo-count][data-undo]');
  ok(/完成/.test(await toast()) && /已完成/.test(await page.locator('main #calday').innerText()), '打勾：提示、標成已完成');
  await page.locator('main [data-act=calF][data-v=all]').click();
  await page.locator('main [data-act=calMon][data-v="1"]').click();
  const nextYm = await E(() => window.OS.live.calMonAdd(window.OS.lD.now.date.slice(0, 7), 1));
  ok((await page.locator('main .calnav b').innerText()) === `${+nextYm.slice(0, 4)} 年 ${+nextYm.slice(5)} 月` && await page.locator('main [data-act=calMon][data-v="0"]').count() === 1, '下個月，有「回到這個月」');
  await page.locator('main [data-act=calMon][data-v="0"]').click();
  ok(!/繳勞保/.test(await page.locator('main #calrt').innerText()) && /月底盤點庫存/.test(await page.locator('main #calrt').innerText()), '店長的固定事項有盤點、沒有老闆的勞健保');
  const [calDl] = await Promise.all([page.waitForEvent('download'), page.locator('main [data-act=calIcs]').click()]);
  const icsText = require('fs').readFileSync(await calDl.path(), 'utf8');
  ok(calDl.suggestedFilename() === `calendar-${DAY0.replace(/-/g, '')}.ics` && icsText.startsWith('BEGIN:VCALENDAR') && /RRULE:FREQ=MONTHLY;BYMONTHDAY=-1/.test(icsText), `下載行事曆檔（${calDl.suggestedFilename()}）`);
  await shot(page, 'plus-09-行事曆-店長', true);
  await asRole('u3');
  await goView('cal');
  await page.waitForSelector('main #calgrid');
  ok(await page.locator('main #calrt').count() === 0 && await page.locator('main [data-act=calF]').count() === 0, '員工沒有固定事項和篩選');
  ok(await page.locator('main .calg .e').evaluateAll((es) => es.every((e) => e.classList.contains('g-sched'))), '員工的月曆只有班表相關的事');
  await asRole('u1');
  await goView('cal');
  await page.waitForSelector('main #calrt');
  ok(/繳勞保.*健保.*勞退/.test(await page.locator('main #calrt').innerText()) && /營業稅申報/.test(await page.locator('main #calrt').innerText()), '老闆的固定事項有勞健保、營業稅');

  // 國定假日：時間固定在 12/22（二）中午，這週有 12/25 行憲紀念日、下週有 1/1 元旦
  {
    const hctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const hp = await hctx.newPage();
    await hp.clock.setFixedTime(new Date('2026-12-22T04:15:00Z'));
    watch(hp, '國定假日');
    hp.on('dialog', (d) => d.accept());
    await hp.goto(`${base}?demo=1`);
    await hp.waitForSelector('#demo [data-act=demoMe]');
    const hRole = async (sid) => { await hp.locator(`#demo [data-act=demoMe][data-id=${sid}]`).click(); await hp.waitForSelector(`#demo [data-act=demoMe][data-id=${sid}][aria-pressed=true]`); };
    const hView = async (v) => { await hp.evaluate((x) => { location.hash = x; }, v); await hp.waitForSelector(`#nav a[href="#${v}"][aria-current=page]`); };
    await hRole('u2');
    await hView('today');
    ok(/國定假日 12\/25（五） 行憲紀念日（還有 3 天）・排了 \d+ 人，工資加倍多付 NT\$[\d,]+/.test(await hp.locator('main #holiUp').innerText()), '今天頁：3 天後的國定假日、排了幾人、多付多少');
    await hView('cal');
    const c25 = hp.locator('main .calg .cd.hol[data-v="2026-12-25"]');
    ok(await c25.count() === 1 && (await c25.locator('.hn').innerText()) === '行憲紀念日', '月曆：12/25 紅字、寫行憲紀念日');
    await c25.click();
    ok(/國定假日：行憲紀念日/.test(await hp.locator('main #calday').innerText()) && /多付 NT\$/.test(await hp.locator('main #calday').innerText()), '點 12/25：那天的國定假日和多付的錢');
    await hp.locator('main #calday [data-k=holi]').click();
    await hp.waitForSelector('#modal:visible');
    const hm = await hp.locator('#modal').innerText();
    ok(/國定假日：行憲紀念日/.test(hm) && /加倍 [\d.]+ 小時 × 時薪/.test(hm) && /勞基法第 37 條/.test(hm) && /第 39 條/.test(hm), '說明：每個人加倍幾小時、多付多少、勞基法');
    await hp.keyboard.press('Escape');
    await hView('schedule');
    ok(/行憲紀念日 ×2/.test(await hp.locator('main table.sched thead').innerText()), '排班表表頭：12/25 行憲紀念日 ×2');
    const holOk = await hp.evaluate(() => {
      const { OS } = window;
      const p = OS.sched.law(OS.lD.v, 0).per.u2;
      const s = OS.live.staffOf(OS.lS, 'u2');
      return p.holH > 0 && Math.abs(p.otPay - s.wage * (p.ot1 * 0.34 + p.ot2 * 0.67)) < 0.01 && Math.abs(p.pay - (p.hours * s.wage + p.otPay + p.holH * s.wage)) < 0.01;
    });
    ok(holOk, '店長本週薪資含 12/25 的加倍');
    // 1/10 是週日：扣繳期限順延到 1/11（老闆）
    await hRole('u1');
    await hView('cal');
    await hp.locator('main [data-act=calMon][data-v="1"]').click();
    await hp.locator('main .calg [data-act=calDay][data-v="2027-01-10"]').click();
    ok(/繳扣繳稅款[\s\S]*遇週日順延到 1\/11（一）/.test(await hp.locator('main #calday').innerText()), '1/10 週日：扣繳期限順延到 1/11（一）');
    ok(/1\/1（五） 元旦/.test(await hp.locator('main #calgrid .holis').innerText()), '1 月的假日列表有元旦');
    await hRole('u3');
    await hView('today');
    ok(/你這天(有班：工資加倍|沒有班)/.test(await hp.locator('main #holiUp').innerText()), '員工的今天頁：自己那天有沒有班');
    if (shots) await hp.screenshot({ path: `${shots}/plus-10-國定假日.png` });
    await hctx.close();
  }

  // 人事成本：時間固定在 12/8（二）中午，離 2027-01-01 最低工資調整還有 24 天
  {
    const lctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const lp = await lctx.newPage();
    await lp.clock.setFixedTime(new Date('2026-12-08T04:15:00Z'));
    watch(lp, '人事成本');
    lp.on('dialog', (d) => d.accept());
    await lp.goto(`${base}?demo=1`);
    await lp.waitForSelector('#demo [data-act=demoMe]');
    const lRole = async (sid) => { await lp.locator(`#demo [data-act=demoMe][data-id=${sid}]`).click(); await lp.waitForSelector(`#demo [data-act=demoMe][data-id=${sid}][aria-pressed=true]`); };
    const lView = async (v) => { await lp.evaluate((x) => { location.hash = x; }, v); await lp.waitForSelector(`#nav a[href="#${v}"][aria-current=page]`); };
    const X = await lp.evaluate(() => {
      const { OS } = window; const L = OS.live;
      const E = L.insEst(OS.lS, OS.lD.now); const W = L.minWageChk(OS.lS, OS.lD.now);
      return { total: OS.money(E.total), n: E.rows.length, first: E.rows[0].name, firstT: OS.money(E.rows[0].ins.total), extra: OS.money(W.next.extra), names: W.next.rows.map((r) => r.name) };
    });
    await lRole('u2');
    await lView('today');
    const al = await lp.locator('main #alerts').innerText();
    ok(al.includes('1/1 起最低工資時薪 205 元') && al.includes(X.extra), `今天頁提醒：1/1 起最低工資 205 元，每月約多 ${X.extra}`);
    await lp.locator('main #alerts .li:has-text("最低工資") button.m').click();
    await lp.waitForSelector('#modal:visible');
    const mw = await lp.locator('#modal').innerText();
    ok(/最低工資/.test(mw) && /還有 24 天/.test(mw) && X.names.every((n) => mw.includes(n)) && /最低工資法/.test(mw), '最低工資說明：還有 24 天、要調的人、法條');
    await lp.keyboard.press('Escape');
    await lView('team');
    const ins = lp.locator('main #ins');
    ok(await ins.count() === 1 && await ins.locator('tbody tr').count() === X.n, `人員頁：勞健保、勞退表 ${X.n} 人`);
    ok((await ins.locator('tfoot').innerText()).includes(X.total) && (await ins.locator('h2').innerText()).includes(X.total), `合計每月約 ${X.total}`);
    ok(/1\/1 起最低工資時薪 NT\$205/.test(await ins.locator('.warnbox').innerText()), '表上方列出 1/1 起要調時薪的人');
    await ins.locator('tbody tr').first().locator('button.lnk').click();
    await lp.waitForSelector('#modal:visible');
    const ip = await lp.locator('#modal').innerText();
    ok(ip.includes(X.first) && ip.includes(X.firstT) && /勞保：投保薪資/.test(ip) && /職災保險/.test(ip) && /勞退：月提繳工資/.test(ip) && !/NaN|undefined/.test(ip), `點 ${X.first}：每一項怎麼算，合計 ${X.firstT}`);
    await lp.keyboard.press('Escape');
    await ins.locator('p.note button.lnk').click();
    await lp.waitForSelector('#modal:visible');
    ok(/2027 年起每月的勞健保/.test(await lp.locator('#modal h2').innerText()), '明年 1 月 1 日起的估算點得開');
    await lp.keyboard.press('Escape');
    await lp.locator('main [data-act=staffNew]').click();
    await lp.waitForSelector('#modal:visible');
    ok(+(await lp.locator('#modal #sf-wage').inputValue()) >= 196 && /1\/1 起 205 元/.test(await lp.locator('#modal #sf-mw').innerText()), '新增員工：預設時薪不低於最低工資，寫 1/1 起 205 元');
    await lp.keyboard.press('Escape');
    if (shots) await ins.screenshot({ path: `${shots}/plus-11-勞健保.png` });
    // 老闆：建議頁指出固定成本的勞健保填少了
    await lRole('u1');
    await lView('advice');
    ok(/固定成本的勞健保填 NT\$21,000，照班表估算每月約/.test(await lp.locator('main').innerText()), '老闆的建議：固定成本的勞健保填少了');
    await lRole('u3');
    await lView('today');
    ok(!/最低工資/.test(await lp.locator('main').innerText()), '員工看不到最低工資提醒');
    await lctx.close();
  }

  // 全部功能總表（教學頁最下面）：由大到小、只列這個角色能用的；找功能；按「去操作」到那一頁那一段、要按的按鈕閃一下
  await asRole('u1');
  await goView('guide');
  ok(await page.locator('main #feat details.fm').count() >= 12 && await page.locator('main [data-act=scrollTo][data-id=feat]').count() === 1, '教學頁有全部功能總表（至少 12 大類），上方有「全部功能總表 ↓」');
  await page.locator('#feat-q').fill('勞健保');
  const featVis = await page.locator('#feat ul.fi > li:visible').count();
  ok(featVis >= 1 && featVis <= 6 && await page.locator('#feat-none').isHidden(), `找「勞健保」只留下相關的（${featVis} 項）`);
  await page.locator('#feat-q').fill('沒有這個功能');
  ok(await page.locator('#feat-none').isVisible() && await page.locator('#feat ul.fi > li:visible').count() === 0, '找不到時說找不到');
  await page.locator('#feat-q').fill('勞健保');
  await page.locator('#feat .fa [data-act=goTo][data-v=team][data-id=ins]').first().click();
  ok(await page.waitForFunction(() => location.hash === '#team' && document.querySelector('main #ins.flash'), null, { timeout: 4000 }).then(() => true, () => false), '「勞健保」去操作：到人員頁那一段，閃一下');
  await goView('guide');
  await page.locator('#feat [data-act=featAll]').click();
  ok(await page.locator('#feat details.fm:not([open])').count() === 0, '「全部打開」打開每一大類');
  await page.locator('#feat .fa [data-act=goTo][data-v=stock][data-a=countOpen]').click();
  ok(await page.waitForFunction(() => location.hash === '#stock' && document.activeElement && document.activeElement.dataset.act === 'countOpen' && document.activeElement.classList.contains('flash'), null, { timeout: 4000 }).then(() => true, () => false), '「盤點」去操作：到庫存頁，「盤點」按鈕拿到焦點、閃一下');
  await asRole('u4');
  await goView('guide');
  const staffFeat = await page.locator('main #feat').innerText();
  ok(!/財務|固定成本|勞健保/.test(staffFeat) && /排班與人力/.test(staffFeat), '外場的總表沒有財務、固定成本、勞健保');
  // 每一個角色的每一個「去操作」都按一次：換到那一頁，那一段（或那個按鈕）閃一下
  for (const sid of ['u1', 'u2', 'u3', 'u4']) {
    await asRole(sid);
    const res = await E(async () => {
      const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
      const main = document.querySelector('main');
      const until = async (fn, ms = 3000) => { for (let k = 0; k < ms / 25; k += 1) { const v = fn(); if (v) return v; await sleep(25); } return null; }; // 測試時鐘固定，用次數算等多久
      const toGuide = async () => { location.hash = 'guide'; await until(() => main.dataset.v === 'guide' && document.querySelector('#feat')); };
      await toGuide();
      const n = document.querySelectorAll('#feat [data-feat]').length;
      const bad = [];
      for (let i = 0; i < n; i += 1) {
        if (main.dataset.v !== 'guide' || !document.querySelector('#feat')) await toGuide();
        const b = document.querySelectorAll('#feat [data-feat]')[i];
        const { v, id, a } = b.dataset;
        b.click();
        // 按鈕要看當下的資料（例如問卷開了沒），沒出現就閃那一段；這些按鈕在 features.test.js 用固定的日子逐一對照
        const hit = id || a ? await until(() => main.dataset.v === v && main.querySelector('.flash')) : await until(() => main.dataset.v === v);
        const good = hit && (!(id || a) || (a && (hit.dataset.act === a || hit.id === a)) || (id && hit.id === id));
        // 確認班表的進度：要那一週發布了才有（前面的測試換到了還沒發布的下週）
        if (!good && !(id === 'ackp' && main.dataset.v === v)) bad.push(`${v}#${id || ''}@${a || ''}`);
        await sleep(30);
      }
      return { n, bad };
    });
    ok(res.n >= 20 && !res.bad.length, `${sid} 的 ${res.n} 個「去操作」都到得了${res.bad.length ? `，到不了：${res.bad.join('、')}` : ''}`);
  }

  // 網址直接開：?demo=1&as=u4#排班/請假/送出（操作手冊的「去操作」就是這種網址）
  await page.goto(`${base}?demo=1&as=u1#schedule/leavereq/leaveSend`);
  await page.waitForSelector('#demo [data-act=demoMe][data-id=u1][aria-pressed=true]');
  await page.goto(`${base}?demo=1&as=u4#schedule/leavereq/leaveSend`);
  await page.waitForSelector('#demo [data-act=demoMe][data-id=u4][aria-pressed=true]');
  ok(await page.waitForFunction(() => location.search === '?demo=1' && location.hash === '#schedule' && document.activeElement && document.activeElement.dataset.act === 'leaveSend', null, { timeout: 4000 }).then(() => true, () => false), '網址 ?as=u4#schedule/leavereq/leaveSend：用外場打開排班頁、請假的送出按鈕拿到焦點，網址改回 #schedule');

  // 請假與特休：員工選假別、看得到自己的特休；店長在人員頁看每個人的特休、告知排休、補登請假、點開怎麼算
  await asRole('u4');
  await goView('schedule');
  await page.waitForSelector('main #lv-kind');
  ok(await page.locator('main #lv-kind option:not([value=""])').count() === 12 && await page.locator('main #lv-kind').inputValue() === '', '員工請假：12 種假別可以選，預設先不選');
  const myal = await page.locator('main #myal').innerText();
  ok(/^我的特休：剩 [\d.]+ 小時（約 [\d.]+ 天）・.+ 到期/.test(myal), `員工請假：看得到自己的特休（${myal}）`);
  await page.locator('main #lv-kind').selectOption('sick');
  await page.locator('main #lv-why').fill('看牙醫');
  await page.locator('main [data-act=leaveSend]').click();
  await waitToast(/已送出病假申請/, '員工送出病假申請');
  ok(/^病假/.test(await page.locator('main #leavereq .li').first().innerText()) && /小時・工資折半・看牙醫/.test(await page.locator('main #leavereq .li').first().innerText()), '我的申請：寫病假、時數、工資折半、原因');
  await page.locator('main #myal [data-k=alMe]').click();
  ok(await modalOpen() && /我的特休/.test(await page.locator('#modal h2').innerText()) && /天 × 8 小時 ＝ [\d.]+ 小時/.test(await page.locator('#modal').innerText()), '員工點開自己的特休：天數 × 8 小時');
  await closeModal();
  await asRole('u2');
  await goView('team');
  await page.waitForSelector('main #annual');
  ok(await page.locator('main #annual tbody tr').count() === 8, '人員頁：8 位員工的特休');
  const nNote = await page.locator('main #annual [data-act=alNotice]').count();
  if (nNote) {
    await page.locator('main #annual [data-act=alNotice].p').first().click(); // 用系統之後才開始的：林志豪、張家豪
    await waitToast(/^已通知 /, '告知排休：通知本人');
    ok(await page.locator('main #annual [data-act=alNotice]').count() === nNote - 1, '告知排休：按了之後變成「已告知」');
  }
  await page.locator('main #annual tbody tr').nth(1).locator('button.lnk').first().click();
  ok(await modalOpen() && /林志豪的特休/.test(await page.locator('#modal h2').innerText()) && /14 天 × 8 小時 ＝ 112 小時/.test(await page.locator('#modal').innerText()), '點名字：林志豪 3 年 14 天 ＝ 112 小時');
  await closeModal();
  await page.locator('main #annual [data-act=lvLogOpen]').click();
  ok(await modalOpen() && await page.locator('#modal #ll-kind option').count() === 12, '補登請假的對話框');
  await page.locator('#modal #ll-sid').selectOption('u9');
  await page.locator('#modal #ll-kind').selectOption('personal');
  await page.locator('#modal #ll-date').fill(await page.evaluate(() => { const d = new Date(Date.now() - 2 * 864e5); return d.toISOString().slice(0, 10); }));
  await page.locator('#modal #ll-h').fill('4');
  await page.locator('#modal [data-act=lvLogSave]').click();
  await waitToast(/^已登記 蔡明哲 .+ 事假/, '補登請假：蔡明哲事假 4 小時');
  ok(/事假 1/.test(await page.locator('main #annual tbody tr').nth(7).innerText()), '人員頁：今年其他假多一天事假');
  if (shots) await page.locator('main #annual').screenshot({ path: `${shots}/plus-09-特休與請假.png` });

  // 操作手冊（manual.html）：教學頁右上角另開分頁；跟網站放在一起，字型用自己主機上的
  await asRole('u1');
  await goView('guide');
  const mlink = page.locator('main #manualLink');
  ok(await mlink.count() === 1 && await mlink.getAttribute('href') === 'manual.html' && await mlink.getAttribute('target') === '_blank', '教學頁有「完整操作手冊」，另開分頁');
  const [mpage] = await Promise.all([ctx.waitForEvent('page'), mlink.click()]);
  watch(mpage, '操作手冊');
  await mpage.waitForLoadState('load');
  await mpage.waitForSelector('#rail .tk');
  ok(await mpage.title() === '餐廳營運中樞操作手冊', '手冊的標題');
  ok(await mpage.locator('#rail .tk').count() === 5 && await mpage.locator('section.band').count() === 14, '手冊：一天 5 張單子、14 段（含行事曆、法規、全部功能總表）');
  const fHref = await mpage.locator('#feat-list a.go').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  ok(fHref.length >= 90 && fHref.every((h) => /^index\.html\?demo=1&(as=u[1-4]|chain=1)#[\w/]+$/.test(h)), `手冊的全部功能總表：${fHref.length} 個「去操作」都連到試用模式`);
  const mWide = () => mpage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(await mWide() <= 0, '手冊在電腦上不用橫向捲動');
  ok(await mpage.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 34px "Barlow Semi Condensed"', '09:35'); }), '手冊的數字字型從自己的主機載入');
  await mpage.locator('.roles button[data-role=f]').click();
  ok(await mpage.locator('#mkt').isHidden() && await mpage.locator('#service').isVisible() && await mpage.locator('#rail li:visible').count() === 5, '只看外場：行銷那段收起來，服務流程和每張單子外場那一條還在');
  ok(await mpage.evaluate(() => [...document.querySelectorAll('section.band:not(.off)')].every((el, i) => el.classList.contains('alt') === (i % 2 === 1))), '收起來之後底色還是一白一灰交錯');
  ok(await mpage.locator('#fm-money').isHidden() && await mpage.locator('#fm-sched').isVisible(), '只看外場：總表收起財務，排班還在');
  await mpage.locator('.roles button[data-role=all]').click();
  await mpage.locator('#feat-all').click();
  ok(await mpage.locator('#feat-list details:not([open])').count() === 0, '手冊總表「全部打開」');
  const [fpage] = await Promise.all([ctx.waitForEvent('page'), mpage.locator('#feat-list a.go[href="index.html?demo=1&as=u1#team/ins"]').first().click()]);
  watch(fpage, '手冊去操作');
  await fpage.waitForSelector('#demo [data-act=demoMe][data-id=u1][aria-pressed=true]');
  ok(await fpage.waitForFunction(() => location.hash === '#team' && document.querySelector('main #ins'), null, { timeout: 4000 }).then(() => true, () => false), '手冊「勞健保」去操作：用老闆打開人員頁那一段');
  await fpage.close();
  await mpage.setViewportSize({ width: 390, height: 844 });
  ok(await mWide() <= 0, '手冊在手機寬度不用橫向捲動');
  if (shots) await mpage.screenshot({ path: `${shots}/plus-08-操作手冊.png` });
  // 「回到營運中樞」指到網站首頁（這裡的測試伺服器沒有 API，所以只確認網址和頁面存在，不點進去）
  const backHref = await mpage.locator('a.back').evaluate((a) => a.href);
  ok(/\/restaurant-os\/$/.test(backHref) && (await mpage.request.get(backHref)).status() === 200, '手冊上方「回到營運中樞」連到營運中樞');
  await mpage.close();

  await browser.close();
  server.close();
  if (errors.length) {
    console.error(errors.join('\n'));
    console.error(`共 ${errors.length} 個問題`);
    process.exit(1);
  }
  console.log('第二十二／二十三輪端到端測試通過：問卷（提醒、幫填、照問卷排班、員工修改）、匯入（UTF-8／Big5 CSV、Excel、舊版 .xls 兩張表、貼上、拖放、範本、復原）、叫貨建議、記經驗、菜單、說的盤點、行銷頁（線上／線下、成本由低到高）、手機、行事曆、國定假日（加倍、期限順延）、人事成本（勞健保勞退、最低工資、加班級距）、全部功能總表（每個角色每個「去操作」、網址直接開、手冊連結）、請假與特休（選假別、告知排休、補登）');
})().catch((e) => { console.error(e); process.exit(1); });
