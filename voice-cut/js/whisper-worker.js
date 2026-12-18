/* 語音剪輯：在瀏覽器裡辨識字幕的背景執行緒（Web Worker）。
 * 用 Transformers.js 跑 OpenAI 開源的 Whisper 模型，免費、不用帳號，聲音也不會離開這台電腦。
 * 模型第一次從 Hugging Face 下載，之後存在瀏覽器快取裡。有 WebGPU 用顯示卡，沒有就用 CPU（WASM）。
 *
 * 收到：{ type: 'load', device? }、{ type: 'run', id, audio: Float32Array（16kHz 單聲道） }
 * 送出：{ type: 'progress', loaded, total }、{ type: 'ready', device, model }、
 *       { type: 'result', id, text }、{ type: 'error', id, message }
 */
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const OPENCC = 'https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/esm/cn2t.js';

const MODELS = {
  webgpu: { model: 'onnx-community/whisper-small', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } },
  wasm: { model: 'onnx-community/whisper-base', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } },
};

let asr = null;
let toTW = (s) => s;
let loading = null;

async function hasWebGPU() {
  try {
    return !!(self.navigator.gpu && await self.navigator.gpu.requestAdapter());
  } catch (e) {
    return false;
  }
}

async function load(want) {
  const { pipeline, env } = await import(TRANSFORMERS);
  env.allowLocalModels = false;
  const device = want !== 'wasm' && await hasWebGPU() ? 'webgpu' : 'wasm';
  const plan = MODELS[device];
  const files = new Map();
  let last = 0;
  const progress = (p) => {
    if (!p || !p.file || !(p.total > 0)) return;
    files.set(p.file, [p.loaded || 0, p.total]);
    const now = Date.now();
    if (now - last < 150 && p.status !== 'done') return;
    last = now;
    let loaded = 0;
    let total = 0;
    files.forEach(([l, t]) => { loaded += l; total += t; });
    self.postMessage({ type: 'progress', loaded, total });
  };
  asr = await pipeline('automatic-speech-recognition', plan.model, { device, dtype: plan.dtype, progress_callback: progress });
  try {
    const OpenCC = await import(OPENCC);
    toTW = OpenCC.Converter({ from: 'cn', to: 'tw' });
  } catch (e) { /* 轉繁體的字典載不到時，至少還有字幕 */ }
  return { device, model: plan.model };
}

async function run(audio) {
  const out = await asr(audio, {
    language: 'chinese', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5,
  });
  return toTW(String((out && out.text) || '').trim());
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      if (!loading) loading = load(data.device);
      const info = await loading;
      self.postMessage({ type: 'ready', ...info });
    } catch (err) {
      loading = null;
      self.postMessage({ type: 'error', id: 'load', message: (err && err.message) || String(err) });
    }
    return;
  }
  if (data.type === 'run') {
    try {
      if (!loading) throw new Error('模型還沒載入');
      await loading;
      self.postMessage({ type: 'result', id: data.id, text: await run(data.audio) });
    } catch (err) {
      self.postMessage({ type: 'error', id: data.id, message: (err && err.message) || String(err) });
    }
  }
};
