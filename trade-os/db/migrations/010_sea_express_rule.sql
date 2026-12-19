-- 海快照海運的算法計費（業主 2026/12/19 決定）：把現有的海運計費規則各複製一份給海快。
-- 同一個範圍（通用／某家廠商）已經有海快規則的不動；是否「已確認」跟著海運那條（海運還是暫定，海快也一樣是暫定）。
-- 還沒做報價單、還沒成交的海快詢價，總金額要用新的計費重量重算：記在 rules_recalc，
-- 由第一位有成本權限的人打開首頁或快速報價表時重算（另存新版本、留紀錄），重算完就刪掉這個記號。
do $$
declare r record; n int := 0;
begin
  for r in
    select * from charge_rules s
     where s.deleted_at is null and s.transport_mode = '海運'
       and not exists (select 1 from charge_rules x where x.deleted_at is null and x.transport_mode = '海快'
                          and x.supplier_id is not distinct from s.supplier_id)
     order by s.created_at
  loop
    insert into charge_rules (name, supplier_id, transport_mode, volumetric_method, volumetric_divisor, cbm_factor, chargeable_basis,
        weight_round_step, weight_round_mode, min_chargeable_weight, cbm_round_step, cbm_round_mode, min_chargeable_cbm,
        min_charge_amount, is_default, is_confirmed, notes)
    values (case when position('海運' in r.name) > 0 then replace(r.name, '海運', '海快') else '海快：' || r.name end,
        r.supplier_id, '海快', r.volumetric_method, r.volumetric_divisor, r.cbm_factor, r.chargeable_basis,
        r.weight_round_step, r.weight_round_mode, r.min_chargeable_weight, r.cbm_round_step, r.cbm_round_mode, r.min_chargeable_cbm,
        r.min_charge_amount, r.is_default, r.is_confirmed,
        '照海運的算法（業主 2026/12/19 決定）。' || coalesce(r.notes, ''));
    n := n + 1;
  end loop;
  if n > 0 then
    insert into audit_logs (user_name, action, entity_type, summary, after)
    values ('系統', 'create', 'charge_rule', format('海快照海運的算法計費：複製 %s 條海運計費規則給海快', n), jsonb_build_object('count', n));
    insert into system_settings (key, value, updated_at)
    values ('rules_recalc', jsonb_build_object('modes', jsonb_build_array('海快'), 'reason', '海快改成照海運的算法計費'), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
end $$;
