import 'server-only';
import type { Db } from '../db';
import type { SessionUser } from '../auth';
import { audit } from '../audit';
import { UserError } from '../errors';

/** 選既有客戶（id）或輸入名稱：名稱已存在就沿用，否則新建一位客戶。 */
export async function resolveCustomer(t: Db, user: SessionUser, id: string | null, name: string | null, contact: string | null, via = '建立詢價時') {
  if (id) {
    const c = await t.one<{ id: string }>('select id from customers where id = $1 and deleted_at is null', [id]);
    if (!c) throw new UserError('找不到這位客戶');
    return id;
  }
  if (!name) throw new UserError('請選擇或輸入客戶名稱');
  const existing = await t.one<{ id: string }>('select id from customers where lower(name) = lower($1) and deleted_at is null', [name]);
  if (existing) return existing.id;
  const c = await t.one<any>(
    'insert into customers (name, contact_name, created_by, updated_by) values ($1, $2, $3, $3) returning *',
    [name, contact, user.id],
  );
  await audit(t, user, { action: 'create', entity: 'customer', id: c.id, summary: `${via}新增客戶 ${name}`, after: c });
  return c.id as string;
}
