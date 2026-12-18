/* 上線用：只把「網頁 App 本身」放進 Vercel 的公開檔案（out-static/）。
 *
 * 為什麼：Vercel 沒有指定公開資料夾時，會把整個專案（伺服器程式、設定、內部文件、客服知識庫）
 * 都當成公開檔案，知道網址就能下載。改成只公開下面幾個 App 的資料夾，其餘一律不公開；
 * 不在這裡的網址會交給伺服器（api/index.js），伺服器只回應它認得的路徑。
 *
 * 規則和 api/index.js 的 express.static 一樣：測試（tests/）、文件（docs/）、
 * .md / .cjs / .mjs、點開頭的檔案都不放。活動系統的營運總彙整網頁（event-os/guide/*.html）
 * 也不放：要登入才看得到，由伺服器確認後才給（event-api 的 router.guide）。
 * 本機要看結果：node scripts/vercel-static.js，再看 out-static/。
 */
import fs from 'fs';
import path from 'path';

export const APPS = ['event-os', 'mom-app', 'restaurant-os', 'voice-cut'];
export const OUT = 'out-static';
// 和 api/index.js 擋掉的一樣；anim 是在自己電腦產生影片的工具
const PRIVATE = /^(tests|docs|anim)(\/|$)|\.(md|cjs|mjs)$|(^|\/)\./i;

// 只在某個 App 不公開的：活動系統的營運總彙整網頁（有成本和價格，伺服器確認登入後才給）
const APP_PRIVATE = { 'event-os': /^guide\/[^/]+\.html$/i };

export const isPublic = (rel, app = '') => {
  const p = rel.split(path.sep).join('/');
  return !PRIVATE.test(p) && !(APP_PRIVATE[app] && APP_PRIVATE[app].test(p));
};

function copyApp(root, app, out) {
  const from = path.join(root, app);
  let n = 0;
  const walk = (dir) => {
    fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
      const abs = path.join(dir, d.name);
      const rel = path.relative(from, abs);
      if (!isPublic(rel, app)) return;
      if (d.isDirectory()) { walk(abs); return; }
      if (!d.isFile()) return; // 不跟著捷徑（symlink）走出資料夾
      const to = path.join(out, app, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(abs, to);
      n += 1;
    });
  };
  walk(from);
  return n;
}

export function build(root = process.cwd()) {
  const out = path.join(root, OUT);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  return Object.fromEntries(APPS.map((app) => [app, copyApp(root, app, out)]));
}

if (/vercel-static\.js$/.test(process.argv[1] || '')) {
  const counts = build();
  console.log(`[vercel-static] 公開檔案：${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join('、')}`);
}
