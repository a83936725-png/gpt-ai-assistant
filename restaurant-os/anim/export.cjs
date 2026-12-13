/* 動畫資料匯出：用系統自己的引擎算出要放進動畫的文字與數字，存成一個 JSON 檔。
   動畫範本（templates.py）裡沒有任何文字和數字，全部從這個檔代入；
   這個檔要先由人看過、執行 approve.cjs 核准，render.py 才會產生正式影片。

   用法（在專案根目錄）：
     node restaurant-os/anim/export.cjs                          今天 22:00 的範例店
     node restaurant-os/anim/export.cjs --date 2026-12-05 --time 22:00 --why prime,plProj
   接正式資料：--state 備份檔.json（系統「設定 → 匯出備份」下載的檔案）
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { execSync } = require('child_process');

const HERE = __dirname;
const JS = path.join(HERE, '..', 'js');

function loadEngine() {
  const ctx = vm.createContext({ console });
  ctx.window = ctx;
  ['data.js', 'engine.js', 'schedule.js', 'live.js', 'live-staffing.js', 'live-leave.js', 'live-law.js', 'live-reviews.js', 'live-plus.js', 'live-demo.js', 'live-why.js', 'live-why-hr.js', 'live-why-sched.js', 'live-why-law.js', 'live-plus-why.js', 'live-advice.js']
    .forEach((f) => vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f }));
  return ctx.OS;
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 1) {
    const m = /^--(\w+)$/.exec(argv[i]);
    if (m) { o[m[1]] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true; if (o[m[1]] !== true) i += 1; }
  }
  return o;
}

function engineRev() {
  try { return execSync('git rev-parse --short HEAD', { cwd: HERE, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return 'local'; }
}

/* ---------- 三種範本要的資料 ---------- */

// 數字：本月損益瀑布（跟「財務」頁的瀑布圖同一組數字）
function waterfall(OS, st, D) {
  const L = OS.live;
  const M = D.month;
  const F = D.fin;
  const mn = `${Number(M.pre.slice(5))} 月`;
  // 每一列先四捨五入成整數再加減（畫面上的數字自己就加得起來）；淨利要跟系統顯示的一樣，對帳會檢查
  const r = (v) => Math.round(v);
  const left = r(M.rev) - r(M.food) - r(M.labor) - r(F.fee) - r(F.other);
  const net = left - r(F.fixed);
  const rows = [
    { label: '營收', sub: `${F.n} 天日結`, value: r(M.rev), kind: 'start' },
    { label: '食材', sub: '叫貨＋臨時採購', value: r(M.food), kind: 'minus' },
    { label: '人力', sub: '打卡工時 × 時薪', value: r(M.labor), kind: 'minus' },
    { label: '外送抽成', sub: `外送營收 × ${Math.round(F.rate * 100)}%`, value: r(F.fee), kind: 'minus' },
    { label: '其他支出', sub: '水電、耗材、維修', value: r(F.other), kind: 'minus' },
    { label: '扣掉變動成本後', sub: '現場能控制的部分', value: left, kind: 'sub' },
    { label: '固定成本', sub: `每月固定 × ${F.n}/${M.dim} 天`, value: r(F.fixed), kind: 'minus' },
    { label: '淨利', sub: '到目前為止', value: net, kind: 'total' },
  ].map((x) => ({ ...x, text: OS.money(x.value), sign: { minus: '−', total: '＝' }[x.kind] || '' }));
  const why = L.why(st, D, 'pl', '');
  const per100 = why.calc.find((x) => x.startsWith('每收 100 元')) || '';
  const pend = why.calc.find((x) => x.includes('還沒日結')) || '';
  return {
    id: 'waterfall',
    template: 'Waterfall',
    kind: '數字',
    title: `${mn}損益：每一塊錢去了哪裡`,
    subtitle: `${OS.live.md(D.now.date)} 為止・已日結 ${F.n} 天`,
    rows,
    foot: per100,
    note: pend,
    _net: OS.money(F.net), // 系統畫面上顯示的淨利（給對帳用）
  };
}

// 流程：客訴從登記到結案（近 30 天）
function complaints(OS, st, D) {
  const L = OS.live;
  const end = D.now.date;
  const start = L.addDays(end, -29);
  const list = st.cmp.filter((c) => c.date >= start && c.date <= end);
  const done = list.filter((c) => c.st === 'done');
  const open = list.filter((c) => c.st !== 'done');
  const nowAbs = L.absMin(D.now.date, D.now.min);
  const over = open.filter((c) => nowAbs > c.dueAt);
  const hrs = done.map((c) => (L.absMin(c.fix.date, c.fix.t) - L.absMin(c.at.date, c.at.t)) / 60);
  const avgH = hrs.length ? hrs.reduce((a, b) => a + b, 0) / hrs.length : 0;
  const paid = done.filter((c) => c.fix && c.fix.eid);
  const paidAmt = paid.reduce((n, c) => n + c.fix.amt, 0);
  const prevent = done.filter((c) => c.fix && c.fix.prevent);
  const top = (arr, key, map) => {
    const n = {};
    arr.forEach((c) => { const k = key(c); n[k] = (n[k] || 0) + 1; });
    return Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${map[k]} ${v}`).join('・');
  };
  return {
    id: 'complaints',
    template: 'Flow',
    kind: '流程',
    title: '一件客訴從登記到結案',
    subtitle: `近 30 天（${L.md(start)}–${L.md(end)}）・共 ${list.length} 件`,
    steps: [
      { label: '登記', value: `${list.length} 件`, n: list.length, note: top(list, (c) => c.ch, L.CMP_CH) },
      { label: '指派負責人', value: `${list.filter((c) => c.to).length} 件`, n: list.filter((c) => c.to).length, note: `${['high', 'mid', 'low'].map((k) => `${L.CMP_LVL[k]} ${L.CMP_DUE[k] / 60}`).join('・')} 小時內` },
      { label: '處理中', value: `${open.length} 件`, n: open.length, note: over.length ? `${over.length} 件超過期限` : '沒有超過期限' },
      { label: '結案', value: `${done.length} 件`, n: done.length, note: `平均 ${avgH.toFixed(1)} 小時` },
      { label: '補償記到支出', value: OS.money(paidAmt), n: paid.length, note: `${paid.length} 件・自動記成「${L.EXP.comp}」` },
      { label: '寫下預防做法', value: `${prevent.length} 件`, n: prevent.length, note: top(prevent, (c) => c.fix.cause, L.CMP_CAUSE) },
    ],
    foot: '每一步都在「客訴」頁：誰登記、誰處理、幾點前要結案、補償多少，都留紀錄',
    // 給檢查用（不顯示）
    _sum: { total: list.length, open: open.length, done: done.length, paidAmt, expAmt: st.exp.filter((e) => e.cmp && list.some((c) => c.id === e.cmp)).reduce((n, e) => n + e.amt, 0) },
  };
}

// 知識：一個數字怎麼來（直接用系統「怎麼算」的說明）
function whyScene(OS, st, D, k) {
  const L = OS.live;
  const w = L.why(st, D, k, '');
  if (!w || !w.title) throw new Error(`沒有「${k}」這個數字說明`);
  // 範本放得下 5 行算式、5 個來源；放不下就不做（不偷偷刪掉，免得少了結果那一行或少了來源）
  const calc = w.calc.slice(0, 5);
  if (!calc.some((c) => c.includes(w.value))) throw new Error(`「${w.title}」的算式太長（結果在第 ${w.calc.findIndex((c) => c.includes(w.value)) + 1 || '?'} 行），這個範本放不下；金額的加減請用瀑布圖範本`);
  if ((w.from || []).length > 5) throw new Error(`「${w.title}」有 ${w.from.length} 個來源，這個範本最多放 5 個`);
  return {
    id: `why-${k}`,
    template: 'Why',
    kind: '知識',
    title: `${w.title}怎麼算`,
    value: w.value,
    from: (w.from || []).map((x) => ({ label: x.label, value: x.value })),
    calc,
    why: (w.why || []).slice(0, 1),
  };
}

/* ---------- 對帳：數字對不上就不輸出 ---------- */
function checks(OS, data) {
  const out = [];
  const ok = (name, pass, detail) => { out.push({ name, ok: !!pass, detail }); };
  const wf = data.scenes.find((s) => s.template === 'Waterfall');
  if (wf) {
    const v = Object.fromEntries(wf.rows.map((r) => [r.label, r.value]));
    const minus = wf.rows.filter((r) => r.kind === 'minus').reduce((n, r) => n + r.value, 0);
    const start = wf.rows.find((r) => r.kind === 'start').value;
    const total = wf.rows.find((r) => r.kind === 'total').value;
    ok('瀑布：營收 − 每一項成本 ＝ 淨利', start - minus === total, `${start} − ${minus} ＝ ${start - minus}（淨利 ${total}）`);
    ok('瀑布：扣掉變動成本後 ＝ 營收 − 食材 − 人力 − 抽成 − 其他', v['扣掉變動成本後'] === start - v['食材'] - v['人力'] - v['外送抽成'] - v['其他支出'], String(v['扣掉變動成本後']));
    ok('瀑布：顯示的金額 ＝ 數字照格式寫出來', wf.rows.every((r) => Number.isInteger(r.value) && r.text === OS.money(r.value)), wf.rows.map((r) => r.text).join(' '));
    ok('瀑布：淨利跟系統「財務」頁顯示的一樣', OS.money(total) === wf._net, `${OS.money(total)} ／ 系統 ${wf._net}`);
  }
  const fl = data.scenes.find((s) => s.template === 'Flow');
  if (fl) {
    const s = fl._sum;
    ok('客訴：處理中 ＋ 結案 ＝ 登記', s.open + s.done === s.total, `${s.open} ＋ ${s.done} ＝ ${s.total}`);
    ok('客訴：補償金額 ＝ 支出裡記的客訴補償', s.paidAmt === s.expAmt, `${s.paidAmt} ／ ${s.expAmt}`);
    ok('客訴：每一步的件數不超過登記件數', fl.steps.every((x) => x.n <= s.total), fl.steps.map((x) => x.n).join(' '));
  }
  data.scenes.filter((x) => x.template === 'Why').forEach((w) => {
    ok(`說明「${w.title}」：算式最後一行有這個數字`, w.calc.some((c) => c.includes(w.value)), w.value);
  });
  return out;
}

function main() {
  const a = args(process.argv.slice(2));
  const OS = loadEngine();
  const L = OS.live;
  const date = a.date || L.clock(Date.now()).date;
  const [hh, mm] = String(a.time || '22:00').split(':').map(Number);
  const ts = L.demo.at(date, hh * 60 + mm);
  let st;
  let from;
  if (a.state) {
    const raw = JSON.parse(fs.readFileSync(a.state, 'utf8'));
    st = raw.state || raw;
    from = `備份檔 ${path.basename(a.state)}`;
  } else {
    st = L.demo.seed(ts);
    from = '範例店（試用資料）';
  }
  const owner = st.staff.find((s) => s.role === 'owner' && s.active !== false);
  const D = L.derive(st, owner.id, ts);
  const whys = String(a.why || 'prime,plProj').split(',').filter(Boolean);
  const data = {
    format: 'restaurant-os/anim@1',
    source: { store: st.store.name, from, date, time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, as: `${owner.name}（${L.ROLE[owner.role]}）`, engine: engineRev(), made: new Date().toISOString() },
    money: { prefix: 'NT$', group: ',' },
    scenes: [waterfall(OS, st, D), complaints(OS, st, D), ...whys.map((k) => whyScene(OS, st, D, k))],
  };
  data.checks = checks(OS, data);
  const bad = data.checks.filter((c) => !c.ok);
  const file = a.out || path.join(HERE, 'data', `${date}.json`);
  if (bad.length) {
    console.error('數字對不上，不輸出：');
    bad.forEach((c) => console.error(`  ✗ ${c.name}：${c.detail}`));
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = `${JSON.stringify(data, null, 2)}\n`;
  fs.writeFileSync(file, body);
  // 舊的核准只對舊內容有效：內容換了就要重新核准
  const ap = file.replace(/\.json$/, '.approval.json');
  if (fs.existsSync(ap)) {
    const old = JSON.parse(fs.readFileSync(ap, 'utf8'));
    if (old.sha256 !== crypto.createHash('sha256').update(body).digest('hex')) console.log('注意：內容跟上次核准的不同，舊的核准已經不算數，要重新核准');
  }
  console.log(`已輸出 ${path.relative(process.cwd(), file)}（${data.scenes.length} 段動畫，${data.checks.length} 項對帳全部通過）`);
  console.log(`下一步：node ${path.relative(process.cwd(), path.join(HERE, 'approve.cjs'))} ${path.relative(process.cwd(), file)} --by 你的名字`);
}

if (require.main === module) main();
module.exports = { loadEngine, waterfall, complaints, whyScene, checks };
