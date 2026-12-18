/* 語音剪輯的伺服器端：只有「自動字幕」需要。
 *
 * 影片本身一律在使用者的瀏覽器裡剪，不上傳。自動字幕時，瀏覽器把一句一句的講話（16kHz WAV，每句幾十 KB）
 * 送到這裡，用 OpenAI 的語音轉文字辨識，回傳繁體中文。
 *
 * 會花 OpenAI 的錢，所以預設關閉：
 *   VOICE_CUT_TRANSCRIBE=true   開啟（還要有 OPENAI_API_KEY）
 *   VOICE_CUT_PASSCODE=xxxx     選填，設了就要輸入通行碼才能用
 *   VOICE_CUT_RATE_LIMIT=600    每個 IP 每小時最多幾句（預設 600）
 */
import express from 'express';
import * as OpenCC from 'opencc-js';
import config from '../config/index.js';
import { createAudioTranscriptions } from '../services/openai.js';

const WINDOW_MS = 60 * 60 * 1000;
const toTW = OpenCC.Converter({ from: 'cn', to: 'tw' });

const defaultTranscribe = async (buffer) => {
  const { data } = await createAudioTranscriptions({ buffer, file: 'clip.wav' });
  return data && data.text ? data.text : '';
};

export function createVoiceRouter({ env = process.env, transcribe = defaultTranscribe, hasKey = () => !!config.OPENAI_API_KEY } = {}) {
  const router = express.Router();
  const hits = new Map();
  const enabled = () => env.VOICE_CUT_TRANSCRIBE === 'true' && hasKey();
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
    res.json({ transcribe: enabled(), passcode: !!env.VOICE_CUT_PASSCODE });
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
    try {
      const text = await transcribe(body);
      res.json({ ok: true, text: toTW(String(text || '').trim()) });
    } catch (err) {
      console.error('[voice-api] transcribe failed:', err && err.message);
      res.status(502).json({ ok: false, message: '辨識服務暫時沒有回應' });
    }
  });

  return router;
}

export default createVoiceRouter;
