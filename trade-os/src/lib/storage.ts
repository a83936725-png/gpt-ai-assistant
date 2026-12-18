/**
 * 照片與附件永久保存（依序選擇）：
 * - 有 BLOB_READ_WRITE_TOKEN（Vercel 專案連接 Blob 儲存空間後自動提供）→ Vercel Blob 私人檔案
 * - 有 SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY → Supabase Storage 的私有 bucket
 * - 都沒有 → 直接存在 PostgreSQL（file_blobs）
 * 不論哪一種，檔案都只能登入後透過 /api/files/[id] 取得，不會公開。
 * 照片另存一張小縮圖（列表與手機瀏覽用），點開才載入原圖。
 */
import 'server-only';
import crypto from 'crypto';
import { del as blobDel, get as blobGet, put as blobPut } from '@vercel/blob';
import type { Db } from './db';
import { UserError } from './errors';

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // Vercel 單一請求上限約 4.5MB
export const MAX_THUMB_BYTES = 400 * 1024;
export const ALLOWED_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'text/plain', 'text/csv',
];

export const REF_COLUMNS = ['inquiry_id', 'supplier_quote_id', 'order_id', 'shipment_id', 'receivable_id', 'settlement_id'] as const;
export type RefColumn = (typeof REF_COLUMNS)[number];

export type StorageDriver = 'blob' | 'supabase' | 'db';
export const STORAGE_LABEL: Record<StorageDriver, string> = { blob: 'Vercel Blob（私人檔案）', supabase: 'Supabase Storage', db: '資料庫' };

function supabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key, bucket: process.env.SUPABASE_STORAGE_BUCKET || 'trade-os' };
}

export function storageDriver(): StorageDriver {
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'blob';
  return supabaseConfig() ? 'supabase' : 'db';
}

/** 確認是真的圖片（檢查檔頭），避免把任意檔案當成縮圖 */
export function looksLikeImage(b: Buffer) {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // JPEG
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true; // PNG
  return b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP';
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

async function supabaseRead(path: string): Promise<Buffer | null> {
  const cfg = supabaseConfig();
  if (!cfg) return null;
  const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${path}`, {
    headers: { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key },
  });
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

async function blobRead(pathname: string): Promise<Buffer | null> {
  try {
    const r = await blobGet(pathname, { access: 'private' });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return Buffer.from(await new Response(r.stream).arrayBuffer());
  } catch (err) {
    console.error('[blob] 讀取失敗', (err as Error)?.message);
    return null;
  }
}

export interface SaveFileInput {
  data: Buffer;
  thumb?: Buffer | null;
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
  const thumb = input.thumb && input.thumb.length <= MAX_THUMB_BYTES && looksLikeImage(input.thumb) ? input.thumb : null;
  const driver = storageDriver();
  const id = crypto.randomUUID();
  const ext = (input.fileName.match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || 'bin').toLowerCase();
  const folder = new Date().toISOString().slice(0, 7);
  let path: string | null = null;
  let thumbPath: string | null = null;
  if (driver === 'blob') {
    const opts = { access: 'private' as const, addRandomSuffix: false, allowOverwrite: false };
    path = (await blobPut(`trade-os/${folder}/${id}.${ext}`, input.data, { ...opts, contentType: input.mime })).pathname;
    if (thumb) thumbPath = (await blobPut(`trade-os/${folder}/${id}.thumb.jpg`, thumb, { ...opts, contentType: 'image/jpeg' })).pathname;
  } else if (driver === 'supabase') {
    path = `${folder}/${id}.${ext}`;
    await supabaseUpload(path, input.data, input.mime);
    if (thumb) {
      thumbPath = `${folder}/${id}.thumb.jpg`;
      await supabaseUpload(thumbPath, thumb, 'image/jpeg');
    }
  }
  try {
    const cols = REF_COLUMNS.filter((c) => input.refs[c]);
    const names = [...cols, 'category', 'file_name', 'mime_type', 'size_bytes', 'storage', 'storage_path', 'thumb_path', 'thumb_bytes', 'uploaded_by'];
    const values = [
      ...cols.map((c) => input.refs[c]),
      input.category, input.fileName.slice(0, 200), input.mime, input.data.length, driver, path, thumbPath, thumb?.length ?? null, input.userId,
    ];
    const row = await t.one<{ id: string }>(
      `insert into cargo_attachments (id, ${names.join(', ')}) values ($1, ${names.map((_, i) => `$${i + 2}`).join(', ')}) returning id`,
      [id, ...values],
    );
    if (driver === 'db') await t.q('insert into file_blobs (attachment_id, data, thumb) values ($1, $2, $3)', [id, input.data, thumb]);
    return row!.id;
  } catch (err) {
    // 資料庫寫入失敗時，把剛上傳的檔案清掉，避免留下沒有紀錄的檔案
    if (driver === 'blob') {
      const paths = [path, thumbPath].filter((x): x is string => !!x);
      await blobDel(paths).catch(() => undefined);
    }
    throw err;
  }
}

type AttRow = { id: string; storage: string; storage_path: string | null; thumb_path?: string | null };

/** 讀取檔案；variant = 'thumb' 讀縮圖（沒有縮圖時回傳 null，由呼叫端改用原圖） */
export async function readFile(t: Db, att: AttRow, variant: 'full' | 'thumb' = 'full'): Promise<Buffer | null> {
  if (att.storage === 'db') {
    const col = variant === 'thumb' ? 'thumb' : 'data';
    const r = await t.one<{ data: Buffer | null }>(`select ${col} as data from file_blobs where attachment_id = $1`, [att.id]);
    return r?.data ?? null;
  }
  const p = variant === 'thumb' ? att.thumb_path : att.storage_path;
  if (!p) return null;
  return att.storage === 'blob' ? blobRead(p) : supabaseRead(p);
}

/** 刪除已存的檔案本體（Vercel Blob／Supabase）。資料庫裡的檔案會跟著 cargo_attachments 一起刪除。盡力而為，失敗只記錄。 */
export async function removeStoredFiles(rows: { storage: string; storage_path: string | null; thumb_path?: string | null }[]) {
  const blobPaths = rows.filter((r) => r.storage === 'blob').flatMap((r) => [r.storage_path, r.thumb_path]).filter((x): x is string => !!x);
  if (blobPaths.length) await blobDel(blobPaths).catch((err) => console.error('[blob] 刪除失敗', (err as Error)?.message));
  const supa = rows.filter((r) => r.storage === 'supabase').flatMap((r) => [r.storage_path, r.thumb_path]).filter((x): x is string => !!x);
  const cfg = supabaseConfig();
  if (supa.length && cfg) {
    await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: supa }),
    }).catch((err) => console.error('[supabase] 刪除失敗', (err as Error)?.message));
  }
}
