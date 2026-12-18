/**
 * 備份與還原（JSON）。
 * - 依外鍵順序列出資料表；不含登入 session 與登入嘗試紀錄。
 * - 照片檔：存在資料庫（file_blobs）的可選擇一起備份；存在 Vercel Blob／Supabase Storage 的檔案由該服務保存，備份只含檔案資訊。
 * - 還原會「整個取代」目前資料（在同一個交易內完成，失敗就全部不變）。
 */
import 'server-only';
import { tx, db } from './db';
import { UserError } from './errors';

export const BACKUP_FORMAT = 'mini-trade-os-backup';
export const BACKUP_VERSION = 1;

export const BACKUP_TABLES = [
  'users', 'system_settings', 'doc_counters', 'customers', 'suppliers', 'charge_rules', 'inquiries', 'cargo_items', 'supplier_quotes',
  'quotations', 'quotation_versions', 'quotation_version_styles', 'quote_presets', 'orders', 'shipments', 'shipment_items', 'receivables', 'payables', 'settlements', 'settlement_items',
  'settlement_adjustments', 'payments', 'cargo_attachments', 'file_blobs', 'calendar_events', 'reminder_rules', 'notifications', 'audit_logs',
] as const;

const ORDER_BY: Record<string, string> = {
  doc_counters: 'prefix, period', system_settings: 'key', quotation_version_styles: 'version_id', reminder_rules: 'rule_type, lead_days', file_blobs: 'attachment_id', audit_logs: 'id', supplier_quotes: 'created_at, revision',
};

export async function exportBackup(includeFiles: boolean) {
  const migrations = await db.q<any>('select version from schema_migrations order by version').catch(() => []);
  const tables: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) {
    if (t === 'file_blobs') {
      tables[t] = includeFiles ? await db.q(`select attachment_id, encode(data, 'base64') as data_b64, encode(thumb, 'base64') as thumb_b64 from file_blobs order by attachment_id`) : [];
      continue;
    }
    tables[t] = await db.q(`select * from ${t} order by ${ORDER_BY[t] ?? 'created_at nulls first'}`);
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    created_at: new Date().toISOString(),
    migrations: migrations.map((m) => m.version),
    include_files: includeFiles,
    tables,
  };
}

export async function restoreBackup(data: any) {
  if (!data || data.format !== BACKUP_FORMAT || data.version !== BACKUP_VERSION || typeof data.tables !== 'object') {
    throw new UserError('這不是本系統的備份檔，或版本不相容');
  }
  const users = data.tables.users;
  if (!Array.isArray(users) || !users.some((u: any) => u.role === 'admin' && u.is_active)) throw new UserError('備份檔裡沒有可用的管理者帳號，無法還原');
  const counts: Record<string, number> = {};
  await tx(async (t) => {
    await t.q(`truncate ${BACKUP_TABLES.join(', ')}, sessions, login_attempts restart identity cascade`);
    for (const table of BACKUP_TABLES) {
      const rows = data.tables[table];
      if (!Array.isArray(rows) || !rows.length) { counts[table] = 0; continue; }
      if (table === 'file_blobs') {
        await t.q(
          `insert into file_blobs (attachment_id, data, thumb)
           select (r->>'attachment_id')::uuid, decode(r->>'data_b64', 'base64'), decode(r->>'thumb_b64', 'base64') from json_array_elements($1::json) r`,
          [JSON.stringify(rows)],
        );
        counts[table] = rows.length;
        continue;
      }
      const cols = await t.q<{ column_name: string }>(
        `select column_name from information_schema.columns where table_schema = current_schema() and table_name = $1 order by ordinal_position`, [table],
      );
      const keys = new Set(rows.flatMap((r: object) => Object.keys(r)));
      const use = cols.map((c) => c.column_name).filter((c) => keys.has(c));
      const list = use.map((c) => `"${c}"`).join(', ');
      // 分批寫入，避免單一參數太大
      for (let i = 0; i < rows.length; i += 500) {
        await t.q(`insert into ${table} (${list}) select ${list} from json_populate_recordset(null::${table}, $1::json)`, [JSON.stringify(rows.slice(i, i + 500))]);
      }
      counts[table] = rows.length;
    }
    await t.q("select setval(pg_get_serial_sequence('audit_logs', 'id'), greatest((select max(id) from audit_logs), 1))");
  });
  return counts;
}
