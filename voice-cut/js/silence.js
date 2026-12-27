/* 語音剪輯：分析影片的聲音。
 *   - 自動剪氣口：找出沒講話的地方（findSilences）
 *   - 自動字幕：找出一句一句講話的地方（speechPhrases），一句一句送去辨識
 *   - 時間軸上的聲波（envelope 的 peak）
 * 前面三個是純函式；decodeAudio 只在瀏覽器裡用。
 */
import { looksLikeMp4, mp4AudioToAdts } from './mp4audio.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 每 win 秒算一次音量（dB）和最大值；多聲道先混成一個 */
export function envelope(channels, rate, win = 0.02) {
  const size = Math.max(1, Math.round(rate * win));
  const len = channels[0] ? channels[0].length : 0;
  const n = Math.ceil(len / size);
  const db = new Float32Array(n);
  const peak = new Float32Array(n);
  const nc = channels.length;
  for (let k = 0; k < n; k += 1) {
    let sum = 0;
    let pk = 0;
    const end = Math.min(len, (k + 1) * size);
    for (let i = k * size; i < end; i += 1) {
      let v = 0;
      for (let c = 0; c < nc; c += 1) v += channels[c][i];
      v /= nc;
      sum += v * v;
      const a = Math.abs(v);
      if (a > pk) pk = a;
    }
    const rms = Math.sqrt(sum / Math.max(1, end - k * size));
    db[k] = 20 * Math.log10(rms + 1e-9);
    peak[k] = pk;
  }
  return { db, peak, step: size / rate };
}

/** 依這支影片的底噪和講話音量，決定多小聲算「沒講話」 */
export function autoThreshold(db, bias = 0) {
  const arr = Array.from(db).filter(Number.isFinite).sort((a, b) => a - b);
  if (!arr.length) return -40;
  const q = (p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];
  const floor = q(0.1);
  const loud = q(0.95);
  if (loud - floor < 6) return floor - 1; // 整支一樣大聲（或一樣安靜）：不剪
  return clamp(floor + (loud - floor) * 0.35 + bias, -62, -14);
}

/** 安靜超過 minSilence 秒的地方；前後各留 pad 秒，聽起來才不會太趕 */
export function findSilences(db, step, { threshold = -40, minSilence = 0.5, pad = 0.12 } = {}) {
  const out = [];
  const n = db.length;
  let start = -1;
  for (let k = 0; k <= n; k += 1) {
    const quiet = k < n && db[k] < threshold;
    if (quiet && start < 0) start = k;
    if (!quiet && start >= 0) {
      const a = start * step;
      const b = k * step;
      if (b - a >= minSilence) {
        const aa = start === 0 ? 0 : a + pad;
        const bb = k === n ? b : b - pad;
        if (bb - aa > 0.05) out.push([Math.round(aa * 1000) / 1000, Math.round(bb * 1000) / 1000]);
      }
      start = -1;
    }
  }
  return out;
}

export const SILENCE_LEVELS = {
  light: { minSilence: 1.0, pad: 0.25, bias: -4, name: '保守' },
  normal: { minSilence: 0.55, pad: 0.12, bias: 0, name: '標準' },
  strong: { minSilence: 0.3, pad: 0.06, bias: 4, name: '積極' },
};

/** 一句一句講話的時間 [開始, 結束]；太長的句子切成 maxLen 秒以內 */
export function speechPhrases(db, step, {
  threshold = -40, minGap = 0.35, maxLen = 12, pad = 0.15,
} = {}) {
  const dur = db.length * step;
  const quiet = findSilences(db, step, { threshold, minSilence: minGap, pad: 0 });
  const talk = [];
  let at = 0;
  quiet.forEach(([a, b]) => { if (a - at > 0.15) talk.push([at, a]); at = b; });
  if (dur - at > 0.15) talk.push([at, dur]);
  const out = [];
  talk.forEach(([a, b]) => {
    let s = Math.max(0, a - pad);
    const e = Math.min(dur, b + pad);
    while (e - s > maxLen) { out.push([s, s + maxLen]); s += maxLen; }
    if (e - s > 0.25) out.push([s, e]);
  });
  return out.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]);
}

/** 瀏覽器最多只能把這麼大的檔案整支讀進記憶體（Chrome 超過 2 GB 會讀失敗） */
export const WHOLE_FILE_MAX = 2 ** 31 - 1;

/** 讀影片檔裡的聲音（降到 rate 取樣率省記憶體）；瀏覽器專用。
 * MP4／MOV 只讀聲音那一軌（mp4audio.js），再大的檔案都可以；其他格式或讀不出來時，才把整支讀進來解碼。
 * 確定沒有聲音時丟出 code = 'no-audio' 的錯誤；超過 2 GB 又讀不出聲音時，錯誤訊息會說原因。
 */
export async function decodeAudio(file, rate = 16000) {
  const Ctx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Ctx) throw new Error('這個瀏覽器不能分析聲音');
  const decode = (buf) => new Promise((resolve, reject) => {
    const ctx = new Ctx(1, 1, rate);
    const p = ctx.decodeAudioData(buf, resolve, reject);
    if (p && p.then) p.then(resolve, reject);
  });
  const read = async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());

  let why = null;
  if (looksLikeMp4(await read(0, 16))) {
    try {
      const track = await mp4AudioToAdts(read, file.size);
      const audio = await decode(track.adts.buffer);
      // 解出來的長度要跟影片目錄寫的差不多，不然就是讀錯了，改用整支讀的方法
      if (track.duration && Math.abs(audio.duration - track.duration) > Math.max(1, track.duration * 0.03)) throw new Error('聲音長度對不起來');
      return shifted(audio, track.lead, track.skip);
    } catch (err) {
      if (err.code === 'no-audio') throw err;
      why = err;
    }
  }
  if (file.size > WHOLE_FILE_MAX) {
    throw new Error(`檔案超過 2 GB，瀏覽器沒辦法整支讀進來${why && why.code !== 'no-samples' ? `，也沒辦法只讀聲音（${why.message}）` : '；MP4、MOV 才能只讀聲音那一軌'}`);
  }
  let audio;
  try {
    audio = await decode(await file.arrayBuffer());
  } catch (err) {
    throw Object.assign(new Error('這支影片沒有聲音，或聲音格式讀不了'), { code: 'no-audio' });
  }
  return shifted(audio, 0, 0);
}

/** 照影片的剪輯清單對齊：前面補 lead 秒空白、跳過開頭 skip 秒 */
function shifted(audio, lead, skip) {
  const r = audio.sampleRate;
  const a = Math.round(skip * r);
  const z = Math.round(lead * r);
  const channels = [];
  for (let c = 0; c < audio.numberOfChannels; c += 1) {
    const d = audio.getChannelData(c);
    if (!a && !z) { channels.push(d); continue; }
    const out = new Float32Array(z + Math.max(0, d.length - a));
    out.set(d.subarray(a), z);
    channels.push(out);
  }
  return { channels, rate: r, duration: channels[0] ? channels[0].length / r : 0 };
}
