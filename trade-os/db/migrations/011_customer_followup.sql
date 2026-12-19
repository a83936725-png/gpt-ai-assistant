-- 等客戶回覆：在快速報價表按「複製給客戶」「用 LINE 傳」「存成圖片」時記下報給客戶的時間；
-- 超過 N 天客戶還沒答應、也沒說不要，就列進首頁的今日待辦和每天的 Email。
alter table inquiries add column if not exists customer_sent_at timestamptz;
create index if not exists inquiries_customer_sent_idx on inquiries (customer_sent_at) where deleted_at is null and status = 'awaiting_customer';

alter table reminder_rules drop constraint if exists reminder_rules_rule_type_check;
alter table reminder_rules add constraint reminder_rules_rule_type_check check (rule_type in (
  'settlement_monthly', 'ar_to_bill', 'ar_due_soon', 'ar_overdue', 'ship_expected', 'todo', 'quote_missing', 'customer_followup'));
insert into reminder_rules (rule_type, lead_days) values ('customer_followup', '{2}') on conflict (rule_type) do nothing;
