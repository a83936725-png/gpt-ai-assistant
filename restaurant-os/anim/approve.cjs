/* 核准動畫資料：把要放進動畫的每一段文字、每一個數字列出來給人看，確認後記下「誰、什麼時候、核准哪一份內容」。
   核准綁定檔案內容（SHA-256）：核准後只要改了一個字，render.py 就會拒絕產生正式影片，要重新核准。

   用法：
     node restaurant-os/anim/approve.cjs restaurant-os/anim/data/2026-12-05.json            只列出內容（不核准）
     node restaurant-os/anim/approve.cjs restaurant-os/anim/data/2026-12-05.json --by 陳怡君  核准
*/
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function sheet(data) {
  const lines = [];
  const s = data.source;
  lines.push(`來源：${s.store}・${s.from}・${s.date} ${s.time}・以 ${s.as} 的權限計算・程式版本 ${s.engine}`);
  data.scenes.forEach((x, i) => {
    lines.push('', `【${i + 1}】${x.kind}範本「${x.template}」：${x.title}`);
    if (x.subtitle) lines.push(`    副標：${x.subtitle}`);
    (x.rows || []).forEach((r) => lines.push(`    ${r.kind === 'minus' ? '−' : r.kind === 'total' ? '＝' : ' '} ${r.label}　${r.text}　（${r.sub}）`));
    (x.steps || []).forEach((r, j) => lines.push(`    ${j + 1}. ${r.label}　${r.value}　${r.note}`));
    if (x.value) lines.push(`    數字：${x.value}`);
    (x.from || []).forEach((r) => lines.push(`    來自：${r.label} ${r.value}`));
    (x.calc || []).forEach((r) => lines.push(`    算式：${r}`));
    (x.why || []).forEach((r) => lines.push(`    說明：${r}`));
    if (x.foot) lines.push(`    底部：${x.foot}`);
    if (x.note) lines.push(`    附註：${x.note}`);
  });
  lines.push('', '對帳：');
  data.checks.forEach((c) => lines.push(`  ${c.ok ? '✓' : '✗'} ${c.name}`));
  return lines.join('\n');
}

function main() {
  const argv = process.argv.slice(2);
  const file = argv.find((x) => x.endsWith('.json'));
  const bi = argv.indexOf('--by');
  const by = bi >= 0 ? (argv[bi + 1] || '').trim() : '';
  if (!file) { console.error('請給資料檔：node approve.cjs data/日期.json [--by 名字]'); process.exit(2); }
  const body = fs.readFileSync(file);
  const data = JSON.parse(body.toString('utf8'));
  console.log(sheet(data));
  if (data.checks.some((c) => !c.ok)) { console.error('\n有對帳沒通過，不能核准'); process.exit(1); }
  if (!by) { console.log('\n確認上面的文字和數字都對，再加上 --by 你的名字 核准'); return; }
  const approval = {
    file: path.basename(file),
    sha256: crypto.createHash('sha256').update(body).digest('hex'),
    by,
    at: new Date().toISOString(),
    scenes: data.scenes.map((x) => x.id),
  };
  const out = file.replace(/\.json$/, '.approval.json');
  fs.writeFileSync(out, `${JSON.stringify(approval, null, 2)}\n`);
  console.log(`\n已核准：${by}・${approval.at}\n核准紀錄：${path.relative(process.cwd(), out)}\n下一步：python3 ${path.relative(process.cwd(), path.join(__dirname, 'render.py'))} ${path.relative(process.cwd(), file)}`);
}

if (require.main === module) main();
module.exports = { sheet };
