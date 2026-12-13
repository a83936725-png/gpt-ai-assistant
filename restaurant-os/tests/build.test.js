/* 打包檔（scripts/ros-build.cjs）：網站載入的 js/app.<版本>.js、index.html、sw.js 都要是最新的。
   改了 js/ 或 css/ 沒跑 npm run ros:build，這裡會失敗。 */
import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import ros from '../../scripts/ros-build.cjs';

const { FILES, build, ROOT } = ros;

const b = build();
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

describe('打包檔是最新的（改了 js/ 或 css/ 要跑 npm run ros:build）', () => {
  test('js/app.<版本>.js 和原始檔打包的結果一樣', () => {
    const f = `js/app.${b.js}.js`;
    expect(fs.existsSync(path.join(ROOT, f))).toBe(true);
    expect(read(f) === b.code).toBe(true);
  });

  test('index.html 載入這一版的打包檔和樣式，而且只載入打包檔', () => {
    const html = read('index.html');
    expect(html).toBe(b.html);
    expect(html).toContain(`<script src="js/app.${b.js}.js" defer></script>`);
    expect(html).toContain(`href="css/app.css?v=${b.css}"`);
    expect((html.match(/<script src=/g) || []).length).toBe(1);
  });

  test('sw.js 是這一版產生的，快取清單的檔案都在', () => {
    expect(read('sw.js')).toBe(b.sw);
    const shell = JSON.parse(b.sw.match(/const SHELL = (\[.*\]);/)[1]);
    shell.forEach((f) => expect(fs.existsSync(path.join(ROOT, f.replace(/\?.*$/, '')))).toBe(true));
    expect(b.sw).toContain(`const CACHE = 'ros-${b.js}-${b.css}'`);
    expect(b.sw).toMatch(/includes\('\/api\/'\)\) return/); // 店裡的資料不快取
  });

  test('沒有舊版的打包檔；js/ 每個原始檔都有打包到', () => {
    const js = fs.readdirSync(path.join(ROOT, 'js'));
    expect(js.filter((f) => /^app\.[0-9a-f]+\.js$/.test(f))).toEqual([`app.${b.js}.js`]);
    expect(js.filter((f) => f.endsWith('.js') && !/^app\./.test(f)).sort()).toEqual([...FILES].sort());
  });

  test('打包檔比原始檔小，而且載入順序和原本一樣（後面的檔案用到前面的）', () => {
    const raw = FILES.reduce((n, f) => n + fs.statSync(path.join(ROOT, 'js', f)).size, 0);
    expect(Buffer.byteLength(b.code)).toBeLessThan(raw * 0.85);
    expect(FILES.indexOf('live.js')).toBeLessThan(FILES.indexOf('live-app.js'));
    expect(FILES[FILES.length - 1]).toBe('live-fx.js');
    expect(FILES.slice(0, 3)).toEqual(['data.js', 'features.js', 'engine.js']);
  });

  test('vercel.json：打包檔長期快取，sw.js 每次都檢查', () => {
    const v = JSON.parse(fs.readFileSync(path.join(ROOT, '..', 'vercel.json'), 'utf8'));
    const h = (src) => (v.headers.find((x) => x.source === src) || { headers: [] }).headers.find((x) => x.key === 'Cache-Control');
    expect(h('/restaurant-os/js/app.(.*).js').value).toMatch(/immutable/);
    expect(h('/restaurant-os/sw.js').value).toBe('no-cache');
  });
});
