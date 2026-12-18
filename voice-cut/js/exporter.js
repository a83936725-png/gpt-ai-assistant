/* 語音剪輯：匯出。
 * 照時間軸即時播一遍，把畫布和聲音錄起來（MediaRecorder）。不用上傳、不用裝軟體；代價是匯出時間 = 影片長度。
 * 瀏覽器能錄 MP4 就錄 MP4（新版 Chrome、Safari），不行就錄 WebM 並補上影片長度。
 */

export function pickMime(audioOnly) {
  if (typeof MediaRecorder === 'undefined') return null;
  const list = audioOnly
    ? ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
    : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return list.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

export function extFor(type, audioOnly) {
  if (/mp4/.test(type)) return audioOnly ? 'm4a' : 'mp4';
  return 'webm';
}

// ---- WebM 補長度：MediaRecorder 錄的 WebM 沒寫影片長度，有些播放器不能拉時間軸 ----
function find(buf, pat, from = 0, to = buf.length) {
  for (let i = from; i <= to - pat.length; i += 1) {
    let ok = true;
    for (let k = 0; k < pat.length; k += 1) if (buf[i + k] !== pat[k]) { ok = false; break; }
    if (ok) return i;
  }
  return -1;
}

function readVint(buf, pos) {
  const b = buf[pos];
  let width = 1;
  while (width <= 8 && !(b & (0x80 >> (width - 1)))) width += 1;
  let value = b & (0xFF >> width);
  for (let i = 1; i < width; i += 1) value = value * 256 + buf[pos + i];
  return { width, value };
}

function writeVint(value, width) {
  const out = new Uint8Array(width);
  let v = value;
  for (let i = width - 1; i >= 0; i -= 1) { out[i] = v % 256; v = Math.floor(v / 256); }
  out[0] |= 0x80 >> (width - 1);
  return out;
}

export async function fixWebmDuration(blob, ms) {
  try {
    const head = new Uint8Array(await blob.slice(0, 1 << 16).arrayBuffer());
    const info = find(head, [0x15, 0x49, 0xA9, 0x66]);
    if (info < 0) return blob;
    const size = readVint(head, info + 4);
    const dataStart = info + 4 + size.width;
    const dataEnd = dataStart + size.value;
    if (dataEnd > head.length) return blob;
    if (find(head, [0x44, 0x89], dataStart, dataEnd) >= 0) return blob; // 已經有長度
    const newSize = size.value + 11;
    if (newSize >= 2 ** (7 * size.width) - 1) return blob;
    const dur = new Uint8Array(11);
    dur[0] = 0x44; dur[1] = 0x89; dur[2] = 0x88;
    new DataView(dur.buffer).setFloat64(3, ms);
    return new Blob([head.slice(0, info + 4), writeVint(newSize, size.width), head.slice(dataStart, dataEnd), dur, blob.slice(dataEnd)], { type: blob.type });
  } catch (e) {
    return blob;
  }
}

/**
 * 匯出整個時間軸。
 * opts: { audioOnly, onProgress(0~1), signal: AbortSignal }
 */
export async function exportProject(engine, { audioOnly = false, onProgress, signal } = {}) {
  const P = engine.project;
  const T = engine.total;
  if (!T) throw new Error('時間軸是空的');
  const mime = pickMime(audioOnly);
  if (mime === null) throw new Error('這個瀏覽器不能匯出影片，請用 Chrome、Edge 或 Safari');
  engine.ensureAudio();
  if (engine.ac.state === 'suspended') await engine.ac.resume().catch(() => {});
  engine.pause();
  const { w, h } = engine.outputSize();
  engine.resize(P.out.height);
  await engine.seek(0);
  engine.draw();

  const tracks = [];
  let canvasStream = null;
  if (!audioOnly) {
    canvasStream = engine.canvas.captureStream(P.out.fps);
    tracks.push(...canvasStream.getVideoTracks());
  }
  const audio = engine.recDest.stream.getAudioTracks()[0];
  if (audio) tracks.push(audio);
  const stream = new MediaStream(tracks);
  const bits = Math.min(40e6, Math.round(w * h * P.out.fps * 0.13));
  const rec = new MediaRecorder(stream, {
    mimeType: mime || undefined, videoBitsPerSecond: audioOnly ? undefined : bits, audioBitsPerSecond: 192000,
  });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((resolve) => { rec.onstop = resolve; });
  engine.recordHooks = {
    pause: () => { if (rec.state === 'recording') rec.pause(); },
    resume: () => { if (rec.state === 'paused') rec.resume(); },
  };
  engine.setMonitor(0); // 匯出時不放出聲音，免得被麥克風當成指令
  let aborted = false;
  const onAbort = () => { aborted = true; engine.finish(); };
  if (signal) signal.addEventListener('abort', onAbort);
  const timer = setInterval(() => { if (onProgress) onProgress(Math.min(1, engine.t / T)); }, 200);
  const ended = engine.whenEnded();
  try {
    rec.start(1000);
    await engine.play();
    await ended;
    await new Promise((r) => { setTimeout(r, 90); });
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
  } finally {
    clearInterval(timer);
    engine.recordHooks = null;
    engine.setMonitor(1);
    if (signal) signal.removeEventListener('abort', onAbort);
    if (canvasStream) canvasStream.getTracks().forEach((t) => t.stop());
    engine.resize();
    engine.dirty = true;
  }
  if (aborted) throw Object.assign(new Error('已取消匯出'), { code: 'aborted' });
  const type = (mime || rec.mimeType || (audioOnly ? 'audio/webm' : 'video/webm')).split(';')[0];
  let blob = new Blob(chunks, { type });
  if (/webm/.test(type)) blob = await fixWebmDuration(blob, T * 1000);
  if (onProgress) onProgress(1);
  return {
    blob, ext: extFor(type, audioOnly), width: audioOnly ? 0 : w, height: audioOnly ? 0 : h, duration: T,
  };
}
