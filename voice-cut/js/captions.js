/* 語音剪輯：自動字幕。
 * 找出影片裡一句一句講話的地方（silence.js），每句拿去辨識，結果變成跟著畫面走的字幕。
 * 辨識有兩種：網站有設 Groq 等辨識服務時，每句轉成 16kHz 的 WAV 送到網站伺服器（voice-api）；
 * 沒有的話就在瀏覽器裡用 Whisper 模型辨識（whisper.js），免費也不用帳號。
 */

// Whisper 遇到雜音或音樂時偶爾會「聽到」影片網站常見的片尾字，這些不是真的有人講
const JUNK = [/amara\.org/i, /字幕(由|提供|志願者)/, /明鏡(與|和)點點/, /打賞支持/, /^[\s。，、！？!?.…~-]*$/];

/** 整理辨識出來的一句：去掉幻聽、頭尾標點和多餘空白，太長就截斷 */
export function cleanCaption(text, max = 80) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
    .replace(/(.{2,8}?)(?:\s*\1){2,}/g, '$1') // 模型卡住時同一段一直重複，只留一次
    .replace(/^[，。、,.\s-]+|[，。、,.\s-]+$/g, '');
  if (!t || JUNK.some((re) => re.test(t))) return '';
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** 轉成 16kHz（Whisper 要的取樣率）；本來就是 16kHz 就原樣回傳 */
export function to16k(samples, rate) {
  if (rate === 16000) return samples;
  const n = Math.max(1, Math.round((samples.length * 16000) / rate));
  const out = new Float32Array(n);
  const k = rate / 16000;
  for (let i = 0; i < n; i += 1) {
    const x = i * k;
    const i0 = Math.min(samples.length - 1, Math.floor(x));
    const i1 = Math.min(samples.length - 1, i0 + 1);
    out[i] = samples[i0] + (samples[i1] - samples[i0]) * (x - i0);
  }
  return out;
}

export function encodeWav(samples, rate) {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i += 1) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7FFF, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/** 多聲道混成一聲道，取 [a, b] 秒 */
export function slice(channels, rate, a, b) {
  const i0 = Math.max(0, Math.floor(a * rate));
  const i1 = Math.min(channels[0].length, Math.ceil(b * rate));
  const out = new Float32Array(Math.max(0, i1 - i0));
  channels.forEach((ch) => { for (let i = i0; i < i1; i += 1) out[i - i0] += ch[i] / channels.length; });
  return out;
}

export async function captionStatus() {
  try {
    const res = await fetch('api/status', { cache: 'no-store' });
    if (!res.ok) return { transcribe: false };
    return await res.json();
  } catch (e) {
    return { transcribe: false, offline: true };
  }
}

export async function transcribe(wav, passcode) {
  const res = await fetch('api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav', ...(passcode ? { 'X-Voice-Cut-Pass': passcode } : {}) },
    body: wav,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `辨識失敗（${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return String(data.text || '').trim();
}
