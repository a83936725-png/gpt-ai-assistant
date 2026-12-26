import express from 'express';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import axios from 'axios';
import { createVoiceRouter, groqTranscribe, pickProvider } from '../../voice-api/index.js';
import { FEATURES } from '../js/features.js';
import { parse } from '../js/parse.js';
import { encodeWav } from '../js/captions.js';

describe('功能表上每一句範例都聽得懂', () => {
  const says = FEATURES.flatMap((c) => c.items.flatMap((f) => (f.say || []).map((s) => [f.name, s])));
  test.each(says)('%s：「%s」', (name, s) => {
    const { commands, unknown } = parse(s);
    expect(unknown).toEqual([]);
    expect(commands.length).toBeGreaterThan(0);
  });
});

describe('自動字幕 API（voice-api）', () => {
  const wav = Buffer.from(new Uint8Array(encodeWav(new Float32Array(1600), 16000).size));
  let servers = [];
  const start = async (opts) => {
    const app = express();
    app.use('/voice-cut/api', createVoiceRouter(opts));
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    servers.push(server);
    return `http://127.0.0.1:${server.address().port}/voice-cut/api`;
  };
  let realWav;
  beforeAll(async () => {
    realWav = Buffer.from(await encodeWav(new Float32Array(1600), 16000).arrayBuffer());
  });
  afterAll(async () => {
    await Promise.all(servers.map((s) => new Promise((r) => { s.close(r); })));
    servers = [];
  });

  test('預設關閉：不會花 OpenAI 的錢，字幕在瀏覽器裡辨識', async () => {
    const base = await start({ env: {}, hasKey: () => true, transcribe: async () => 'x' });
    expect(await (await fetch(`${base}/status`)).json()).toEqual({ transcribe: false, passcode: false, provider: null });
    expect((await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: realWav })).status).toBe(503);
  });

  test('開啟後回傳繁體字', async () => {
    const base = await start({ env: { VOICE_CUT_TRANSCRIBE: 'true' }, hasKey: () => true, transcribe: async () => '今天我们去海边' });
    const res = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: realWav });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, text: '今天我們去海邊' });
  });

  test('有通行碼時要帶對；不是 WAV 不收；超過次數擋下', async () => {
    const base = await start({
      env: { VOICE_CUT_TRANSCRIBE: 'true', VOICE_CUT_PASSCODE: 'abc', VOICE_CUT_RATE_LIMIT: '2' }, hasKey: () => true, transcribe: async () => 'ok',
    });
    const post = (body, pass) => fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav', ...(pass ? { 'X-Voice-Cut-Pass': pass } : {}) }, body });
    expect((await post(realWav)).status).toBe(401);
    expect((await post(realWav, 'nope')).status).toBe(401);
    expect((await post(Buffer.from('hello world, this is not a wav file at all, definitely not.....'), 'abc')).status).toBe(400);
    expect((await post(realWav, 'abc')).status).toBe(200);
    expect((await post(realWav, 'abc')).status).toBe(429);
  });

  test('有 Groq 金鑰就用 Groq（免費），不用另外開；明講 false 就都不用', async () => {
    const seen = [];
    const base = await start({ env: { GROQ_API_KEY: 'gsk_test' }, hasKey: () => true, transcribe: async (b, p) => { seen.push(p); return '字幕测试'; } });
    expect(await (await fetch(`${base}/status`)).json()).toEqual({ transcribe: true, passcode: false, provider: 'groq' });
    const res = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: realWav });
    expect(await res.json()).toEqual({ ok: true, text: '字幕測試' });
    expect(seen).toEqual(['groq']);
    const off = await start({ env: { GROQ_API_KEY: 'gsk_test', VOICE_CUT_TRANSCRIBE: 'false' }, transcribe: async () => 'x' });
    expect((await (await fetch(`${off}/status`)).json()).transcribe).toBe(false);
  });

  test('選辨識服務：Groq 優先，OpenAI 要明講才用', () => {
    expect(pickProvider({}, true)).toBe(null);
    expect(pickProvider({ VOICE_CUT_TRANSCRIBE: 'true' }, true)).toBe('openai');
    expect(pickProvider({ VOICE_CUT_TRANSCRIBE: 'true' }, false)).toBe(null);
    expect(pickProvider({ GROQ_API_KEY: 'k' }, false)).toBe('groq');
    expect(pickProvider({ GROQ_API_KEY: 'k', VOICE_CUT_TRANSCRIBE: 'true' }, true)).toBe('groq');
    expect(pickProvider({ GROQ_API_KEY: 'k', VOICE_CUT_TRANSCRIBE: 'false' }, true)).toBe(null);
  });

  test('送給 Groq 的格式：WAV、指定中文、帶金鑰', async () => {
    const spy = jest.spyOn(axios, 'post').mockResolvedValue({ data: { text: '你好' } });
    try {
      const text = await groqTranscribe(realWav, { GROQ_API_KEY: 'gsk_abc' });
      expect(text).toBe('你好');
      const [url, body, opts] = spy.mock.calls[0];
      expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
      expect(opts.headers.Authorization).toBe('Bearer gsk_abc');
      expect(opts.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
      const raw = body.toString('latin1');
      expect(raw).toContain('whisper-large-v3-turbo');
      expect(raw).toMatch(/name="language"\r\n\r\nzh/);
      expect(raw).toContain('filename="clip.wav"');
    } finally { spy.mockRestore(); }
  });

  test('沒有 OpenAI 金鑰時不開', async () => {
    const base = await start({ env: { VOICE_CUT_TRANSCRIBE: 'true' }, hasKey: () => false });
    expect((await (await fetch(`${base}/status`)).json()).transcribe).toBe(false);
    expect(wav.length).toBeGreaterThan(0);
  });
});
