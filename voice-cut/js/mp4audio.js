/* 語音剪輯：從 MP4／MOV 影片裡只讀出聲音那一軌。
 * 瀏覽器沒辦法把超過 2 GB 的檔案整支讀進記憶體（DJI、GoPro、手機錄的 4K 影片常常超過），
 * 所以先讀檔案的目錄（moov），找出 AAC 聲音每一小段在檔案的哪裡，只讀那些，
 * 每段前面加 7 個位元組的 ADTS 標頭，變成一個 .aac 交給瀏覽器解碼。4 GB 的影片，聲音通常只有幾 MB。
 *
 * read(offset, length) 要回傳 Promise<Uint8Array>：瀏覽器裡用 file.slice，測試裡用 fs。
 */

const MOOV_MAX = 256 * 1048576; // 目錄再大也不會到這樣，超過就當檔案壞了
const GAP = 64 * 1024; // 兩段聲音中間只隔這麼一點就一起讀，少讀幾次檔案
const RANGE_MAX = 8 * 1048576;
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const TOP = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'uuid', 'meta', 'udta', 'styp', 'sidx', 'moof', 'mfra']);

const fail = (msg, code) => Object.assign(new Error(msg), code ? { code } : {});
const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const u32 = (b, o) => ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
const i32 = (b, o) => u32(b, o) | 0;
const fourcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

/** 一層一層的盒子（box）：回傳 [{ type, start（內容開始）, end }] */
function boxes(b, from = 0, to = b.length) {
  const out = [];
  let p = from;
  while (p + 8 <= to) {
    let size = u32(b, p);
    const type = fourcc(b, p + 4);
    let head = 8;
    if (size === 1) { size = u64(b, p + 8); head = 16; } else if (size === 0) size = to - p;
    if (size < head || p + size > to) break;
    out.push({ type, start: p + head, end: p + size });
    p += size;
  }
  return out;
}
const child = (b, box, type) => box && boxes(b, box.start, box.end).find((x) => x.type === type);
const path = (b, box, ...types) => types.reduce((x, t) => child(b, x, t), box);

/** 看開頭像不像 MP4／MOV */
export function looksLikeMp4(head) {
  return head && head.length >= 8 && TOP.has(fourcc(head, 4));
}

/** 檔案最上層找 moov，整塊讀回來（moov 可能在最前面，也可能在聲音影像資料後面） */
async function readMoov(read, size) {
  let p = 0;
  for (let n = 0; n < 100000 && p + 8 <= size; n += 1) {
    const h = await read(p, Math.min(16, size - p));
    let len = u32(h, 0);
    const type = fourcc(h, 4);
    if (len === 1) len = u64(h, 8); else if (len === 0) len = size - p;
    if (len < 8 || p + len > size) break;
    if (type === 'moov') {
      if (len > MOOV_MAX) throw fail('影片的目錄太大，讀不了');
      return read(p, len);
    }
    p += len;
  }
  throw fail('找不到影片的目錄（moov），檔案可能沒錄完整');
}

/** MPEG-4 描述子的長度（每個位元組 7 個位元，最高位元是「後面還有」） */
function descLen(b, o) {
  let len = 0;
  let p = o;
  for (let i = 0; i < 4; i += 1) {
    const x = b[p]; p += 1;
    len = (len << 7) | (x & 0x7f);
    if (!(x & 0x80)) break;
  }
  return [len, p];
}

/** esds 裡的 AudioSpecificConfig；不是 AAC 就回傳 null */
function ascFromEsds(b, box) {
  let p = box.start + 4; // version + flags
  if (b[p] !== 0x03) return null;
  let len;
  [len, p] = descLen(b, p + 1);
  const flags = b[p + 2];
  p += 3;
  if (flags & 0x80) p += 2;
  if (flags & 0x40) p += 1 + b[p];
  if (flags & 0x20) p += 2;
  if (b[p] !== 0x04) return null;
  [len, p] = descLen(b, p + 1);
  const oti = b[p];
  if (![0x40, 0x66, 0x67, 0x68].includes(oti)) return null; // MPEG-4 AAC、MPEG-2 AAC
  p += 13;
  if (b[p] !== 0x05) return null;
  [len, p] = descLen(b, p + 1);
  return b.slice(p, p + len);
}

/** 讀 AudioSpecificConfig：AAC 的種類、取樣率、聲道 */
export function parseAsc(asc) {
  let bit = 0;
  const bits = (n) => {
    let v = 0;
    for (let i = 0; i < n; i += 1, bit += 1) v = (v << 1) | ((asc[bit >> 3] >> (7 - (bit & 7))) & 1);
    return v;
  };
  const aot = () => { const t = bits(5); return t === 31 ? 32 + bits(6) : t; };
  const freq = () => { const i = bits(4); return i === 15 ? { index: RATES.indexOf(bits(24)) } : { index: i }; };
  let objectType = aot();
  const { index } = freq();
  const channels = bits(4);
  if (objectType === 5 || objectType === 29) { // HE-AAC：外面是 SBR，裡面的才是 AAC 本體
    freq();
    objectType = aot();
  }
  return { objectType, freqIndex: index, rate: RATES[index], channels };
}

/** 一段 AAC 前面要加的 ADTS 標頭（7 個位元組，不含 CRC） */
export function adtsHeader(cfg, payload) {
  const len = payload + 7;
  return [
    0xff, 0xf1,
    ((cfg.objectType - 1) << 6) | (cfg.freqIndex << 2) | ((cfg.channels >> 2) & 1),
    ((cfg.channels & 3) << 6) | (len >> 11),
    (len >> 3) & 0xff,
    ((len & 7) << 5) | 0x1f,
    0xfc,
  ];
}

function table(b, box, entry, read) {
  if (!box) return [];
  const n = u32(b, box.start + 4);
  const out = new Array(n);
  for (let i = 0; i < n; i += 1) out[i] = read(box.start + 8 + i * entry);
  return out;
}

/** 解析一個聲音軌；不是 AAC 回傳 { notAac: 格式代號 } */
function audioTrack(b, trak, movieScale) {
  const mdia = child(b, trak, 'mdia');
  const mdhd = child(b, mdia, 'mdhd');
  const stbl = path(b, mdia, 'minf', 'stbl');
  const stsd = child(b, stbl, 'stsd');
  if (!mdhd || !stbl || !stsd) return null;
  const v1 = b[mdhd.start] === 1;
  const scale = u32(b, mdhd.start + (v1 ? 20 : 12));
  const duration = v1 ? u64(b, mdhd.start + 24) : u32(b, mdhd.start + 16);

  // 聲音格式（stsd 第一個項目）：mp4a 後面接 esds；MOV 的 esds 有時包在 wave 裡
  const e = stsd.start + 8;
  const format = fourcc(b, e + 4);
  if (format !== 'mp4a') return { notAac: format };
  const ver = u16(b, e + 16);
  const kids = { start: e + 36 + (ver === 1 ? 16 : ver === 2 ? 36 : 0), end: e + u32(b, e) };
  const esds = child(b, kids, 'esds') || path(b, child(b, kids, 'wave'), 'esds');
  const asc = esds && ascFromEsds(b, esds);
  if (!asc) return { notAac: 'mp4a' };
  const cfg = parseAsc(asc);
  if (cfg.objectType < 1 || cfg.objectType > 4 || cfg.freqIndex < 0 || cfg.freqIndex > 12 || cfg.channels < 1 || cfg.channels > 7) {
    return { notAac: `AAC（種類 ${cfg.objectType}、聲道 ${cfg.channels}）` };
  }

  // 每一小段（sample）的大小、每一塊（chunk）在檔案的哪裡、每塊有幾小段
  const stsz = child(b, stbl, 'stsz');
  const co64 = child(b, stbl, 'co64');
  if (!stsz) throw fail('影片的聲音目錄不完整');
  const fixed = u32(b, stsz.start + 4);
  const count = u32(b, stsz.start + 8);
  const sizes = fixed ? new Array(count).fill(fixed) : Array.from({ length: count }, (_, i) => u32(b, stsz.start + 12 + i * 4));
  const offsets = co64 ? table(b, co64, 8, (o) => u64(b, o)) : table(b, child(b, stbl, 'stco'), 4, (o) => u32(b, o));
  const stsc = table(b, child(b, stbl, 'stsc'), 12, (o) => [u32(b, o), u32(b, o + 4)]);
  if (!count || !offsets.length || !stsc.length) throw fail('影片的聲音目錄是空的', 'no-samples');

  const chunks = [];
  let s = 0;
  for (let i = 0; i < stsc.length && s < count; i += 1) {
    const last = i + 1 < stsc.length ? stsc[i + 1][0] - 1 : offsets.length;
    for (let c = stsc[i][0] - 1; c < last && s < count; c += 1) {
      const n = Math.min(stsc[i][1], count - s);
      let bytes = 0;
      for (let k = 0; k < n; k += 1) bytes += sizes[s + k];
      chunks.push({ offset: offsets[c], first: s, count: n, bytes });
      s += n;
    }
  }
  if (s < count) throw fail('影片的聲音目錄對不起來');

  // 剪輯清單（elst）：前面空白（聲音晚開始）、開頭要跳過的編碼器暖身
  let lead = 0;
  let skip = 0;
  const elst = path(b, trak, 'edts', 'elst');
  if (elst) {
    const ev1 = b[elst.start] === 1;
    const step = ev1 ? 20 : 12;
    const n = u32(b, elst.start + 4);
    for (let i = 0; i < n; i += 1) {
      const o = elst.start + 8 + i * step;
      const segDur = ev1 ? u64(b, o) : u32(b, o);
      const mediaTime = ev1 ? i32(b, o + 8) * 4294967296 + u32(b, o + 12) : i32(b, o + 4);
      if (mediaTime === -1) { lead += movieScale ? segDur / movieScale : 0; continue; }
      skip = scale ? Math.max(0, mediaTime) / scale : 0;
      break;
    }
  }
  return { cfg, sizes, chunks, lead, skip, duration: scale ? duration / scale : 0 };
}

/** 找出影片裡的 AAC 聲音軌，讀出來包成 ADTS。沒有聲音軌時丟出 code = 'no-audio' 的錯誤 */
export async function mp4AudioToAdts(read, size, { parallel = 8 } = {}) {
  const b = await readMoov(read, size);
  const moov = { start: 8, end: b.length };
  if (u32(b, 0) === 1) moov.start = 16;
  const mvhd = child(b, moov, 'mvhd');
  const movieScale = mvhd ? u32(b, mvhd.start + (b[mvhd.start] === 1 ? 20 : 12)) : 0;

  let track = null;
  let other = null;
  for (const trak of boxes(b, moov.start, moov.end).filter((x) => x.type === 'trak')) {
    const hdlr = path(b, trak, 'mdia', 'hdlr');
    if (!hdlr || fourcc(b, hdlr.start + 8) !== 'soun') continue;
    const t = audioTrack(b, trak, movieScale);
    if (t && t.notAac) { other = other || t.notAac; continue; }
    if (t) { track = t; break; }
  }
  if (!track) {
    if (other) throw fail(`聲音格式是 ${other.trim()}，不是 AAC`);
    throw fail('這支影片沒有聲音', 'no-audio');
  }

  // 相鄰的塊一起讀
  const { chunks, sizes, cfg } = track;
  const ranges = [];
  chunks.forEach((c) => {
    if (c.offset + c.bytes > size) throw fail('聲音的位置超出檔案，檔案可能沒錄完整');
    const r = ranges[ranges.length - 1];
    const gap = r ? c.offset - (r.offset + r.length) : -1;
    if (r && gap >= 0 && gap <= GAP && c.offset + c.bytes - r.offset <= RANGE_MAX) {
      r.length = c.offset + c.bytes - r.offset;
      r.chunks.push(c);
    } else {
      ranges.push({ offset: c.offset, length: c.bytes, chunks: [c] });
    }
  });

  let total = 0;
  sizes.forEach((n) => { total += n + 7; });
  const out = new Uint8Array(total);
  const at = new Array(sizes.length);
  let pos = 0;
  sizes.forEach((n, i) => {
    if (n + 7 > 8191) throw fail('聲音有一段太長，不像 AAC');
    at[i] = pos;
    out.set(adtsHeader(cfg, n), pos);
    pos += n + 7;
  });

  let next = 0;
  const worker = async () => {
    while (next < ranges.length) {
      const r = ranges[next]; next += 1;
      const data = await read(r.offset, r.length);
      if (data.length < r.length) throw fail('聲音讀到一半檔案就結束了');
      r.chunks.forEach((c) => {
        let p = c.offset - r.offset;
        for (let k = c.first; k < c.first + c.count; k += 1) {
          out.set(data.subarray(p, p + sizes[k]), at[k] + 7);
          p += sizes[k];
        }
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, ranges.length) }, worker));

  return {
    adts: out,
    frames: sizes.length,
    rate: cfg.rate,
    channels: cfg.channels,
    duration: track.duration,
    lead: track.lead,
    skip: track.skip,
  };
}
