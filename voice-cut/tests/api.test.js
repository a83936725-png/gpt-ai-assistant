import express from 'express';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import { createVoiceRouter } from '../../voice-api/index.js';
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

  test('預設關閉：不會花 OpenAI 的錢', async () => {
    const base = await start({ env: {}, hasKey: () => true, transcribe: async () => 'x' });
    expect(await (await fetch(`${base}/status`)).json()).toEqual({ transcribe: false, passcode: false });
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

  test('沒有 OpenAI 金鑰時不開', async () => {
    const base = await start({ env: { VOICE_CUT_TRANSCRIBE: 'true' }, hasKey: () => false });
    expect((await (await fetch(`${base}/status`)).json()).transcribe).toBe(false);
    expect(wav.length).toBeGreaterThan(0);
  });
});
