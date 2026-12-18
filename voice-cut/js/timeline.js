/* 語音剪輯：時間軸的純函式（不改原本的陣列，一律回傳新的）。
 *
 * 時間軸 = 一串片段（segment），每段指向一個素材（src）裡的一段時間 [start, end)，加上自己的設定：
 *   speed 變速、volume/muted 音量、filter 濾鏡、adj 調節、blur/mosaic 特效、zoom/kb/rot/flip 畫面、trans 轉場、hold 定格
 * 「輸出時間」是剪好的影片上的時間；每段在輸出上佔 (end - start) / speed 秒。
 * 定格片段：hold = 停住的那一格在素材上的時間，start/end 只用來算長度（0 ~ 秒數）。
 */

export const EPS = 0.04; // 比這更短的片段不留（約一格）

let counter = 0;
export const newId = (p = 's') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const DEFAULT_ADJ = Object.freeze({
  b: 0, c: 0, s: 0, t: 0, v: 0,
});

export function makeSegment(src, start, end, extra = {}) {
  return {
    id: newId(),
    src,
    start,
    end,
    speed: 1,
    volume: 1,
    muted: false,
    filter: 'none',
    adj: { ...DEFAULT_ADJ },
    blur: false,
    mosaic: false,
    zoom: 1,
    kb: false,
    rot: 0,
    flip: false,
    trans: 'none',
    hold: null,
    ...extra,
  };
}

const copy = (seg, extra = {}) => ({ ...seg, adj: { ...seg.adj }, ...extra });

export const segDur = (s) => Math.max(0, (s.end - s.start) / (s.speed || 1));

export function total(segs) {
  return segs.reduce((a, s) => a + segDur(s), 0);
}

/** 每段在輸出上的開始時間，最後多一個 = 總長 */
export function starts(segs) {
  const out = [0];
  segs.forEach((s) => out.push(out[out.length - 1] + segDur(s)));
  return out;
}

/** 輸出時間 t 在哪一段、段內第幾秒、素材上的時間 */
export function locate(segs, t) {
  if (!segs.length) return null;
  const st = starts(segs);
  const T = st[st.length - 1];
  const time = Math.min(Math.max(0, t), T);
  let i = segs.findIndex((s, k) => time < st[k + 1]);
  if (i < 0) i = segs.length - 1;
  const seg = segs[i];
  const offset = Math.min(time - st[i], segDur(seg));
  const srcTime = seg.hold != null ? seg.hold : seg.start + offset * (seg.speed || 1);
  return {
    index: i, seg, offset, srcTime, segStart: st[i], segEnd: st[i + 1],
  };
}

/** 在輸出時間 t 切開；回傳新的片段陣列和「t 之後第一段」的位置 */
export function splitAt(segs, t) {
  const st = starts(segs);
  const T = st[st.length - 1];
  if (t <= EPS) return { segs: segs.slice(), index: 0 };
  if (t >= T - EPS) return { segs: segs.slice(), index: segs.length };
  for (let i = 0; i < segs.length; i += 1) {
    if (Math.abs(t - st[i]) <= EPS) return { segs: segs.slice(), index: i };
    if (t > st[i] && t < st[i + 1]) {
      if (st[i + 1] - t <= EPS) return { segs: segs.slice(), index: i + 1 };
      const seg = segs[i];
      const cut = seg.start + (t - st[i]) * (seg.speed || 1);
      const a = copy(seg, { end: cut });
      const b = copy(seg, { id: newId(), start: cut, trans: 'none' });
      return { segs: [...segs.slice(0, i), a, b, ...segs.slice(i + 1)], index: i + 1 };
    }
  }
  return { segs: segs.slice(), index: segs.length };
}

/** 切開 a、b 兩點，回傳中間那些片段的位置 [i, j) */
export function cutRange(segs, a, b) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const first = splitAt(segs, lo);
  // 第一刀之後，hi 的位置不變（切開不改長度）
  const second = splitAt(first.segs, hi);
  return { segs: second.segs, i: first.index, j: second.index };
}

export function deleteRange(segs, a, b) {
  const { segs: s, i, j } = cutRange(segs, a, b);
  const out = [...s.slice(0, i), ...s.slice(j)];
  if (out[0]) out[0] = copy(out[0], { trans: 'none' });
  return out;
}

export function keepRange(segs, a, b) {
  const { segs: s, i, j } = cutRange(segs, a, b);
  const out = s.slice(i, j);
  if (out[0]) out[0] = copy(out[0], { trans: 'none' });
  return out;
}

/** 把範圍內每一段交給 fn 改設定 */
export function patchRange(segs, a, b, fn) {
  const { segs: s, i, j } = cutRange(segs, a, b);
  return s.map((seg, k) => (k >= i && k < j ? fn(copy(seg)) : seg));
}

export function patchAll(segs, fn) {
  return segs.map((seg) => fn(copy(seg)));
}

/** 段落 i（從 0 算）在輸出上的 [開始, 結束] */
export function segBounds(segs, i) {
  if (i < 0 || i >= segs.length) return null;
  const st = starts(segs);
  return [st[i], st[i + 1]];
}

export function moveSeg(segs, from, to) {
  if (from < 0 || from >= segs.length) return segs;
  const out = segs.slice();
  const [seg] = out.splice(from, 1);
  const at = Math.max(0, Math.min(out.length, to));
  out.splice(at, 0, seg);
  return out.map((s, k) => (k === 0 ? copy(s, { trans: 'none' }) : s));
}

export function swapSegs(segs, a, b) {
  if (a < 0 || b < 0 || a >= segs.length || b >= segs.length) return segs;
  const out = segs.slice();
  [out[a], out[b]] = [out[b], out[a]];
  return out.map((s, k) => (k === 0 ? copy(s, { trans: 'none' }) : s));
}

/** 範圍內的片段複製一份，接在範圍後面 */
export function duplicateRange(segs, a, b) {
  const { segs: s, i, j } = cutRange(segs, a, b);
  const dup = s.slice(i, j).map((seg) => copy(seg, { id: newId() }));
  return [...s.slice(0, j), ...dup, ...s.slice(j)];
}

/** 在 t 插入一段定格（停在 t 那一格 dur 秒） */
export function insertFreeze(segs, t, dur) {
  const loc = locate(segs, t);
  if (!loc) return segs;
  const { segs: s, index } = splitAt(segs, t);
  const frame = loc.seg.hold != null ? loc.seg.hold : Math.min(loc.srcTime, loc.seg.end - 0.04);
  const freeze = copy(loc.seg, {
    id: newId(), start: 0, end: dur, speed: 1, hold: frame, trans: 'none', kb: false,
  });
  return [...s.slice(0, index), freeze, ...s.slice(index)];
}

/** 從某個素材裡挖掉一些時間（素材上的時間）；自動剪氣口用 */
export function removeSourceRanges(segs, src, ranges) {
  const sorted = ranges.slice().sort((x, y) => x[0] - y[0]);
  const out = [];
  segs.forEach((seg) => {
    if (seg.src !== src || seg.hold != null) { out.push(seg); return; }
    let pieces = [[seg.start, seg.end]];
    sorted.forEach(([a, b]) => {
      const next = [];
      pieces.forEach(([p, q]) => {
        if (b <= p || a >= q) { next.push([p, q]); return; }
        if (a > p) next.push([p, a]);
        if (b < q) next.push([b, q]);
      });
      pieces = next;
    });
    pieces.filter(([p, q]) => q - p > EPS).forEach(([p, q], k) => {
      out.push(copy(seg, k === 0 && p === seg.start ? { start: p, end: q } : {
        id: newId(), start: p, end: q, trans: 'none',
      }));
    });
  });
  return out;
}

/** 輸出時間 [a, b] 對到素材上是哪幾段（字幕、貼紙用） */
export function sourcePieces(segs, a, b) {
  const st = starts(segs);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const out = [];
  segs.forEach((seg, i) => {
    const s0 = Math.max(lo, st[i]);
    const s1 = Math.min(hi, st[i + 1]);
    if (s1 - s0 <= 0.001) return;
    if (seg.hold != null) { out.push({ src: seg.src, from: seg.hold - 0.02, to: seg.hold + 0.02 }); return; }
    const sp = seg.speed || 1;
    out.push({ src: seg.src, from: seg.start + (s0 - st[i]) * sp, to: seg.start + (s1 - st[i]) * sp });
  });
  return out;
}

/** 素材上的一段時間 [from, to] 出現在輸出上的哪些地方（時間軸上畫字幕記號用） */
export function outputPieces(segs, src, from, to) {
  const st = starts(segs);
  const out = [];
  segs.forEach((seg, i) => {
    if (seg.src !== src) return;
    if (seg.hold != null) {
      if (seg.hold >= from && seg.hold <= to) out.push([st[i], st[i + 1]]);
      return;
    }
    const a = Math.max(from, seg.start);
    const b = Math.min(to, seg.end);
    if (b - a <= 0.001) return;
    const sp = seg.speed || 1;
    out.push([st[i] + (a - seg.start) / sp, st[i] + (b - seg.start) / sp]);
  });
  return out;
}

/** 現在畫面上該出現哪些字幕、貼紙 */
export function overlaysAt(overlays, seg, srcTime) {
  if (!seg) return [];
  return overlays.filter((o) => o.src === seg.src && srcTime >= o.from && srcTime < o.to);
}
