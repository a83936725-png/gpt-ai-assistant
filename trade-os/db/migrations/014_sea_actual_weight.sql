-- 海運、海快照實重計費，不進位（業主 2026/12/21 決定）：266.8 kg 就用 266.8 kg 算，不再進位成 267 kg。
-- 只改還沒「已確認」的海運／海快規則（系統預設那幾條，和照海運複製給海快的）；有人確認過的規則不動。
-- 材積重的算法（1 CBM 折 1000 kg、與實重取大）和材積進位都不變：只有填了尺寸、材積重比實重大時才會用材積重。
-- 還沒做報價單、還沒成交的海運／海快詢價，總金額用新的計費重量重算：記在 rules_recalc，
-- 由第一位有成本權限的人打開首頁或快速報價表時重算（另存新版本、留紀錄），重算完就刪掉這個記號。
do $$
declare n int;
begin
  update charge_rules
     set weight_round_mode = 'none',
         weight_round_step = null,
         notes = '照實重計費、不進位（業主 2026/12/21 決定）。' || coalesce(notes, ''),
         updated_at = now()
   where deleted_at is null
     and transport_mode in ('海運', '海快')
     and not is_confirmed
     and weight_round_mode <> 'none';
  get diagnostics n = row_count;
  if n > 0 then
    insert into audit_logs (user_name, action, entity_type, summary, after)
    values ('系統', 'update', 'charge_rule', format('海運、海快改成照實重計費（不進位）：改了 %s 條計費規則', n), jsonb_build_object('count', n));
    insert into system_settings (key, value, updated_at)
    values ('rules_recalc', jsonb_build_object('modes', jsonb_build_array('海運', '海快'), 'reason', '海運、海快改成照實重計費（不進位）'), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
end $$;
