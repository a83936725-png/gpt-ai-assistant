/* 清空「本機」測試資料庫並重新建立結構（只給開發／自動測試用）。
 * 用法：DATABASE_URL=postgres://postgres@localhost:5433/tradeos node scripts/reset-local-db.mjs --yes
 * 安全措施：只接受 localhost／127.0.0.1 的連線，且必須加上 --yes，避免誤刪正式資料。 */
import pg from 'pg';
import { connectionConfig, migrate } from './migrate.mjs';

const raw = process.env.DATABASE_URL || '';
let host = '';
try { host = new URL(raw).hostname; } catch { /* ignore */ }
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  console.error('拒絕執行：只能重設本機（localhost）資料庫。');
  process.exit(1);
}
if (!process.argv.includes('--yes')) {
  console.error('這會刪除本機資料庫的所有資料。確定要執行請加上 --yes');
  process.exit(1);
}

const client = new pg.Client(connectionConfig());
await client.connect();
try {
  await client.query('drop schema public cascade');
  await client.query('create schema public');
} finally {
  await client.end();
}
await migrate();
console.log('[reset] 本機資料庫已重設');
