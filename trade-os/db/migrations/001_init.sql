-- Mini Trade OS（進出口小三通管理系統）資料庫結構
-- PostgreSQL 14+（Supabase 相容）。所有金額使用 numeric（精確十進位），不使用浮點數。
-- 營業日期使用 date，時間戳記使用 timestamptz；「今天」由程式以 Asia/Taipei 計算後傳入。

-- ───────────────────────── 使用者與登入 ─────────────────────────
create table users (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  display_name text not null,
  email text,
  password_hash text not null,
  role text not null default 'staff' check (role in ('admin', 'staff')),
  can_view_cost boolean not null default true,
  is_active boolean not null default true,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  password_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_username_uq on users (lower(username));

create table sessions (
  id text primary key,               -- token 的 SHA-256（資料庫不存原始 token）
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ip text,
  user_agent text
);
create index sessions_user_idx on sessions (user_id);

create table login_attempts (
  id bigserial primary key,
  username text,
  ip text,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index login_attempts_ip_idx on login_attempts (ip, created_at);

-- ───────────────────────── 系統參數 ─────────────────────────
create table system_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table doc_counters (
  prefix text not null,
  period text not null,
  last_no int not null,
  primary key (prefix, period)
);

-- ───────────────────────── 客戶與廠商 ─────────────────────────
create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_name text,
  phone text,
  email text,
  line_id text,
  address text,
  tax_id text,
  billing_cycle text not null default 'per_shipment' check (billing_cycle in ('per_shipment', 'monthly')),
  billing_day int check (billing_day between 1 and 31),
  payment_terms_days int not null default 0 check (payment_terms_days >= 0),
  preferred_transport text,
  preferred_routes text,
  notes text,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index customers_name_uq on customers (lower(name)) where deleted_at is null;

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_core boolean not null default false,          -- 固定廠商（例如范范、小小），在側邊選單獨立顯示
  sort_order int not null default 100,
  contact_name text,
  contact_info text,
  services text[] not null default '{}',           -- 可提供的運輸服務（海運、快遞…）
  trade_types text[] not null default '{}',        -- import / export
  pricing_methods text[] not null default '{}',    -- per_kg / per_cbm / per_piece / fixed
  pricing_note text,                               -- 計價方式說明
  volumetric_note text,                            -- 材積換算公式說明（實際計算規則在 charge_rules）
  default_currency text not null default 'TWD' check (default_currency in ('TWD', 'CNY', 'USD')),
  min_charge_amount numeric(18,2),
  billing_cycle text not null default 'monthly',
  settlement_cutoff_day int check (settlement_cutoff_day between 1 and 31),  -- null＝使用系統設定
  settlement_basis text check (settlement_basis in ('ship_date', 'arrival_date', 'confirmed_date')),
  payment_terms_days int not null default 0 check (payment_terms_days >= 0),
  notes text,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index suppliers_name_uq on suppliers (lower(name)) where deleted_at is null;

-- 計費規則：材積重量、計費重量、最低計費、進位方式皆可自訂（依廠商、運輸方式）
create table charge_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  supplier_id uuid references suppliers(id),       -- null＝通用規則
  transport_mode text,                             -- null＝所有運輸方式
  volumetric_method text not null default 'divisor' check (volumetric_method in ('divisor', 'cbm_factor', 'none')),
  volumetric_divisor numeric(12,2),                -- 長×寬×高(cm) ÷ 除數 = 材積重量(kg)
  cbm_factor numeric(12,3),                        -- 總材積(CBM) × 係數 = 材積重量(kg)
  chargeable_basis text not null default 'max' check (chargeable_basis in ('max', 'actual', 'volumetric')),
  weight_round_step numeric(10,3),
  weight_round_mode text not null default 'none' check (weight_round_mode in ('none', 'up', 'nearest', 'down')),
  min_chargeable_weight numeric(14,3),
  cbm_round_step numeric(10,4),
  cbm_round_mode text not null default 'none' check (cbm_round_mode in ('none', 'up', 'nearest', 'down')),
  min_chargeable_cbm numeric(16,6),
  min_charge_amount numeric(18,2),
  is_default boolean not null default false,
  is_confirmed boolean not null default false,     -- 業主是否已確認這條規則
  notes text,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ───────────────────────── 詢價 ─────────────────────────
create table inquiries (
  id uuid primary key default gen_random_uuid(),
  inquiry_no text not null unique,
  inquiry_date date not null,
  customer_id uuid not null references customers(id),
  customer_contact text,
  product_name text not null,
  source text not null check (source in ('line', 'teams', 'phone', 'other')),
  direction text not null check (direction in ('import', 'export')),
  transport_mode text not null,
  origin text,
  destination text,
  charge_rule_id uuid references charge_rules(id),
  status text not null default 'pending_cost' check (status in (
    'pending_cost', 'costed', 'quoted', 'awaiting_customer', 'lost', 'won',
    'to_ship', 'shipping', 'shipped', 'arrived', 'cancelled', 'closed')),
  status_changed_at timestamptz not null default now(),
  lost_reason text,
  notes text,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index inquiries_customer_idx on inquiries (customer_id);
create index inquiries_date_idx on inquiries (inquiry_date);
create index inquiries_status_idx on inquiries (status);

create table cargo_items (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references inquiries(id) on delete cascade,
  line_no int not null,
  name text not null,
  packaging text,
  length_cm numeric(12,2) not null default 0,
  width_cm numeric(12,2) not null default 0,
  height_cm numeric(12,2) not null default 0,
  unit_weight_kg numeric(14,3) not null default 0,
  quantity int not null check (quantity > 0),
  unit_cbm numeric(16,6) not null default 0,
  total_cbm numeric(16,6) not null default 0,
  total_weight_kg numeric(16,3) not null default 0,
  notes text,
  created_at timestamptz not null default now()
);
create index cargo_items_inquiry_idx on cargo_items (inquiry_id);

-- ───────────────────────── 廠商成本（每次修改都另存新版本，不覆蓋） ─────────────────────────
create table supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references inquiries(id),
  supplier_id uuid not null references suppliers(id),
  quote_date date not null,
  pricing_method text not null check (pricing_method in ('per_kg', 'per_cbm', 'per_piece', 'fixed')),
  unit_price numeric(18,4) not null check (unit_price >= 0),
  charge_qty numeric(16,4) not null default 1 check (charge_qty >= 0),
  currency text not null check (currency in ('TWD', 'CNY', 'USD')),
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),   -- 1 單位外幣 = ? TWD
  base_fee numeric(18,2) not null default 0,
  extra_fees numeric(18,2) not null default 0,
  extra_fee_note text,
  min_charge_amount numeric(18,2),
  estimated_total numeric(18,2) not null,
  actual_total numeric(18,2),
  charge_rule_id uuid references charge_rules(id),
  calc_snapshot jsonb,
  notes text,
  revision int not null default 1,
  root_id uuid,                                    -- 同一系列版本的第一筆
  supersedes_id uuid references supplier_quotes(id),
  superseded_at timestamptz,                       -- 有新版本後記錄時間；null＝目前版本
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index supplier_quotes_inquiry_idx on supplier_quotes (inquiry_id);
create index supplier_quotes_supplier_idx on supplier_quotes (supplier_id);

-- ───────────────────────── 客戶報價（版本不可修改） ─────────────────────────
create table quotations (
  id uuid primary key default gen_random_uuid(),
  quotation_no text not null unique,
  inquiry_id uuid not null references inquiries(id),
  customer_id uuid not null references customers(id),
  current_version int not null default 1,
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled')),
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index quotations_inquiry_idx on quotations (inquiry_id);
create index quotations_customer_idx on quotations (customer_id);

create table quotation_versions (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references quotations(id),
  version_no int not null,
  quote_date date not null,
  valid_until date,
  customer_name text not null,
  customer_contact text,
  product_name text not null,
  direction text not null,
  transport_mode text not null,
  origin text,
  destination text,
  cargo_snapshot jsonb not null default '[]',
  pieces int not null default 0,
  total_weight_kg numeric(16,3) not null default 0,
  total_cbm numeric(16,6) not null default 0,
  volumetric_weight_kg numeric(16,3),
  chargeable_weight_kg numeric(16,3),
  pricing_method text not null check (pricing_method in ('per_kg', 'per_cbm', 'per_piece', 'fixed')),
  charge_qty numeric(16,4) not null,
  unit_price numeric(18,4) not null,
  extra_charges jsonb not null default '[]',
  extra_total numeric(18,2) not null default 0,
  discount numeric(18,2) not null default 0,
  currency text not null check (currency in ('TWD', 'CNY', 'USD')),
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  total_amount numeric(18,2) not null,
  terms text,
  customer_notes text,
  internal_notes text,
  selected_supplier_quote_id uuid references supplier_quotes(id),
  selected_supplier_id uuid references suppliers(id),
  est_cost numeric(18,2),          -- 以報價幣別換算的預估成本
  est_cost_twd numeric(18,2),
  est_profit numeric(18,2),
  est_margin numeric(9,4),         -- 百分比
  cost_snapshot jsonb,             -- 當時各廠商成本（內部版顯示）
  change_note text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (quotation_id, version_no)
);

-- ───────────────────────── 成交、出貨 ─────────────────────────
create table orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  inquiry_id uuid not null unique references inquiries(id),
  quotation_id uuid not null references quotations(id),
  quotation_version_id uuid not null references quotation_versions(id),
  customer_id uuid not null references customers(id),
  supplier_id uuid not null references suppliers(id),
  supplier_quote_id uuid references supplier_quotes(id),
  confirmed_date date not null,
  sales_currency text not null,
  sales_rate numeric(18,6) not null,
  sales_amount numeric(18,2) not null,
  est_cost_currency text,
  est_cost_rate numeric(18,6),
  est_cost numeric(18,2),
  notes text,
  closed_at timestamptz,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index orders_supplier_idx on orders (supplier_id);
create index orders_customer_idx on orders (customer_id);

create table shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id),
  expected_ship_date date,
  actual_ship_date date,
  expected_arrival_date date,
  actual_arrival_date date,
  pre_shipment_notes text,
  import_confirmation text,
  customs_status text,
  tracking_no text,
  cost_currency text not null check (cost_currency in ('TWD', 'CNY', 'USD')),
  cost_rate numeric(18,6) not null default 1 check (cost_rate > 0),
  actual_freight numeric(18,2),
  extra_cost numeric(18,2) not null default 0,
  extra_cost_note text,
  sales_currency text not null check (sales_currency in ('TWD', 'CNY', 'USD')),
  sales_rate numeric(18,6) not null default 1 check (sales_rate > 0),
  actual_sales_amount numeric(18,2),
  notes text,
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table shipment_items (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references shipments(id) on delete cascade,
  line_no int not null,
  name text not null,
  packaging text,
  length_cm numeric(12,2) not null default 0,
  width_cm numeric(12,2) not null default 0,
  height_cm numeric(12,2) not null default 0,
  unit_weight_kg numeric(14,3) not null default 0,
  quantity int not null check (quantity > 0),
  unit_cbm numeric(16,6) not null default 0,
  total_cbm numeric(16,6) not null default 0,
  total_weight_kg numeric(16,3) not null default 0,
  notes text,
  created_at timestamptz not null default now()
);

-- ───────────────────────── 應收、應付 ─────────────────────────
create table receivables (
  id uuid primary key default gen_random_uuid(),
  receivable_no text not null unique,
  order_id uuid not null unique references orders(id),
  customer_id uuid not null references customers(id),
  currency text not null check (currency in ('TWD', 'CNY', 'USD')),
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  amount numeric(18,2) not null check (amount >= 0),
  planned_bill_date date,          -- 依客戶請款週期建議的請款日
  billed_date date,                -- 使用者確認「已請款」的日期
  due_date date,                   -- 付款期限
  payment_method text,
  notes text,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index receivables_customer_idx on receivables (customer_id);

create table payables (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id),
  supplier_id uuid not null references suppliers(id),
  currency text not null check (currency in ('TWD', 'CNY', 'USD')),
  exchange_rate numeric(18,6) not null default 1 check (exchange_rate > 0),
  freight_amount numeric(18,2) not null default 0,
  extra_amount numeric(18,2) not null default 0,
  amount numeric(18,2) not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index payables_supplier_idx on payables (supplier_id);

-- ───────────────────────── 廠商結帳 ─────────────────────────
create table settlements (
  id uuid primary key default gen_random_uuid(),
  settlement_no text not null unique,
  supplier_id uuid not null references suppliers(id),
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  period_start date not null,
  period_end date not null,
  basis text not null check (basis in ('ship_date', 'arrival_date', 'confirmed_date')),
  currency text not null check (currency in ('TWD', 'CNY', 'USD')),
  items_total numeric(18,2) not null default 0,
  adjustment_total numeric(18,2) not null default 0,
  total_amount numeric(18,2) not null default 0,
  supplier_stated_amount numeric(18,2),
  reconcile_status text not null default 'pending' check (reconcile_status in ('pending', 'matched', 'difference')),
  reconcile_note text,
  status text not null default 'draft' check (status in ('draft', 'locked')),
  due_date date,
  locked_at timestamptz,
  locked_by uuid references users(id),
  notes text,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index settlements_period_uq on settlements (supplier_id, period, currency) where deleted_at is null;

create table settlement_items (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references settlements(id) on delete cascade,
  payable_id uuid not null references payables(id),
  snapshot jsonb not null,
  freight_amount numeric(18,2) not null,
  extra_amount numeric(18,2) not null,
  amount numeric(18,2) not null,
  currency text not null,
  notes text,
  created_at timestamptz not null default now()
);
-- 防止重複結帳：同一筆應付只能進入一張結帳單
create unique index settlement_items_payable_uq on settlement_items (payable_id);

create table settlement_adjustments (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references settlements(id),
  settlement_item_id uuid references settlement_items(id),
  amount numeric(18,2) not null,   -- 差額（正數＝增加應付、負數＝減少）
  reason text not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

-- ───────────────────────── 收付款 ─────────────────────────
create table payments (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in', 'out')),
  receivable_id uuid references receivables(id),
  settlement_id uuid references settlements(id),
  amount numeric(18,2) not null check (amount > 0),
  currency text not null check (currency in ('TWD', 'CNY', 'USD')),
  paid_date date not null,
  method text,
  reference text,
  notes text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references users(id),
  void_reason text,
  check ((direction = 'in' and receivable_id is not null and settlement_id is null)
      or (direction = 'out' and settlement_id is not null and receivable_id is null))
);
create index payments_receivable_idx on payments (receivable_id);
create index payments_settlement_idx on payments (settlement_id);

-- ───────────────────────── 附件（照片永久保存） ─────────────────────────
create table cargo_attachments (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid references inquiries(id),
  supplier_quote_id uuid references supplier_quotes(id),
  order_id uuid references orders(id),
  shipment_id uuid references shipments(id),
  receivable_id uuid references receivables(id),
  settlement_id uuid references settlements(id),
  category text not null default 'photo' check (category in ('photo', 'supplier_reply', 'document', 'invoice', 'other')),
  file_name text not null,
  mime_type text not null,
  size_bytes int not null,
  storage text not null check (storage in ('db', 'supabase')),
  storage_path text,
  uploaded_by uuid references users(id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index cargo_attachments_inquiry_idx on cargo_attachments (inquiry_id);

create table file_blobs (
  attachment_id uuid primary key references cargo_attachments(id) on delete cascade,
  data bytea not null
);

-- ───────────────────────── 行事曆與提醒 ─────────────────────────
create table calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  event_type text not null default 'todo' check (event_type in (
    'ar_bill', 'ar_collect', 'ap_reconcile', 'ap_pay', 'settlement_day', 'ship', 'arrive', 'quote_expire', 'todo')),
  event_date date not null,
  event_time time,
  recurrence text not null default 'none' check (recurrence in ('none', 'weekly', 'monthly', 'yearly')),
  recurrence_until date,
  remind_days int[] not null default '{}',
  related_type text,
  related_id uuid,
  notes text,
  is_done boolean not null default false,
  created_by uuid references users(id),
  updated_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index calendar_events_date_idx on calendar_events (event_date);

create table reminder_rules (
  id uuid primary key default gen_random_uuid(),
  rule_type text not null unique check (rule_type in (
    'settlement_monthly', 'ar_to_bill', 'ar_due_soon', 'ar_overdue', 'ship_expected', 'todo')),
  enabled boolean not null default true,
  lead_days int[] not null default '{0}',
  recipients text[] not null default '{}',          -- 空白＝使用系統通知 Email
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  rule_type text not null,
  dedupe_key text not null unique,
  recipient text not null,
  subject text not null,
  body text,
  item_count int not null default 0,
  status text not null check (status in ('sent', 'failed', 'skipped')),
  error text,
  provider text,
  provider_id text,
  attempts int not null default 1,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ───────────────────────── 操作紀錄（只能新增，不能修改或刪除） ─────────────────────────
create table audit_logs (
  id bigserial primary key,
  user_id uuid references users(id),
  user_name text,
  action text not null,
  entity_type text not null,
  entity_id text,
  summary text,
  before jsonb,
  after jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx on audit_logs (entity_type, entity_id);
create index audit_logs_created_idx on audit_logs (created_at);

create or replace function tos_forbid_change() returns trigger language plpgsql as $$
begin
  raise exception '% 的資料不可修改或刪除', tg_table_name;
end;
$$;

create trigger audit_logs_immutable before update or delete on audit_logs
  for each row execute function tos_forbid_change();
create trigger quotation_versions_immutable before update or delete on quotation_versions
  for each row execute function tos_forbid_change();
create trigger settlement_adjustments_immutable before update or delete on settlement_adjustments
  for each row execute function tos_forbid_change();
