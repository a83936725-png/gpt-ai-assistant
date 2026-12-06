import {
  afterAll, beforeAll, describe, expect, jest, test,
} from '@jest/globals';

// 一個產品的 API 載入失敗時，只有它自己停用：LINE bot、知識庫和其他頁面照常
jest.mock('../mom-api/index.js', () => ({
  createMomRouter: () => { throw new Error('boom'); },
}));
// GitHub 連不上
jest.mock('../utils/fetch-version.js', () => ({
  __esModule: true,
  default: () => Promise.reject(new Error('network down')),
}));

// eslint-disable-next-line import/first
import app from '../api/index.js';

describe('server resilience', () => {
  let server;
  let origin;

  beforeAll(async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  // fetch 會留著 keep-alive 連線，直接 close 要等連線逾時（負載高時超過 5 秒）：先把連線關掉
  afterAll(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  }));

  test('a mom-api that fails to load answers 503 and leaves the rest of the site up', async () => {
    const mom = await fetch(`${origin}/mom-app/api/config`);
    expect(mom.status).toBe(503);
    expect(await mom.json()).toEqual({ error: 'unavailable' });
    const knowledge = await fetch(`${origin}/knowledge.json`);
    expect(knowledge.status).toBe(200);
  });

  test('the JSON status page still answers when GitHub cannot be reached', async () => {
    const res = await fetch(`${origin}/`, { headers: { Accept: 'application/json' } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('OK');
    expect(body.latestVersion).toBeNull();
  });

  test('a malformed JSON body gets a short 400 without error details', async () => {
    const res = await fetch(`${origin}/ikigai/anything`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken": ',
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'bad_request' });
    expect(text).not.toMatch(/SyntaxError|at /);
  });
});

describe('private files next to the web apps', () => {
  let server;
  let origin;

  beforeAll(async () => {
    server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  // fetch 會留著 keep-alive 連線，直接 close 要等連線逾時（負載高時超過 5 秒）：先把連線關掉
  afterAll(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  }));

  test.each([
    '/mom-app/README.md', '/mom-app/README%2Emd', '/mom-app/%64ocs/GROWTH.md', '/mom-app/%74ests/', '/mom-app/%E0%A4%A',
    '/restaurant-os/README%2emd', '/restaurant-os/%64ocs/LIVE.md',
  ])('%s is not served', async (p) => {
    expect((await fetch(`${origin}${p}`)).status).toBe(404);
  });

  test('the apps themselves are still served', async () => {
    expect((await fetch(`${origin}/mom-app/manifest.webmanifest`)).status).toBe(200);
    expect((await fetch(`${origin}/restaurant-os/js/live.js`)).status).toBe(200);
  });
});
