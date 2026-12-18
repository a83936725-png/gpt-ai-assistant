/* 語音剪輯：在瀏覽器裡辨識字幕（免費、不用帳號）。真正的工作在 whisper-worker.js 裡做，畫面不會卡住。
 * 第一次要下載辨識模型（有 WebGPU 的電腦約 MODEL_MB.webgpu MB，其他約 MODEL_MB.wasm MB），之後存在瀏覽器裡。
 */
export const MODEL_MB = { webgpu: 330, wasm: 80 };
const READY_KEY = 'voiceCutWhisper';

let worker = null;
let loading = null;
let seq = 0;
const waits = new Map();
let onProgress = null;

export function browserWhisperSupported() {
  return typeof Worker === 'function' && typeof WebAssembly === 'object';
}

/** 這個瀏覽器大概會用哪一種（給下載前的提醒用；真正用哪種由 worker 決定） */
export const likelyDevice = () => (typeof navigator !== 'undefined' && navigator.gpu ? 'webgpu' : 'wasm');

/** 之前下載過模型（存在瀏覽器裡），這次不用再下載 */
export function whisperDownloaded() {
  try { return !!localStorage.getItem(READY_KEY); } catch (e) { return false; }
}

function failAll(err) {
  waits.forEach(({ reject }) => reject(err));
  waits.clear();
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') { if (onProgress) onProgress(data.loaded, data.total); return; }
    const w = waits.get(data.id || (data.type === 'ready' ? 'load' : ''));
    if (!w) return;
    waits.delete(data.id || 'load');
    if (data.type === 'error') w.reject(new Error(data.message));
    else w.resolve(data);
  };
  worker.onerror = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    failAll(new Error('瀏覽器辨識沒辦法啟動（可能是網路擋住了模型下載）'));
    worker.terminate();
    worker = null;
    loading = null;
  };
  return worker;
}

const ask = (id, msg, transfer) => new Promise((resolve, reject) => {
  waits.set(id, { resolve, reject });
  getWorker().postMessage(msg, transfer || []);
});

/** 載入模型；progress(loaded, total) 回報下載的位元組 */
export function loadWhisper(progress) {
  onProgress = progress || null;
  if (!loading) {
    loading = ask('load', { type: 'load' }).then((info) => {
      try { localStorage.setItem(READY_KEY, info.model); } catch (e) { /* */ }
      return info;
    }).catch((err) => { loading = null; throw err; });
  }
  return loading;
}

/** 辨識一句（16kHz 單聲道 Float32Array），回傳繁體字 */
export async function whisperTranscribe(audio) {
  await loadWhisper(onProgress);
  seq += 1;
  const id = `r${seq}`;
  const copy = new Float32Array(audio);
  const { text } = await ask(id, { type: 'run', id, audio: copy }, [copy.buffer]);
  return String(text || '');
}
