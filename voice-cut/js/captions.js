/* 語音剪輯：自動字幕。
 * 找出影片裡一句一句講話的地方（silence.js），每句轉成 16kHz 的 WAV 送到網站伺服器辨識（voice-api），
 * 結果變成跟著畫面走的字幕。伺服器要先開通（見 voice-cut/README.md），沒開通時按鈕會說明。
 */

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
