-- 海運、海快只照實重計費（業主 2026/12/27 決定）：有填材積、尺寸也不跟材積重比，計費重量＝貨重。
-- 跟 014 一樣只改還沒「已確認」的海運／海快規則；有人確認過的規則不動（在「系統設定 → 計費規則」自己改）。
-- 快遞不變（實重、材積重取大）。散貨報價照 CBM 計費的「計費數量」不受影響（那是材積，不是重量）。
-- 還沒做報價單、還沒成交的海運／海快詢價，總金額用新的計費重量重算（rules_recalc，同 014）。
do $$
declare n int; kept int;
begin
  update charge_rules
     set chargeable_basis = 'actual',
         notes = '只照實重計費，不跟材積重比（業主 2026/12/27 決定）。' || coalesce(notes, ''),
         updated_at = now()
   where deleted_at is null
     and transport_mode in ('海運', '海快')
     and not is_confirmed
     and chargeable_basis <> 'actual';
  get diagnostics n = row_count;
  select count(*) into kept from charge_rules
   where deleted_at is null and transport_mode in ('海運', '海快') and is_confirmed and chargeable_basis <> 'actual';
  if n > 0 or kept > 0 then
    insert into audit_logs (user_name, action, entity_type, summary, after)
    values ('系統', 'update', 'charge_rule',
      format('海運、海快改成只照實重計費（不跟材積重比）：改了 %s 條計費規則%s', n,
        case when kept > 0 then format('；%s 條已確認的規則沒動，要改請到「系統設定 → 計費規則」', kept) else '' end),
      jsonb_build_object('count', n, 'confirmed_kept', kept));
  end if;
  raise notice '海運、海快改成只照實重：改了 % 條規則，% 條已確認的規則沒動', n, kept;
  if n > 0 then
    insert into system_settings (key, value, updated_at)
    values ('rules_recalc', jsonb_build_object('modes', jsonb_build_array('海運', '海快'), 'reason', '海運、海快改成只照實重計費'), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
end $$;
