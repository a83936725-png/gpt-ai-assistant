-- 寄信帳號（在「系統設定 → Email 提醒」填寫）。密碼用伺服器端金鑰加密後保存，畫面上不會再顯示。
-- 不放進資料備份檔，還原資料時也不會被清掉。
create table if not exists mail_account (
  id int primary key default 1 check (id = 1),
  provider text not null check (provider in ('gmail', 'smtp')),
  host text not null,
  port int not null check (port between 1 and 65535),
  username text not null,
  secret_enc text not null,
  from_name text,
  verified_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id) on delete set null
);
