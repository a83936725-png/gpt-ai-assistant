-- 照片可存放在 Vercel Blob（私人），並為每張照片另存一張小縮圖，列表與手機瀏覽更快、更省流量。
alter table cargo_attachments drop constraint if exists cargo_attachments_storage_check;
alter table cargo_attachments add constraint cargo_attachments_storage_check check (storage in ('db', 'supabase', 'blob'));
alter table cargo_attachments add column if not exists thumb_path text;
alter table cargo_attachments add column if not exists thumb_bytes int;
alter table file_blobs add column if not exists thumb bytea;
