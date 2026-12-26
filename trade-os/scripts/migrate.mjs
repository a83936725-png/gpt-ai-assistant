/* 資料庫結構更新：依序執行 db/migrations/*.sql（已執行過的會略過）。
 * 用法：DATABASE_URL=postgres://... node scripts/migrate.mjs
 * 部署到 Vercel 時由 vercel-build 自動執行。 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');

export function connectionConfig(env = process.env) {
  const raw = env.DATABASE_URL_UNPOOLED || env.POSTGRES_URL_NON_POOLING || env.DATABASE_URL || env.POSTGRES_URL;
  if (!raw) return null;
  const url = new URL(raw);
  ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'].forEach((k) => url.searchParams.delete(k));
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname) || url.hostname === '';
  const mode = (env.DATABASE_SSL || '').toLowerCase();
  let ssl = false;
  if (mode === 'verify') ssl = { rejectUnauthorized: true };
  else if (mode !== 'disable' && !local) ssl = { rejectUnauthorized: false };
  return { connectionString: url.toString(), ssl };
}

export async function migrate({ env = process.env, log = console.log } = {}) {
  const cfg = connectionConfig(env);
  if (!cfg) {
    if (env.VERCEL) throw new Error('缺少 DATABASE_URL：請在 Vercel 專案的 Environment Variables 設定資料庫連線字串');
    log('[migrate] 沒有 DATABASE_URL，略過');
    return [];
  }
  const client = new pg.Client(cfg);
  // 更新檔用 raise notice 寫的結果（例如改了幾條規則）印在部署紀錄裡，方便核對
  client.on('notice', (n) => log(`[migrate]   ${n.message}`));
  await client.connect();
  const applied = [];
  try {
    await client.query('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
    await client.query('select pg_advisory_lock(727001)');
    const done = new Set((await client.query('select version from schema_migrations')).rows.map((r) => r.version));
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = fs.readFileSync(path.join(dir, f), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations (version) values ($1)', [f]);
        await client.query('commit');
        applied.push(f);
        log(`[migrate] 已套用 ${f}`);
      } catch (err) {
        await client.query('rollback');
        throw new Error(`${f} 執行失敗：${err.message}`);
      }
    }
    if (!applied.length) log('[migrate] 資料庫已是最新版本');
  } finally {
    await client.query('select pg_advisory_unlock(727001)').catch(() => {});
    await client.end();
  }
  return applied;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate().catch((err) => { console.error(`[migrate] ${err.message}`); process.exit(1); });
}
