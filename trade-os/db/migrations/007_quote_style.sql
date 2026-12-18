-- 報價單樣式（標題、主色、要顯示哪些區塊）。
-- 報價版本本身永久不可修改，所以樣式另外存一張表：只影響外觀，不改金額與內容；沒有存的用系統預設樣式。
create table if not exists quotation_version_styles (
  version_id uuid primary key references quotation_versions(id),
  style jsonb not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
