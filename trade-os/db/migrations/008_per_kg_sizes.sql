-- 快速報價表改成「一公斤多少錢」：成本、賣價都可以填每公斤單價（也可以選整筆）；可以填長寬高尺寸；海運／海快
alter table inquiries add column if not exists sell_pricing text not null default 'fixed' check (sell_pricing in ('fixed', 'per_kg'));
alter table inquiries add column if not exists sell_unit_price numeric(14,4) check (sell_unit_price is null or sell_unit_price >= 0);  -- 賣價每公斤單價（sell_price 是換算後的總金額）
alter table inquiries add column if not exists bulk_dims jsonb;  -- 長寬高尺寸（公分）：[{"l":60,"w":40,"h":50,"qty":12}, ...]

-- 運輸方式加「海快」（還是系統預設值時才改，使用者自己改過的不動）
update system_settings set value = '["海運", "海快", "快遞"]'::jsonb where key = 'transport_modes' and value = '["海運", "快遞"]'::jsonb;

-- 還缺廠商價格的提醒：詢價後超過 N 天，范范或小小還沒回價
alter table reminder_rules drop constraint if exists reminder_rules_rule_type_check;
alter table reminder_rules add constraint reminder_rules_rule_type_check check (rule_type in (
  'settlement_monthly', 'ar_to_bill', 'ar_due_soon', 'ar_overdue', 'ship_expected', 'todo', 'quote_missing'));
insert into reminder_rules (rule_type, lead_days) values ('quote_missing', '{1}') on conflict (rule_type) do nothing;

-- 范范、小小原本可提供「海運、快遞」的，也加上「海快」（只是說明欄位，可在廠商資料改）
update suppliers set services = array_append(services, '海快')
 where is_core and '海運' = any(services) and not ('海快' = any(services));
