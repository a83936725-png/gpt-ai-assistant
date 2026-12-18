/* 語音剪輯：在瀏覽器裡辨識字幕的背景執行緒（Web Worker）。
 * 用 Transformers.js 跑 OpenAI 開源的 Whisper 模型，免費、不用帳號，聲音也不會離開這台電腦。
 * 模型第一次從 Hugging Face 下載，之後存在瀏覽器快取裡。有 WebGPU 用顯示卡，沒有或出錯就用 CPU（WASM）。
 *
 * 收到：{ type: 'load', device? }、{ type: 'run', id, audio: Float32Array（16kHz 單聲道） }
 * 送出：{ type: 'progress', loaded, total }、{ type: 'ready', device, model }、
 *       { type: 'result', id, text }、{ type: 'error', id, message }
 */
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
const OPENCC = 'https://cdn.jsdelivr.net/npm/opencc-js@1.4.2/dist/esm/cn2t.js';

// 兩種都是 whisper-base（中文實測：一般講話大多辨識得出來）。顯示卡版約 200 MB、快很多；CPU 版約 75 MB
const MODELS = {
  webgpu: { model: 'onnx-community/whisper-base', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' } },
  wasm: { model: 'onnx-community/whisper-base', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } },
};

let asr = null;
let device = null;
let toTW = (s) => s;
let loading = null;

async function hasWebGPU() {
  try {
    return !!(self.navigator.gpu && await self.navigator.gpu.requestAdapter());
  } catch (e) {
    return false;
  }
}

async function loadOn(pipeline, dev) {
  const plan = MODELS[dev];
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
  asr = await pipeline('automatic-speech-recognition', plan.model, { device: dev, dtype: plan.dtype, progress_callback: progress });
  device = dev;
  return { device: dev, model: plan.model };
}

/** 有顯示卡先試顯示卡，不行就改用 CPU */
async function load(want) {
  const { pipeline, env } = await import(TRANSFORMERS);
  env.allowLocalModels = false;
  const order = want !== 'wasm' && await hasWebGPU() ? ['webgpu', 'wasm'] : ['wasm'];
  let info = null;
  let lastErr = null;
  for (const dev of order) {
    try {
      info = await loadOn(pipeline, dev);
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (!info) throw lastErr;
  try {
    const OpenCC = await import(OPENCC);
    toTW = OpenCC.Converter({ from: 'cn', to: 'tw' });
  } catch (e) { /* 轉繁體的字典載不到時，至少還有字幕 */ }
  return info;
}

async function recognize(audio) {
  // 一秒最多講七八個字；限制長度、不准一直重複，免得模型卡在同一句一直「聽到」
  const seconds = audio.length / 16000;
  const out = await asr(audio, {
    language: 'chinese',
    task: 'transcribe',
    chunk_length_s: 30,
    stride_length_s: 5,
    max_new_tokens: Math.min(440, Math.max(24, Math.round(Math.min(seconds, 30) * 16))),
    no_repeat_ngram_size: 6,
  });
  return toTW(String((out && out.text) || '').trim());
}

async function run(audio) {
  try {
    return await recognize(audio);
  } catch (err) {
    if (device !== 'webgpu') throw err;
    // 顯示卡辨識到一半出錯（驅動程式不合等），改用 CPU 再試一次
    loading = load('wasm');
    await loading;
    return recognize(audio);
  }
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
