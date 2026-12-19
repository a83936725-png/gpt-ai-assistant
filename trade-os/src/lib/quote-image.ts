/**
 * 把「複製給客戶」的報價文字畫成一張圖片（PNG），手機可以直接分享到 LINE。
 * 只畫畫面上那段文字（本來就不含廠商和成本），在瀏覽器裡畫，不會上傳到任何地方。
 */
const FONT = '"PingFang TC", "Noto Sans TC", "Noto Sans CJK TC", "Microsoft JhengHei", "Heiti TC", system-ui, sans-serif';
const W = 1080;
const PAD = 80;
const LINE = 66;

/** 一行太長就斷行（中文一個字一個字量；英文、數字盡量不從中間切開） */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  if (!text) return [''];
  const out: string[] = [];
  const tokens = text.match(/[A-Za-z0-9$.,:%/()+\-×~≈＝=@#&']+|\s+|./gu) ?? [text];
  let cur = '';
  for (const tk of tokens) {
    if (ctx.measureText(cur + tk).width <= max) { cur += tk; continue; }
    if (cur.trim()) out.push(cur.trimEnd());
    cur = tk.trimStart();
    // 單一個英數字串就比整行長：硬切
    while (ctx.measureText(cur).width > max && cur.length > 1) {
      let n = cur.length - 1;
      while (n > 1 && ctx.measureText(cur.slice(0, n)).width > max) n -= 1;
      out.push(cur.slice(0, n));
      cur = cur.slice(n);
    }
  }
  if (cur.trim() || !out.length) out.push(cur.trimEnd());
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

/** 運費、合計那幾行用粗體藍色 */
const isKey = (line: string) => /^(運費|賣價|報價|價格)[:：]|合計|總計/.test(line);

export async function quoteImage(text: string, opts: { brand: string; date: string }): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('這台裝置不能畫圖片');
  const body = `40px ${FONT}`;
  const bold = `bold 42px ${FONT}`;
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trimEnd());
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const max = W - PAD * 2 - 24;
  const rows: { text: string; key: boolean; head: boolean; gap?: boolean; last?: boolean }[] = [];
  lines.forEach((l, i) => {
    if (!l.trim()) { rows.push({ text: '', key: false, head: false, gap: true }); return; }
    const head = i === 0;
    const key = !head && isKey(l);
    ctx.font = head || key ? bold : body;
    const parts = wrap(ctx, l, max);
    parts.forEach((part, j) => rows.push({ text: part, key, head, last: j === parts.length - 1 }));
  });
  const HEAD = 190;
  const FOOT = 130;
  const top = HEAD + 70;
  const H = top + rows.reduce((h, r) => h + (r.gap ? LINE / 2 : r.head ? LINE + 18 : LINE), 0) + 40 + FOOT;
  canvas.width = W;
  canvas.height = H;

  ctx.fillStyle = '#eef2f7';
  ctx.fillRect(0, 0, W, H);
  // 白色卡片＋深藍色抬頭
  ctx.save();
  roundRect(ctx, 28, 28, W - 56, H - 56, 28);
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(28, 28, W - 56, H - 56);
  ctx.fillStyle = '#0f2a4a';
  ctx.fillRect(28, 28, W - 56, HEAD - 28);
  ctx.restore();

  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 50px ${FONT}`;
  let brand = opts.brand;
  while (ctx.measureText(brand).width > W - PAD * 2 - 220 && brand.length > 2) brand = brand.slice(0, -1);
  ctx.fillText(brand === opts.brand ? brand : `${brand}…`, PAD, 28 + (HEAD - 28) / 2);
  ctx.font = `36px ${FONT}`;
  ctx.fillStyle = '#c7d4e6';
  ctx.textAlign = 'right';
  ctx.fillText('報價', W - PAD, 28 + (HEAD - 28) / 2);
  ctx.textAlign = 'left';

  let y = top;
  for (const r of rows) {
    if (r.gap) { y += LINE / 2; continue; }
    const h = r.head ? LINE + 18 : LINE;
    if (r.key) {
      ctx.fillStyle = '#eff6ff';
      // 同一句折成好幾行時，底色連在一起
      const bh = r.last ? h - 4 : h;
      ctx.fillRect(PAD - 18, y - 6, W - PAD * 2 + 36, bh);
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(PAD - 18, y - 6, 8, bh);
    }
    ctx.font = r.head || r.key ? bold : body;
    ctx.fillStyle = r.key ? '#1d4ed8' : r.head ? '#0f172a' : '#1e293b';
    ctx.fillText(r.text, PAD, y + (h - 10) / 2);
    y += h;
  }

  // 底下：日期
  const fy = H - 28 - FOOT;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, fy + 20);
  ctx.lineTo(W - PAD, fy + 20);
  ctx.stroke();
  ctx.font = `32px ${FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText(`報價日期 ${opts.date.replace(/-/g, '/')}`, PAD, fy + 20 + (FOOT - 20) / 2);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('圖片產生失敗'))), 'image/png'));
}
