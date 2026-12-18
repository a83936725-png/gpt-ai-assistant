import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  afterAll, beforeAll, describe, expect, test,
} from '@jest/globals';
import app from '../api/index.js';
import {
  APPS, OUT, build, isPublic,
} from '../scripts/vercel-static.js';

const vercel = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8'));

describe('只公開網頁 App 本身（scripts/vercel-static.js）', () => {
  test('Vercel 只發佈 out-static，裡面只有三個 App', () => {
    expect(vercel.buildCommand).toBe('node scripts/vercel-static.js');
    expect(vercel.outputDirectory).toBe(OUT);
    expect(APPS).toEqual(['event-os', 'mom-app', 'restaurant-os']);
    // 其他網址還是交給伺服器
    expect(vercel.rewrites).toEqual([{ source: '/(.*)', destination: '/api' }]);
  });

  test('測試、文件、說明檔、設定檔、點開頭的檔案不公開', () => {
    ['tests/api.test.js', 'docs/FLOW.md', 'README.md', '.eslintrc.cjs', 'tools/screens.cjs', 'anim/scene.py', 'js/.secret', 'a/b/notes.mjs'].forEach((f) => {
      expect(isPublic(f)).toBe(false);
    });
    ['index.html', 'js/core.js', 'css/app.css', 'guide/index.html', 'plan/index.html', 'vendor/pdfjs/pdf.min.js', 'vendor/pdfjs/cmaps/UniCNS-UTF16-H.bcmap', 'manifest.webmanifest', 'sw.js'].forEach((f) => {
      expect(isPublic(f)).toBe(true);
    });
  });

  describe('複製結果', () => {
    let root;
    const put = (f, text = 'x') => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
    const list = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();

    beforeAll(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'vstatic-'));
      ['event-os/index.html', 'event-os/js/core.js', 'event-os/README.md', 'event-os/tests/api.test.js', 'event-os/.eslintrc.cjs', 'event-os/tools/screens.cjs',
        'mom-app/index.html', 'mom-app/docs/FLOW.md', 'restaurant-os/js/app.1a2b.js', 'restaurant-os/anim/scene.py',
        'event-api/index.js', 'config/index.js', 'docs/x.md', 'knowledge/運送.md', 'package.json'].forEach((f) => put(f));
      put(`${OUT}/old-leftover.txt`);
    });
    afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

    test('只留下 App 的網頁檔，伺服器程式和文件都不會出現', () => {
      expect(build(root)).toEqual({ 'event-os': 2, 'mom-app': 1, 'restaurant-os': 1 });
      expect(list(path.join(root, OUT))).toEqual(['event-os/index.html', 'event-os/js/core.js', 'mom-app/index.html', 'restaurant-os/js/app.1a2b.js']);
    });
  });
});

describe('活動系統的防護標頭', () => {
  const want = {
    'x-frame-options': 'SAMEORIGIN',
    'content-security-policy': "frame-ancestors 'self'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
  };

  test('vercel.json：/event-os 底下每個網址（含 /event-os/ 本身）都加上', () => {
    const rule = vercel.headers.find((h) => h.source === '/event-os(.*)');
    expect(Object.fromEntries(rule.headers.map((h) => [h.key.toLowerCase(), h.value]))).toEqual(want);
  });

  describe('伺服器（沒有 Vercel 的時候）', () => {
    let server;
    let origin;
    beforeAll(async () => {
      server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
      origin = `http://127.0.0.1:${server.address().port}`;
    });
    afterAll(() => new Promise((resolve) => { server.close(resolve); }));

    test.each(['/event-os/', '/event-os/js/core.js', '/event-os/api/config'])('%s 有防護標頭', async (url) => {
      const res = await fetch(origin + url);
      Object.entries(want).forEach(([k, v]) => expect(res.headers.get(k)).toBe(v));
    });

    test.each(['/event-os/README.md', '/event-os/tests/api.test.js', '/event-api/index.js', '/config/index.js', '/docs/UPGRADE-2026.zh-TW.md', '/package.json'])('%s 不公開', async (url) => {
      expect((await fetch(origin + url)).status).toBe(404);
    });
  });
});
