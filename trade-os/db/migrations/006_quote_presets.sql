-- 報價「常用組合」：把常用的計費方式、單價、額外收費、條款存起來，下次一鍵套用。
-- 只存客戶看得到的欄位（不存廠商、成本）。
create table if not exists quote_presets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 40),
  data jsonb not null,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists quote_presets_name_idx on quote_presets (lower(name));
