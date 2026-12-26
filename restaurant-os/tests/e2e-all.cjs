// 端到端測試一次跑完：同時跑幾個（預設 3 個；JOBS=1 一個一個跑），最後列出每個的結果和秒數，有失敗就印出那個的輸出。
// 執行：node restaurant-os/tests/e2e-all.cjs [live demo ...]（不給就全部）
const path = require('path');
const { spawn } = require('child_process');

// 久的先跑，比較快跑完
const ALL = ['demo', 'chain', 'plus', 'live', 'why', 'chain-live', 'flow'];
const pick = process.argv.slice(2);
const bad = pick.filter((s) => !ALL.includes(s));
if (bad.length) { console.error(`沒有這個測試：${bad.join('、')}（可以用：${ALL.join('、')}）`); process.exit(2); }
const suites = pick.length ? ALL.filter((s) => pick.includes(s)) : ALL;
const JOBS = Math.max(1, Number(process.env.JOBS) || 3);
const LIMIT = (Number(process.env.LIMIT) || 480) * 1000; // 一個測試最多跑幾秒，卡住就停掉、算失敗

function run(name) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, [path.join(__dirname, `${name}.playwright.cjs`)], { env: process.env });
    let out = '';
    const stop = setTimeout(() => { out += `\n超過 ${LIMIT / 1000} 秒，停掉`; p.kill(); }, LIMIT);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => {
      clearTimeout(stop);
      const sec = Math.round((Date.now() - t0) / 1000);
      console.log(`${code === 0 ? '通過' : '失敗'}  ${name}（${sec} 秒）`);
      resolve({ name, code, sec, out });
    });
  });
}

(async () => {
  const t0 = Date.now();
  const queue = suites.slice();
  const res = [];
  await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    while (queue.length) res.push(await run(queue.shift()));
  }));
  const fail = res.filter((r) => r.code !== 0);
  fail.forEach((r) => console.log(`\n===== ${r.name} 的輸出 =====\n${r.out.trim()}`));
  console.log(`\n${res.length - fail.length}/${res.length} 通過，共 ${Math.round((Date.now() - t0) / 1000)} 秒（同時跑 ${JOBS} 個）`);
  process.exit(fail.length ? 1 : 0);
})();
