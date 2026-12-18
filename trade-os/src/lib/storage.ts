/**
 * 照片與附件永久保存：
 * - 有設定 SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY → 放在 Supabase Storage 的私有 bucket
 * - 沒有 → 直接存在 PostgreSQL（file_blobs），一樣永久保存
 * 不論哪一種，檔案都只能登入後透過 /api/files/[id] 取得，不會公開。
 */
import 'server-only';
import crypto from 'crypto';
import type { Db } from './db';
import { UserError } from './errors';

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // Vercel 單一請求上限約 4.5MB
export const ALLOWED_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'text/plain', 'text/csv',
];

export const REF_COLUMNS = ['inquiry_id', 'supplier_quote_id', 'order_id', 'shipment_id', 'receivable_id', 'settlement_id'] as const;
export type RefColumn = (typeof REF_COLUMNS)[number];

function supabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key, bucket: process.env.SUPABASE_STORAGE_BUCKET || 'trade-os' };
}

export function storageDriver(): 'supabase' | 'db' {
  return supabaseConfig() ? 'supabase' : 'db';
}

async function supabaseUpload(path: string, data: Buffer, mime: string) {
  const cfg = supabaseConfig()!;
  const put = () => fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key, 'Content-Type': mime, 'x-upsert': 'false' },
    body: new Uint8Array(data),
  });
  let res = await put();
  if (res.status === 404 || res.status === 400) {
    const text = await res.text();
    if (/bucket not found/i.test(text)) {
      await fetch(`${cfg.url}/storage/v1/bucket`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cfg.bucket, name: cfg.bucket, public: false }),
      });
      res = await put();
    } else {
      throw new Error(`Supabase Storage 上傳失敗：${text.slice(0, 200)}`);
    }
  }
  if (!res.ok) throw new Error(`Supabase Storage 上傳失敗：${res.status} ${(await res.text()).slice(0, 200)}`);
}

export interface SaveFileInput {
  data: Buffer;
  fileName: string;
  mime: string;
  category: string;
  refs: Partial<Record<RefColumn, string>>;
  userId: string;
}

export async function saveFile(t: Db, input: SaveFileInput) {
  if (!input.data.length) throw new UserError('檔案是空的');
  if (input.data.length > MAX_FILE_BYTES) throw new UserError('檔案太大（上限 4MB），照片請用系統自動壓縮或先縮小');
  if (!ALLOWED_TYPES.includes(input.mime)) throw new UserError(`不支援的檔案類型：${input.mime || '未知'}`);
  const driver = storageDriver();
  const id = crypto.randomUUID();
  const ext = (input.fileName.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || 'bin').toLowerCase();
  const path = driver === 'supabase' ? `${new Date().toISOString().slice(0, 7)}/${id}.${ext}` : null;
  if (driver === 'supabase') await supabaseUpload(path!, input.data, input.mime);
  const cols = REF_COLUMNS.filter((c) => input.refs[c]);
  const row = await t.one<{ id: string }>(
    `insert into cargo_attachments (id, ${cols.join(', ')}${cols.length ? ',' : ''} category, file_name, mime_type, size_bytes, storage, storage_path, uploaded_by)
     values ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}${cols.length ? ',' : ''} $${cols.length + 2}, $${cols.length + 3}, $${cols.length + 4}, $${cols.length + 5}, $${cols.length + 6}, $${cols.length + 7}, $${cols.length + 8})
     returning id`,
    [id, ...cols.map((c) => input.refs[c]), input.category, input.fileName.slice(0, 200), input.mime, input.data.length, driver, path, input.userId],
  );
  if (driver === 'db') await t.q('insert into file_blobs (attachment_id, data) values ($1, $2)', [id, input.data]);
  return row!.id;
}

export async function readFile(t: Db, att: { id: string; storage: string; storage_path: string | null }): Promise<Buffer | null> {
  if (att.storage === 'db') {
    const r = await t.one<{ data: Buffer }>('select data from file_blobs where attachment_id = $1', [att.id]);
    return r?.data ?? null;
  }
  const cfg = supabaseConfig();
  if (!cfg || !att.storage_path) return null;
  const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${att.storage_path}`, {
    headers: { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key },
  });
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}
