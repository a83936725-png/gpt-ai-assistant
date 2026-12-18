/* 自動字幕的實機測試：在真的瀏覽器裡載入一支有人講中文的影片，說「自動上字幕」，看字幕有沒有出來。
 * 沒有設 Groq 時會在瀏覽器裡下載 Whisper 模型（約 75 MB，要能連 huggingface.co 和 cdn.jsdelivr.net）。
 *
 *   BASE=http://localhost:8090/ VIDEO=/path/有人講中文.webm node voice-cut/tests/captions.playwright.cjs
 *
 * 加 GPU=1 會開軟體模擬的 WebGPU（很慢，只用來確認顯示卡版能跑）。
 */
const { chromium } = require('playwright');

(async () => {
  const t0 = Date.now();
  const args = process.env.GPU ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPUService', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--disable-vulkan-surface'] : [];
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const browser = await chromium.launch({ proxy, args });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept()); // 「要下載辨識模型嗎？」→ 好
  await page.goto(process.env.BASE || 'http://localhost:8090/', { waitUntil: 'load' });
  await page.setInputFiles('#fileVideo', process.env.VIDEO);
  await page.waitForFunction(() => window.voiceCut && window.voiceCut.project.segments.length === 1, null, { timeout: 60000 });
  let last = '';
  const timer = setInterval(async () => {
    const t = await page.evaluate(() => (document.getElementById('busy').hidden ? '' : document.getElementById('busyText').textContent)).catch(() => '');
    if (t && t !== last && !/下載/.test(t)) console.log(`[${Math.round((Date.now() - t0) / 1000)}s] ${t}`);
    last = t;
  }, 700);
  await page.evaluate(() => window.voiceCut.run('自動上字幕', { how: '測試' }));
  clearInterval(timer);
  const caps = await page.evaluate(() => window.voiceCut.project.overlays.filter((o) => o.kind === 'text').map((o) => `${o.from.toFixed(1)}–${o.to.toFixed(1)} 秒：${o.text}`));
  caps.forEach((c) => console.log(`  ${c}`));
  const ok = caps.length > 0 && errors.length === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${caps.length} 句字幕，${Math.round((Date.now() - t0) / 1000)} 秒${errors.length ? `；錯誤：${errors.join(' / ')}` : ''}`);
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
