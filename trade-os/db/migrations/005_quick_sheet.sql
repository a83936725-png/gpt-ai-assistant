-- 快速報價表（仿「小三通報價.xlsx」：客戶｜品名｜詢價時間｜提貨時間｜貨重／材積｜進口｜出口｜ETA｜賣價）
-- 一列就是一筆詢價；沒有逐件尺寸時，可以直接填整批的件數、總重、總材積。
alter table inquiries add column if not exists supplier_id uuid references suppliers(id);      -- 這筆是問哪一家廠商（決定出現在哪一張表）
alter table inquiries add column if not exists pickup_date date;                               -- 提貨時間
alter table inquiries add column if not exists eta_date date;                                  -- ETA
alter table inquiries add column if not exists bulk_pieces int check (bulk_pieces is null or bulk_pieces > 0);
alter table inquiries add column if not exists bulk_weight_kg numeric(16,3) check (bulk_weight_kg is null or bulk_weight_kg >= 0);
alter table inquiries add column if not exists bulk_cbm numeric(16,6) check (bulk_cbm is null or bulk_cbm >= 0);
alter table inquiries add column if not exists sell_price numeric(18,2) check (sell_price is null or sell_price >= 0);  -- 快速表上的賣價（正式報價單另計）
alter table inquiries add column if not exists sell_currency text not null default 'TWD' check (sell_currency in ('TWD', 'CNY', 'USD'));
create index if not exists inquiries_supplier_idx on inquiries (supplier_id);
create index if not exists inquiries_pickup_idx on inquiries (pickup_date);
create index if not exists inquiries_eta_idx on inquiries (eta_date);
