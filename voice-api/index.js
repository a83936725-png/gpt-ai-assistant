/* 語音剪輯的伺服器端：只有「自動字幕」需要。
 *
 * 影片本身一律在使用者的瀏覽器裡剪，不上傳。自動字幕預設在使用者的瀏覽器裡辨識（免費，見 voice-cut/js/whisper.js）；
 * 網站有設辨識服務時，瀏覽器改把一句一句的講話（16kHz WAV，每句幾十 KB）送到這裡，辨識後回傳繁體中文。
 *
 *   GROQ_API_KEY=gsk_...        有設就用 Groq 的免費額度（Whisper large-v3 turbo），不用另外開
 *   VOICE_CUT_TRANSCRIBE=true   沒有 Groq 時改用 OpenAI（OPENAI_API_KEY，要付費，所以要明講才開）
 *   VOICE_CUT_TRANSCRIBE=false  兩個都不用，一律在瀏覽器辨識
 *   VOICE_CUT_PASSCODE=xxxx     選填，設了就要輸入通行碼才能用
 *   VOICE_CUT_RATE_LIMIT=600    每個 IP 每小時最多幾句（預設 600）
 *   VOICE_CUT_GROQ_MODEL=...    選填，預設 whisper-large-v3-turbo
 */
import axios from 'axios';
import express from 'express';
import FormData from 'form-data';
import * as OpenCC from 'opencc-js';
import config from '../config/index.js';
import { createAudioTranscriptions } from '../services/openai.js';

const WINDOW_MS = 60 * 60 * 1000;
const toTW = OpenCC.Converter({ from: 'cn', to: 'tw' });

const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

const openaiTranscribe = async (buffer) => {
  const { data } = await createAudioTranscriptions({ buffer, file: 'clip.wav' });
  return data && data.text ? data.text : '';
};

export const groqTranscribe = async (buffer, env) => {
  const form = new FormData();
  form.append('file', buffer, { filename: 'clip.wav', contentType: 'audio/wav' });
  form.append('model', env.VOICE_CUT_GROQ_MODEL || 'whisper-large-v3-turbo');
  form.append('language', 'zh');
  form.append('prompt', '以下是繁體中文的句子。');
  form.append('response_format', 'json');
  const { data } = await axios.post(GROQ_URL, form.getBuffer(), {
    headers: { ...form.getHeaders(), Authorization: `Bearer ${env.GROQ_API_KEY}` },
    timeout: 30000,
  });
  return data && data.text ? data.text : '';
};

const TRANSCRIBERS = { groq: groqTranscribe, openai: openaiTranscribe };

/** 這次要用哪個辨識服務；null 表示伺服器不辨識（瀏覽器自己來） */
export function pickProvider(env, hasOpenAIKey) {
  if (env.VOICE_CUT_TRANSCRIBE === 'false') return null;
  if (env.GROQ_API_KEY) return 'groq';
  if (env.VOICE_CUT_TRANSCRIBE === 'true' && hasOpenAIKey) return 'openai';
  return null;
}

/** transcribe 只給測試用：取代真正的辨識服務 */
export function createVoiceRouter({ env = process.env, transcribe = null, hasKey = () => !!config.OPENAI_API_KEY } = {}) {
  const router = express.Router();
  const hits = new Map();
  const provider = () => pickProvider(env, hasKey());
  const enabled = () => !!provider();
  const limit = () => Number(env.VOICE_CUT_RATE_LIMIT) || 600;

  const limited = (ip, now = Date.now()) => {
    const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= limit()) { hits.set(ip, recent); return true; }
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) hits.clear();
    return false;
  };

  router.get('/status', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ transcribe: enabled(), passcode: !!env.VOICE_CUT_PASSCODE, provider: provider() });
  });

  router.post('/transcribe', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '3mb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!enabled()) { res.status(503).json({ ok: false, message: '網站還沒開通自動字幕' }); return; }
    if (env.VOICE_CUT_PASSCODE && req.get('x-voice-cut-pass') !== env.VOICE_CUT_PASSCODE) {
      res.status(401).json({ ok: false, message: '通行碼不對' });
      return;
    }
    const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
    if (limited(ip)) { res.status(429).json({ ok: false, message: '辨識太多次了，一小時後再試' }); return; }
    const { body } = req;
    if (!Buffer.isBuffer(body) || body.length < 64 || body.toString('ascii', 0, 4) !== 'RIFF') {
      res.status(400).json({ ok: false, message: '要送 WAV 聲音檔' });
      return;
    }
    const p = provider();
    try {
      const text = await (transcribe ? transcribe(body, p) : TRANSCRIBERS[p](body, env));
      res.json({ ok: true, text: toTW(String(text || '').trim()) });
    } catch (err) {
      const detail = err && err.response && err.response.data && err.response.data.error;
      console.error(`[voice-api] ${p} transcribe failed:`, (detail && detail.message) || (err && err.message));
      res.status(502).json({ ok: false, message: '辨識服務暫時沒有回應' });
    }
  });

  return router;
}

export default createVoiceRouter;
