import 'server-only';
import type { Db } from './db';
import type { SessionUser } from './auth';

export interface AuditEntry {
  action: string;
  entity: string;
  id?: string | null;
  summary?: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

/** 寫入操作紀錄（資料表設定為只能新增、不能修改或刪除）。 */
export async function audit(t: Db, user: Pick<SessionUser, 'id' | 'display_name'> | null, e: AuditEntry) {
  await t.q(
    `insert into audit_logs (user_id, user_name, action, entity_type, entity_id, summary, before, after, ip)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [user?.id ?? null, user?.display_name ?? null, e.action, e.entity, e.id ?? null, e.summary ?? null,
      e.before === undefined ? null : JSON.stringify(e.before), e.after === undefined ? null : JSON.stringify(e.after), e.ip ?? null],
  );
}
