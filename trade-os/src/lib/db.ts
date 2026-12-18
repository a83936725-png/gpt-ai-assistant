/** PostgreSQL 連線（Supabase 或任何 Postgres）。只在伺服器端使用，連線字串不會送到瀏覽器。 */
import 'server-only';
import pg from 'pg';
import { UserError } from './errors';

type Params = unknown[];

export interface Db {
  q<T = Record<string, any>>(text: string, params?: Params): Promise<T[]>;
  one<T = Record<string, any>>(text: string, params?: Params): Promise<T | null>;
}

// numeric / bigint / date 一律保留原始字串，避免浮點誤差與時區位移
const RAW = new Set([1700, 20, 1082]);
const types = {
  getTypeParser(oid: number, format?: any) {
    if (RAW.has(oid)) return (v: string) => v;
    return (pg.types.getTypeParser as any)(oid, format);
  },
};

export function connectionConfig(env: NodeJS.ProcessEnv = process.env): pg.PoolConfig | null {
  const raw = env.DATABASE_URL || env.POSTGRES_URL;
  if (!raw) return null;
  const url = new URL(raw);
  ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat'].forEach((k) => url.searchParams.delete(k));
  const local = ['localhost', '127.0.0.1', '::1', ''].includes(url.hostname);
  const mode = (env.DATABASE_SSL || '').toLowerCase();
  let ssl: pg.PoolConfig['ssl'] = false;
  if (mode === 'verify') ssl = { rejectUnauthorized: true };
  else if (mode !== 'disable' && !local) ssl = { rejectUnauthorized: false };
  return { connectionString: url.toString(), ssl };
}

const g = globalThis as unknown as { __tosPool?: pg.Pool };

export function pool(): pg.Pool {
  if (!g.__tosPool) {
    const cfg = connectionConfig();
    if (!cfg) throw new UserError('系統尚未設定資料庫（缺少 DATABASE_URL 環境變數）');
    g.__tosPool = new pg.Pool({
      ...cfg,
      types: types as any,
      max: Number(process.env.DATABASE_POOL_MAX || 5),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
    g.__tosPool.on('error', (err) => console.error('[db] idle client error', err.message));
  }
  return g.__tosPool;
}

function wrap(runner: { query: (text: string, params?: Params) => Promise<pg.QueryResult> }): Db {
  return {
    async q(text, params) {
      const r = await runner.query(text, params as any[]);
      return r.rows as any[];
    },
    async one(text, params) {
      const r = await runner.query(text, params as any[]);
      return (r.rows[0] as any) ?? null;
    },
  };
}

export const db: Db = {
  q: (text, params) => wrap(pool()).q(text, params),
  one: (text, params) => wrap(pool()).one(text, params),
};

/** 交易：全部成功才寫入，任何一步失敗全部取消。 */
export async function tx<T>(fn: (t: Db) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query('begin');
    const result = await fn(wrap(client));
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint?: string };
  return e?.code === '23505' && (!constraint || e.constraint === constraint);
}
