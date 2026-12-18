/* 語音剪輯：畫一格畫面。預覽和匯出用同一套，所以看到什麼就匯出什麼。
 * 一格 = 背景（模糊／顏色）→ 影片（縮放、旋轉、翻轉、濾鏡、馬賽克）→ 色溫、暗角 → 字幕、標題、貼紙 → 轉場、淡入淡出
 */

const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei","Heiti TC",system-ui,sans-serif';

export const FILTER_CSS = {
  none: '',
  gray: 'grayscale(1) contrast(1.08)',
  sepia: 'sepia(0.75) contrast(1.05) saturate(1.15)',
  film: 'contrast(1.18) saturate(0.82) brightness(0.96)',
  fresh: 'brightness(1.08) saturate(0.72) contrast(0.9)',
  vivid: 'saturate(1.6) contrast(1.08)',
};

/** 片段的濾鏡 + 調節 → canvas 的 filter 字串 */
export function cssFilter(seg, px = 1, extraBlur = 0) {
  const a = seg.adj || {};
  const parts = [FILTER_CSS[seg.filter] || ''];
  if (a.b) parts.push(`brightness(${(1 + a.b * 0.12).toFixed(2)})`);
  if (a.c) parts.push(`contrast(${(1 + a.c * 0.15).toFixed(2)})`);
  if (a.s) parts.push(`saturate(${Math.max(0, 1 + a.s * 0.3).toFixed(2)})`);
  const blur = (seg.blur ? 14 : 0) + extraBlur;
  if (blur) parts.push(`blur(${Math.round(blur * px)}px)`);
  return parts.filter(Boolean).join(' ') || 'none';
}

const RATIO = {
  '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:3': 4 / 3, '3:4': 3 / 4, '4:5': 4 / 5, '21:9': 21 / 9,
};
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** 輸出尺寸：height 指的是短邊（1080p 的直式影片是 1080×1920） */
export function outputSize(project, src, height = 1080) {
  let r = RATIO[project.ratio];
  if (!r) {
    const w = (src && src.w) || 1280;
    const h = (src && src.h) || 720;
    const first = project.segments[0];
    r = first && (first.rot === 90 || first.rot === 270) ? h / w : w / h;
  }
  if (r >= 1) return { w: even(height * r), h: even(height) };
  return { w: even(height), h: even(height / r) };
}

function placeMedia(W, H, mw, mh, seg, fit, progress) {
  const rot = seg.rot || 0;
  const side = rot === 90 || rot === 270;
  const dw = side ? mh : mw;
  const dh = side ? mw : mh;
  let s = fit === 'cover' ? Math.max(W / dw, H / dh) : Math.min(W / dw, H / dh);
  s *= (seg.zoom || 1) * (seg.kb ? 1 + 0.16 * Math.min(1, Math.max(0, progress)) : 1);
  return { s, rot };
}

function drawMedia(ctx, W, H, media, mw, mh, seg, fit, progress) {
  const { s, rot } = placeMedia(W, H, mw, mh, seg, fit, progress);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  if (seg.flip) ctx.scale(-1, 1);
  ctx.drawImage(media, (-mw * s) / 2, (-mh * s) / 2, mw * s, mh * s);
  ctx.restore();
}

function wrap(ctx, text, max) {
  const lines = [];
  let line = '';
  [...String(text)].forEach((ch) => {
    const next = line + ch;
    if (ctx.measureText(next).width > max && line) {
      // 英文盡量在空白處斷行
      const sp = line.lastIndexOf(' ');
      if (/[A-Za-z0-9]/.test(ch) && sp > 0) { lines.push(line.slice(0, sp)); line = line.slice(sp + 1) + ch; } else { lines.push(line); line = ch; }
    } else line = next;
  });
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

function drawCaption(ctx, W, H, text, style) {
  const base = Math.min(W, H);
  const size = Math.round(base * 0.062 * (style.size || 1));
  ctx.font = `700 ${size}px ${FONT}`;
  const lines = wrap(ctx, text, W * 0.86);
  const lh = size * 1.28;
  let y;
  if (style.pos === 'top') y = H * 0.08 + size;
  else if (style.pos === 'middle') y = H / 2 - ((lines.length - 1) * lh) / 2 + size * 0.35;
  else y = H - H * 0.09 - (lines.length - 1) * lh;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  lines.forEach((ln, i) => {
    const yy = y + i * lh;
    ctx.lineWidth = Math.max(2, size * 0.18);
    ctx.strokeStyle = style.color === '#111111' ? 'rgba(255,255,255,0.92)' : 'rgba(0,0,0,0.82)';
    ctx.strokeText(ln, W / 2, yy);
    ctx.fillStyle = style.color || '#fff';
    ctx.fillText(ln, W / 2, yy);
  });
}

function drawTitle(ctx, W, H, text) {
  const base = Math.min(W, H);
  const size = Math.round(base * 0.105);
  ctx.font = `900 ${size}px ${FONT}`;
  const lines = wrap(ctx, text, W * 0.84);
  const lh = size * 1.18;
  const h = lines.length * lh + size * 0.6;
  const w = Math.min(W * 0.92, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.2);
  const top = H / 2 - h / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(W / 2 - w / 2, top, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  lines.forEach((ln, i) => ctx.fillText(ln, W / 2, top + size * 0.3 + size * 0.9 + i * lh));
}

function drawSticker(ctx, W, H, emoji, k, style) {
  const base = Math.min(W, H);
  const size = Math.round(base * 0.17);
  ctx.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  ctx.textAlign = 'center';
  const x = W - size * (0.85 + k * 1.1);
  // 字幕放上面時，貼紙改到右下角，不要蓋到字
  const y = style && style.pos === 'top' ? H - size * 0.9 - H * 0.08 : size * 1.15;
  ctx.fillText(emoji, x, y);
}

/**
 * o = { W, H, media, mw, mh, seg, progress, project, overlays, veil: [{color, alpha}], transBlur, scratch, bgScratch }
 * media 可以是 <video>；沒有影片時畫黑底
 */
export function drawFrame(ctx, o) {
  const {
    W, H, media, mw, mh, seg, project, overlays = [], veil = [], scratch,
  } = o;
  const P = project;
  ctx.save();
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = P.bg && P.bg !== 'blur' ? P.bg : '#000';
  ctx.fillRect(0, 0, W, H);
  const ready = media && mw && mh && (media.readyState === undefined || media.readyState >= 2);
  const px = Math.min(W, H) / 720;

  if (ready && seg) {
    // 模糊背景：先畫到很小的畫布再放大，便宜又自然
    if (P.bg === 'blur' && o.bgScratch) {
      const b = o.bgScratch;
      b.width = Math.max(8, Math.round(W / 18));
      b.height = Math.max(8, Math.round(H / 18));
      const bc = b.getContext('2d');
      bc.filter = 'none';
      drawMedia(bc, b.width, b.height, media, mw, mh, { ...seg, zoom: 1, kb: false }, 'cover', 0);
      ctx.imageSmoothingEnabled = true;
      ctx.filter = 'blur(2px) brightness(0.62)';
      ctx.drawImage(b, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
      ctx.filter = 'none';
    }
    const filter = cssFilter(seg, px, o.transBlur || 0);
    if (seg.mosaic && scratch) {
      scratch.width = Math.max(8, Math.round(W / 28));
      scratch.height = Math.max(8, Math.round(H / 28));
      const sc = scratch.getContext('2d');
      sc.clearRect(0, 0, scratch.width, scratch.height);
      sc.filter = filter;
      drawMedia(sc, scratch.width, scratch.height, media, mw, mh, seg, P.fit, o.progress);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(scratch, 0, 0, W, H);
      ctx.imageSmoothingEnabled = true;
    } else {
      ctx.filter = filter;
      drawMedia(ctx, W, H, media, mw, mh, seg, P.fit, o.progress);
      ctx.filter = 'none';
    }
    const a = seg.adj || {};
    // 色溫：疊一層暖色／冷色（柔光）
    if (a.t) {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = a.t > 0 ? `rgba(255,140,30,${Math.min(0.6, Math.abs(a.t) * 0.2)})` : `rgba(30,130,255,${Math.min(0.6, Math.abs(a.t) * 0.2)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (seg.filter === 'film') {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = 'rgba(0,95,110,0.28)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (a.v > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.hypot(W, H) / 2);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, 0.28 * a.v)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  ctx.filter = 'none';
  ctx.textBaseline = 'alphabetic';
  let stickers = 0;
  overlays.forEach((ov) => {
    if (ov.kind === 'sticker') { drawSticker(ctx, W, H, ov.text, stickers, P.style); stickers += 1; } else if (ov.kind === 'title') drawTitle(ctx, W, H, ov.text);
    else drawCaption(ctx, W, H, ov.text, P.style || {});
  });

  veil.forEach((v) => {
    if (v.alpha <= 0) return;
    ctx.globalAlpha = Math.min(1, v.alpha);
    ctx.fillStyle = v.color;
    ctx.fillRect(0, 0, W, H);
  });
  ctx.restore();
}
