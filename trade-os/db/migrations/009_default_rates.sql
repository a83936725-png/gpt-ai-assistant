-- 預設匯率還沒設定（空白）時，先帶入臺灣銀行 2026/12/19 09:25 牌告「即期賣出」：人民幣 4.963、美元 33.175。
-- 已經設定過的不動；之後在「系統設定 → 一般設定 → 預設匯率」隨時可以改（每筆價格也可以各自改匯率）。
do $$
declare
  cur jsonb;
  cny text;
  usd text;
begin
  select value into cur from system_settings where key = 'default_rates';
  cny := coalesce(nullif(cur->>'CNY', ''), '4.963');
  usd := coalesce(nullif(cur->>'USD', ''), '33.175');
  if cur is null or cny is distinct from cur->>'CNY' or usd is distinct from cur->>'USD' then
    insert into system_settings (key, value, updated_at)
    values ('default_rates', jsonb_build_object('CNY', cny, 'USD', usd), now())
    on conflict (key) do update set value = system_settings.value || excluded.value, updated_at = now();
    insert into audit_logs (user_name, action, entity_type, summary, before, after)
    values ('系統', 'update', 'setting',
      format('預設匯率原本空白，帶入臺灣銀行 2026/12/19 牌告即期賣出：CNY %s、USD %s', cny, usd),
      cur, jsonb_build_object('CNY', cny, 'USD', usd));
  end if;
end $$;
