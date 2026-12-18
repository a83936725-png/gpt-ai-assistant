/* 語音剪輯：執行指令。
 *
 * apply(project, command, ctx) → { project, msg, marks, effect, error }
 *   project 不會被改到，有變動時回傳新的（App 拿新舊比對來存「復原」）。
 *   effect 是要交給播放器做的事（播放、跳到、匯出、開檔…），這裡不碰畫面，所以能用 Jest 測。
 * ctx = { now: 目前位置（秒）, marks: {in, out} }
 */
import * as TL from './timeline.js';

export const FILTER_NAMES = {
  none: '原色', gray: '黑白', sepia: '復古', film: '電影感', fresh: '日系清新', vivid: '鮮豔',
};
export const ADJ_NAMES = {
  b: '亮度', c: '對比', s: '飽和度', t: '色溫', v: '暗角',
};
export const TRANS_NAMES = {
  none: '無', black: '黑場', white: '閃白', blur: '模糊',
};
export const RATIOS = ['original', '16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '21:9'];
export const HEIGHTS = [360, 480, 720, 1080, 1440, 2160];
export const FPS = [24, 25, 30, 50, 60];

export function newProject() {
  return {
    segments: [],
    overlays: [],
    style: { pos: 'bottom', size: 1, color: '#ffffff' },
    ratio: 'original',
    bg: 'blur',
    fit: 'contain',
    fadeIn: 0,
    fadeOut: 0,
    music: null,
    denoise: false,
    out: { height: 1080, fps: 30 },
  };
}

/** 秒數 → 「1:05.2」 */
export function fmt(t) {
  const s = Math.max(0, Math.round(t * 10) / 10);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}
export const secs = (d) => `${Math.round(d * 10) / 10} 秒`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

export function resolveAnchor(a, ctx, segs) {
  if (!a) return null;
  const T = TL.total(segs);
  if (typeof a.t === 'number') return a.t;
  if (typeof a.now === 'number') return (ctx.now || 0) + a.now;
  if (typeof a.end === 'number') return T - a.end;
  if (a.mark) {
    const v = ctx.marks ? ctx.marks[a.mark] : null;
    if (v != null) return v;
    return typeof a.or === 'number' ? a.or : null;
  }
  if (a.segStart) { const b = TL.segBounds(segs, a.segStart - 1); return b ? b[0] : null; }
  if (a.segEnd) { const b = TL.segBounds(segs, a.segEnd - 1); return b ? b[1] : null; }
  return null;
}

const hasMarks = (ctx) => ctx.marks && ctx.marks.in != null && ctx.marks.out != null && Math.abs(ctx.marks.out - ctx.marks.in) > 0.05;

/**
 * 範圍 → {a, b, whole, label}；講不清楚時回傳 {error}
 * fallback：沒講範圍時用哪一種（'this' 目前這段、'auto' 有標記用標記，否則整支影片）
 */
export function resolveRange(spec, ctx, segs, fallback = 'auto', opts = {}) {
  const T = TL.total(segs);
  let s = spec || { kind: fallback };
  if (s.kind === 'auto') s = hasMarks(ctx) ? { kind: 'marked' } : { kind: 'all' };
  if (s.kind === 'this') {
    if (hasMarks(ctx)) s = { kind: 'marked' };
    else if (segs.length > 1 || !opts.noWhole) {
      const loc = TL.locate(segs, ctx.now || 0);
      if (!loc) return { error: '時間軸是空的' };
      s = { kind: 'seg', a: loc.index + 1, b: loc.index + 1 };
    } else {
      return { error: '要剪哪裡？可以說「刪掉 10 秒到 20 秒」，或播放時說「起點」「終點」再說「刪掉這段」' };
    }
  }
  let a;
  let b;
  let label;
  if (s.kind === 'all') { a = 0; b = T; label = '整支影片'; } else if (s.kind === 'marked') {
    if (!hasMarks(ctx)) return { error: '還沒有標記範圍：播放時說「起點」，到要結束的地方說「終點」' };
    [a, b] = [Math.min(ctx.marks.in, ctx.marks.out), Math.max(ctx.marks.in, ctx.marks.out)];
  } else if (s.kind === 'seg') {
    const lo = Math.min(s.a, s.b);
    const hi = Math.max(s.a, s.b);
    if (lo < 1 || hi > segs.length) return { error: `沒有第 ${hi > segs.length ? hi : lo} 段，現在只有 ${segs.length} 段` };
    [a] = TL.segBounds(segs, lo - 1);
    [, b] = TL.segBounds(segs, hi - 1);
    label = lo === hi ? `第 ${lo} 段` : `第 ${lo}～${hi} 段`;
  } else if (s.kind === 'span') {
    a = resolveAnchor(s.from, ctx, segs);
    b = resolveAnchor(s.to, ctx, segs);
    if (a == null || b == null) return { error: '找不到那個位置（還沒標記起點或沒有那一段）' };
    if (a > b) [a, b] = [b, a];
  } else {
    return { error: '聽不懂範圍' };
  }
  a = clamp(a, 0, T);
  b = clamp(b, 0, T);
  if (b - a < 0.05) return { error: `範圍太短或超出影片（影片長 ${fmt(T)}）` };
  const whole = a <= 0.05 && b >= T - 0.05;
  return {
    a, b, whole, label: label || (whole ? '整支影片' : `${fmt(a)}–${fmt(b)}`),
  };
}

const patchProject = (P, segs, extra = {}) => ({ ...P, segments: segs, ...extra });

function onRange(P, cmd, ctx, fn, describe) {
  const R = resolveRange(cmd.range, ctx, P.segments, 'auto');
  if (R.error) return { error: R.error };
  const segs = R.whole ? TL.patchAll(P.segments, fn) : TL.patchRange(P.segments, R.a, R.b, fn);
  const usedMarks = cmd.range == null || cmd.range.kind === 'auto' || cmd.range.kind === 'marked' || cmd.range.kind === 'this';
  return {
    project: patchProject(P, segs),
    msg: `${R.label}：${describe}`,
    marks: usedMarks && hasMarks(ctx) ? { in: null, out: null } : undefined,
  };
}

function overlayRange(P, cmd, ctx, dur = 3) {
  const segs = P.segments;
  if (cmd.range) return resolveRange(cmd.range, ctx, segs, 'auto');
  if (hasMarks(ctx)) return resolveRange({ kind: 'marked' }, ctx, segs);
  const T = TL.total(segs);
  let a = clamp(ctx.now || 0, 0, T);
  if (T - a < 0.5) a = Math.max(0, T - dur);
  return {
    a, b: Math.min(T, a + dur), label: `${fmt(a)} 起 ${secs(Math.min(T, a + dur) - a)}`,
  };
}

const visibleAt = (P, now) => {
  const loc = TL.locate(P.segments, now);
  return loc ? TL.overlaysAt(P.overlays, loc.seg, loc.srcTime) : [];
};

export function apply(P, cmd, ctx = {}) {
  const segs = P.segments;
  const T = TL.total(segs);
  const now = clamp(ctx.now || 0, 0, T);
  const c = { ...ctx, now };
  const editing = !['help', 'openFile', 'music', 'stopListening', 'undo', 'redo', 'unsupported', 'exportSettings', 'textStyle', 'ratio', 'bg', 'fit', 'denoise'].includes(cmd.type);
  if (!segs.length && editing) return { error: '先加入一支影片（拖進來，或點「加入影片」）' };

  switch (cmd.type) {
    case 'play': {
      const from = cmd.from ? resolveAnchor(cmd.from, c, segs) : null;
      return { effect: { play: true, from }, msg: from != null ? `從 ${fmt(from)} 播放` : '播放' };
    }
    case 'pause': return { effect: { pause: true }, msg: '暫停' };
    case 'seek': {
      let t;
      if (typeof cmd.by === 'number') t = now + cmd.by;
      else if (cmd.seg) {
        const loc = TL.locate(segs, now);
        const i = clamp(loc.index + cmd.seg, 0, segs.length - 1);
        [t] = TL.segBounds(segs, i);
      } else t = resolveAnchor(cmd.to, c, segs);
      if (t == null) return { error: '找不到那個位置' };
      t = clamp(t, 0, T);
      return { effect: { seek: t }, msg: `跳到 ${fmt(t)}` };
    }
    case 'delete': {
      const R = resolveRange(cmd.range, c, segs, 'this', { noWhole: true });
      if (R.error) return { error: R.error };
      const next = TL.deleteRange(segs, R.a, R.b);
      return {
        project: patchProject(P, next),
        msg: `已刪除 ${R.label}（${secs(R.b - R.a)}），剩 ${fmt(TL.total(next))}`,
        marks: { in: null, out: null },
        effect: { seek: Math.min(R.a, TL.total(next)) },
      };
    }
    case 'keep': {
      const R = resolveRange(cmd.range, c, segs, 'this');
      if (R.error) return { error: R.error };
      const next = TL.keepRange(segs, R.a, R.b);
      return {
        project: patchProject(P, next), msg: `只留下 ${R.label}（${secs(R.b - R.a)}）`, marks: { in: null, out: null }, effect: { seek: 0 },
      };
    }
    case 'split': {
      const t = resolveAnchor(cmd.at || { now: 0 }, c, segs);
      if (t == null) return { error: '找不到要切的位置' };
      const { segs: next } = TL.splitAt(segs, clamp(t, 0, T));
      if (next.length === segs.length) return { error: `${fmt(t)} 已經是分段點或在影片頭尾` };
      return { project: patchProject(P, next), msg: `在 ${fmt(t)} 切開，現在有 ${next.length} 段` };
    }
    case 'markIn': {
      const t = clamp(resolveAnchor(cmd.at, c, segs) ?? now, 0, T);
      const out = ctx.marks && ctx.marks.out != null && ctx.marks.out > t ? ctx.marks.out : null;
      return { marks: { in: t, out }, msg: `起點 ${fmt(t)}${out == null ? '，到結束的地方說「終點」' : ''}` };
    }
    case 'markOut': {
      const t = clamp(resolveAnchor(cmd.at, c, segs) ?? now, 0, T);
      const inn = ctx.marks && ctx.marks.in != null && ctx.marks.in < t ? ctx.marks.in : 0;
      return { marks: { in: inn, out: t }, msg: `選好 ${fmt(inn)}–${fmt(t)}，可以說「刪掉這段」「兩倍速」「加字幕…」` };
    }
    case 'clearMarks': return { marks: { in: null, out: null }, msg: '清除標記' };

    case 'speed': return onRange(P, cmd, c, (s) => {
      s.speed = clamp(Math.round((cmd.value != null ? cmd.value : s.speed * cmd.factor) * 100) / 100, 0.1, 8);
      return s;
    }, cmd.value != null ? `${cmd.value} 倍速` : (cmd.factor > 1 ? '加快' : '放慢'));
    case 'volume': return onRange(P, cmd, c, (s) => {
      s.volume = clamp(cmd.value != null ? cmd.value : s.volume * cmd.factor, 0, 4);
      s.muted = false;
      return s;
    }, cmd.value != null ? `音量 ${Math.round(cmd.value * 100)}%` : (cmd.factor > 1 ? '大聲一點' : '小聲一點'));
    case 'mute': return onRange(P, cmd, c, (s) => { s.muted = cmd.value; return s; }, cmd.value ? '靜音' : '恢復聲音');
    case 'filter': return onRange(P, cmd, c, (s) => {
      s.filter = cmd.value;
      if (cmd.value === 'none') {
        s.adj = { ...TL.DEFAULT_ADJ }; s.blur = false; s.mosaic = false;
      }
      return s;
    }, cmd.value === 'none' ? '恢復原色（濾鏡、調節、特效都拿掉）' : `${FILTER_NAMES[cmd.value]}濾鏡`);
    case 'adjust': return onRange(P, cmd, c, (s) => {
      if (cmd.reset) { s.adj = { ...TL.DEFAULT_ADJ }; return s; }
      const v = cmd.value != null ? cmd.value : (s.adj[cmd.key] || 0) + cmd.delta;
      s.adj = { ...s.adj, [cmd.key]: clamp(v, -3, 3) };
      return s;
    }, cmd.reset ? '調節歸零' : `${ADJ_NAMES[cmd.key]}${cmd.value === 0 ? '關閉' : (cmd.delta < 0 ? '降低' : '提高')}`);
    case 'blur': return onRange(P, cmd, c, (s) => { s.blur = cmd.value; return s; }, cmd.value ? '模糊' : '取消模糊');
    case 'mosaic': return onRange(P, cmd, c, (s) => { s.mosaic = cmd.value; return s; }, cmd.value ? '馬賽克' : '取消馬賽克');
    case 'kenburns': return onRange(P, cmd, c, (s) => { s.kb = cmd.value; return s; }, cmd.value ? '慢慢放大（運鏡）' : '取消運鏡');
    case 'zoom': return onRange(P, cmd, c, (s) => {
      s.zoom = clamp(Math.round((cmd.value != null ? cmd.value : s.zoom * cmd.factor) * 100) / 100, 1, 4);
      return s;
    }, cmd.value === 1 ? '恢復原本大小' : '放大畫面');
    case 'rotate': return onRange(P, cmd, c, (s) => {
      s.rot = cmd.absolute ? 0 : (((s.rot + cmd.deg) % 360) + 360) % 360;
      return s;
    }, cmd.absolute ? '轉正' : `旋轉 ${cmd.deg > 0 ? '向右' : '向左'} ${Math.abs(cmd.deg)} 度`);
    case 'flip': return onRange(P, cmd, c, (s) => { s.flip = !s.flip; return s; }, '左右翻轉');

    case 'transition': {
      if (segs.length < 2) return { error: '只有一段，沒有接點能加轉場。先說「在這裡切一刀」或加入另一支影片' };
      if (cmd.seg) {
        if (cmd.seg < 2 || cmd.seg > segs.length) return { error: `轉場加在第 2～${segs.length} 段的開頭` };
        const next = segs.map((s, i) => (i === cmd.seg - 1 ? { ...s, trans: cmd.value } : s));
        return { project: patchProject(P, next), msg: `第 ${cmd.seg - 1}、${cmd.seg} 段之間：${TRANS_NAMES[cmd.value]}轉場` };
      }
      const next = segs.map((s, i) => (i > 0 ? { ...s, trans: cmd.value } : s));
      return { project: patchProject(P, next), msg: cmd.value === 'none' ? '拿掉所有轉場' : `每個接點都加上${TRANS_NAMES[cmd.value]}轉場（${segs.length - 1} 個）` };
    }
    case 'fade': {
      const extra = {};
      if (cmd.in !== undefined) extra.fadeIn = clamp(cmd.in, 0, 10);
      if (cmd.out !== undefined) extra.fadeOut = clamp(cmd.out, 0, 10);
      const parts = [];
      if (cmd.in !== undefined) parts.push(cmd.in ? `開頭淡入 ${secs(cmd.in)}` : '取消淡入');
      if (cmd.out !== undefined) parts.push(cmd.out ? `結尾淡出 ${secs(cmd.out)}` : '取消淡出');
      return { project: { ...P, ...extra }, msg: parts.join('、') };
    }
    case 'freeze': {
      const t = resolveAnchor(cmd.at, c, segs);
      if (t == null) return { error: '找不到要定格的位置' };
      const dur = clamp(cmd.dur || 2, 0.3, 15);
      const next = TL.insertFreeze(segs, clamp(t, 0, T - 0.05), dur);
      return { project: patchProject(P, next), msg: `在 ${fmt(t)} 定格 ${secs(dur)}` };
    }
    case 'duplicate': {
      const R = resolveRange(cmd.range, c, segs, 'this');
      if (R.error) return { error: R.error };
      return { project: patchProject(P, TL.duplicateRange(segs, R.a, R.b)), msg: `複製 ${R.label}，接在後面`, marks: { in: null, out: null } };
    }
    case 'move': {
      const from = cmd.seg === 'this' ? TL.locate(segs, now).index : cmd.seg - 1;
      if (from < 0 || from >= segs.length) return { error: `沒有第 ${cmd.seg} 段` };
      let to;
      if (cmd.to === 'first') to = 0;
      else if (cmd.to === 'last') to = segs.length - 1;
      else {
        const ref = (cmd.to.before || cmd.to.after) - 1;
        if (ref < 0 || ref >= segs.length) return { error: `沒有第 ${ref + 1} 段` };
        to = cmd.to.after ? ref + (ref < from ? 1 : 0) : ref - (ref > from ? 1 : 0);
      }
      const next = TL.moveSeg(segs, from, to);
      return { project: patchProject(P, next), msg: `第 ${from + 1} 段移到第 ${to + 1} 個位置` };
    }
    case 'swap': {
      if (cmd.a > segs.length || cmd.b > segs.length || cmd.a < 1 || cmd.b < 1) return { error: `現在只有 ${segs.length} 段` };
      return { project: patchProject(P, TL.swapSegs(segs, cmd.a - 1, cmd.b - 1)), msg: `第 ${cmd.a} 段和第 ${cmd.b} 段交換` };
    }

    case 'text':
    case 'sticker': {
      const R = overlayRange(P, cmd, c, cmd.style === 'title' ? 3 : 3);
      if (R.error) return { error: R.error };
      const kind = cmd.type === 'sticker' ? 'sticker' : (cmd.style === 'title' ? 'title' : 'text');
      const text = cmd.type === 'sticker' ? cmd.emoji : cmd.text;
      const pieces = TL.sourcePieces(segs, R.a, R.b).map((p) => ({ id: TL.newId('o'), kind, text, ...p }));
      if (!pieces.length) return { error: '這個位置沒有畫面' };
      const what = cmd.type === 'sticker' ? `${cmd.name}貼紙` : `${kind === 'title' ? '標題' : '字幕'}「${text}」`;
      return {
        project: { ...P, overlays: [...P.overlays, ...pieces] },
        msg: `加上${what}（${R.label}）`,
        marks: hasMarks(ctx) && !cmd.range ? { in: null, out: null } : undefined,
      };
    }
    case 'editText': {
      let target = visibleAt(P, now).filter((o) => o.kind !== 'sticker');
      if (!target.length) target = P.overlays.filter((o) => o.kind !== 'sticker').slice(-1);
      if (!target.length) return { error: '還沒有字幕可以改，先說「加字幕 …」' };
      const ids = new Set(target.map((o) => o.id));
      const old = target[0].text;
      // 同一句字幕被切成好幾塊時一起改
      const same = new Set(P.overlays.filter((o) => o.text === old && o.kind === target[0].kind).map((o) => o.id));
      return {
        project: { ...P, overlays: P.overlays.map((o) => (ids.has(o.id) || same.has(o.id) ? { ...o, text: cmd.text } : o)) },
        msg: `字幕「${old}」改成「${cmd.text}」`,
      };
    }
    case 'clearText': {
      const isKind = (o) => (cmd.kind === 'sticker' ? o.kind === 'sticker' : o.kind !== 'sticker');
      const name = cmd.kind === 'sticker' ? '貼紙' : '字幕';
      if (cmd.all) {
        const n = P.overlays.filter(isKind).length;
        if (!n) return { error: `沒有${name}` };
        return { project: { ...P, overlays: P.overlays.filter((o) => !isKind(o)) }, msg: `刪掉全部${name}（${n} 個）` };
      }
      let target = visibleAt(P, now).filter(isKind);
      if (!target.length) target = P.overlays.filter(isKind).slice(-1);
      if (!target.length) return { error: `沒有${name}可以刪` };
      const texts = new Set(target.map((o) => o.text));
      const ids = new Set(target.map((o) => o.id));
      return { project: { ...P, overlays: P.overlays.filter((o) => !ids.has(o.id)) }, msg: `刪掉${name}「${[...texts].join('、')}」` };
    }
    case 'textStyle': {
      const style = { ...P.style };
      const parts = [];
      if (cmd.pos) { style.pos = cmd.pos; parts.push({ top: '字幕放上面', middle: '字幕放中間', bottom: '字幕放下面' }[cmd.pos]); }
      if (cmd.size) { style.size = clamp(Math.round(style.size * cmd.size * 100) / 100, 0.5, 2.5); parts.push(cmd.size > 1 ? '字幕放大' : '字幕縮小'); }
      if (cmd.color) { style.color = cmd.color; parts.push(`字幕改${cmd.colorName}色`); }
      return { project: { ...P, style }, msg: parts.join('、') };
    }
    case 'ratio': return {
      project: { ...P, ratio: cmd.value },
      msg: cmd.value === 'original' ? '恢復原始比例' : `畫面比例 ${cmd.value}${cmd.value === '9:16' ? '（直式，適合 Reels／限動／抖音）' : ''}`,
    };
    case 'bg': return { project: { ...P, bg: cmd.value }, msg: `背景：${cmd.name}` };
    case 'fit': return { project: { ...P, fit: cmd.value }, msg: cmd.value === 'cover' ? '畫面填滿（會裁掉邊緣）' : '完整顯示畫面' };
    case 'denoise': return { project: { ...P, denoise: cmd.value }, msg: cmd.value ? '開啟降噪／人聲加強' : '關閉降噪' };
    case 'exportSettings': {
      const out = { ...P.out };
      if (cmd.height) out.height = nearest(HEIGHTS, cmd.height);
      if (cmd.fps) out.fps = nearest(FPS, cmd.fps);
      return { project: { ...P, out }, msg: `匯出設定：${out.height}p、${out.fps} 幀` };
    }
    case 'music': {
      if (cmd.action === 'add') return { effect: { openFile: 'audio' }, msg: '請選一首音樂檔（瀏覽器規定選檔案要點一下）' };
      if (!P.music) return { error: '還沒有背景音樂，說「加入背景音樂」' };
      if (cmd.action === 'remove') return { project: { ...P, music: null }, msg: '刪掉背景音樂' };
      if (cmd.action === 'fade') return { project: { ...P, music: { ...P.music, fade: true } }, msg: '背景音樂結尾淡出' };
      const volume = clamp(cmd.value != null ? cmd.value : P.music.volume * cmd.factor, 0, 2);
      return { project: { ...P, music: { ...P.music, volume } }, msg: `背景音樂音量 ${Math.round(volume * 100)}%` };
    }
    case 'removeSilence': return { effect: { silence: cmd.level || 'normal' }, msg: '分析哪裡沒講話…' };
    case 'autoCaptions': return { effect: { captions: true }, msg: '自動上字幕…' };
    case 'exportVideo': {
      let project;
      if (cmd.height || cmd.fps) {
        const out = { ...P.out };
        if (cmd.height) out.height = nearest(HEIGHTS, cmd.height);
        if (cmd.fps) out.fps = nearest(FPS, cmd.fps);
        project = { ...P, out };
      }
      return { project, effect: { export: { audioOnly: !!cmd.audioOnly } }, msg: cmd.audioOnly ? '匯出聲音' : '開始匯出影片' };
    }
    case 'snapshot': return { effect: { snapshot: true }, msg: '截圖' };
    case 'undo': return { effect: { undo: true } };
    case 'redo': return { effect: { redo: true } };
    case 'reset': return { effect: { reset: true } };
    case 'openFile': return { effect: { openFile: 'video' }, msg: '請點「加入影片」選檔案（瀏覽器規定選檔案要點一下）' };
    case 'help': return { effect: { help: true }, msg: '指令說明' };
    case 'stopListening': return { effect: { stopListening: true }, msg: '關掉麥克風' };
    case 'unsupported': return { error: `「${cmd.feature}」目前還做不到（列在功能表的「之後」）` };
    default: return { error: '聽不懂這個指令' };
  }
}
