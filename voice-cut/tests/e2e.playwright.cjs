/* 語音剪輯：在真的瀏覽器裡從頭到尾跑一次（載入影片 → 一句一句下指令 → 匯出）。
 *
 * 用法：
 *   cd voice-cut && python3 -m http.server 8090
 *   BASE=http://localhost:8090/ VIDEO=/path/test.webm OUT=/tmp/out node tests/e2e.playwright.cjs
 * 沒給 VIDEO 就用 App 內建的「範例影片」（會多花 12 秒錄製）。
 * 指令走的路跟講話一樣（window.voiceCut.run），只是不經過麥克風。
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:8090/';
const OUT = process.env.OUT || path.join(__dirname, '..', '..', 'out-e2e');
const VIDEO = process.env.VIDEO;

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  await page.waitForFunction(() => window.voiceCut);
  await page.screenshot({ path: path.join(OUT, '01-empty.png') });

  if (VIDEO) await page.setInputFiles('#fileVideo', VIDEO);
  else await page.click('#sampleBtn');
  await page.waitForFunction(() => window.voiceCut.project.segments.length === 1, null, { timeout: 60000 });
  const total = () => page.evaluate(() => window.voiceCut.engine.total);
  const T0 = await total();
  check('載入影片', T0 > 5, `${T0.toFixed(2)} 秒`);
  await page.waitForTimeout(1500); // 等聲波分析
  await page.screenshot({ path: path.join(OUT, '02-loaded.png') });

  const say = (t, startT) => page.evaluate(([text, s]) => window.voiceCut.run(text, { startT: s, how: '測試' }), [t, startT]);
  const lastResult = () => page.evaluate(() => [...document.querySelectorAll('#log li:first-child .res')].map((e) => e.textContent).join(' | '));

  await say('剪掉前五秒');
  check('剪掉前五秒', Math.abs((await total()) - (T0 - 5)) < 0.1, await lastResult());
  await say('在五秒切一刀');
  check('切開', (await page.evaluate(() => window.voiceCut.project.segments.length)) === 2, await lastResult());
  await say('第二段兩倍速');
  const T2 = await total();
  check('第二段兩倍速', Math.abs(T2 - (5 + (T0 - 10) / 2)) < 0.15, `${T2.toFixed(2)} 秒`);
  await say('復原');
  check('復原', Math.abs((await total()) - (T0 - 5)) < 0.1, await lastResult());
  await say('重做');
  check('重做', Math.abs((await total()) - T2) < 0.1);

  for (const cmd of ['黑白', '加暗角', '加轉場', '開頭淡入', '改成直式', '模糊背景', '在這裡加字幕 大家好，歡迎收看', '加愛心貼紙', '字幕放上面']) {
    await say(cmd, 1);
    const r = await lastResult();
    check(cmd, !/^✗|^聽不懂/.test(r) && r.length > 0, r);
  }
  const P = await page.evaluate(() => window.voiceCut.project);
  check('狀態正確', P.ratio === '9:16' && P.segments.every((s) => s.filter === 'gray') && P.overlays.length >= 2 && P.segments[1].trans === 'black' && P.fadeIn === 1 && P.style.pos === 'top');
  await page.evaluate(() => window.voiceCut.engine.seek(2));
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, '03-edited.png') });
  await page.locator('#stage').screenshot({ path: path.join(OUT, '03b-stage.png') });

  await say('全部重來');
  check('全部重來', Math.abs((await total()) - T0) < 0.1, await lastResult());
  await say('剪掉沒講話的地方');
  const T3 = await total();
  check('自動剪氣口', T3 < T0 - 1, `${T0.toFixed(2)} → ${T3.toFixed(2)} 秒；${await lastResult()}`);

  await say('從頭播放');
  await page.waitForTimeout(1500);
  const playing = await page.evaluate(() => [window.voiceCut.engine.playing, window.voiceCut.engine.t]);
  check('播放', playing[0] && playing[1] > 0.5, `t=${playing[1].toFixed(2)}`);
  await say('暫停');
  check('暫停', !(await page.evaluate(() => window.voiceCut.engine.playing)));

  await say('今天天氣很好');
  check('聽不懂的話不亂剪', /聽不懂/.test(await lastResult()));
  await say('倒放');
  check('不支援的功能講清楚', /做不到/.test(await lastResult()));

  await say('解析度 480');
  const dl = page.waitForEvent('download', { timeout: 120000 });
  await say('匯出');
  const download = await dl;
  const file = path.join(OUT, download.suggestedFilename());
  await download.saveAs(file);
  const size = fs.statSync(file).size;
  check('匯出', size > 20000, `${path.basename(file)} ${(size / 1024).toFixed(0)} KB`);
  await page.screenshot({ path: path.join(OUT, '04-exported.png') });
  fs.writeFileSync(path.join(OUT, 'export-path.txt'), file);

  // 手機
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await phone.goto(BASE);
  await phone.waitForFunction(() => window.voiceCut);
  await phone.screenshot({ path: path.join(OUT, '05-phone.png'), fullPage: false });
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check('手機不會左右捲動', !wide);

  check('沒有程式錯誤', errors.length === 0, errors.join(' / '));
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 通過`);
  process.exit(failed.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
