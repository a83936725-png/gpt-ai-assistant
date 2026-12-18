-- 初始資料：固定廠商、預設計費規則（標示「待確認」）、提醒規則、系統參數。
-- 尚未確認的商業規則一律做成可在「系統設定」修改的參數。

insert into suppliers (name, is_core, sort_order, services, trade_types, pricing_methods, notes)
values
  ('范范', true, 1, '{海運,快遞}', '{import,export}', '{per_kg,per_cbm,per_piece,fixed}', '固定廠商（計價方式與材積公式待業主提供）'),
  ('小小', true, 2, '{海運,快遞}', '{import,export}', '{per_kg,per_cbm,per_piece,fixed}', '固定廠商（計價方式與材積公式待業主提供）');

insert into charge_rules (name, transport_mode, volumetric_method, volumetric_divisor, cbm_factor, chargeable_basis,
  weight_round_step, weight_round_mode, min_chargeable_weight, cbm_round_step, cbm_round_mode, is_default, is_confirmed, notes)
values
  ('快遞預設（待確認）', '快遞', 'divisor', 6000, null, 'max', 0.5, 'up', null, null, 'none', true, false,
   '暫用常見算法：長×寬×高÷6000，與實重取大，0.5 公斤進位。請依廠商實際規則修改後勾選「已確認」。'),
  ('海運預設（待確認）', '海運', 'cbm_factor', null, 1000, 'max', 1, 'up', null, 0.01, 'up', true, false,
   '暫用常見算法：1 CBM 折 1000 公斤，與實重取大。請依廠商實際規則修改後勾選「已確認」。');

insert into reminder_rules (rule_type, lead_days) values
  ('settlement_monthly', '{3,0}'),
  ('ar_to_bill', '{0}'),
  ('ar_due_soon', '{3,0}'),
  ('ar_overdue', '{1,7,14,30}'),
  ('ship_expected', '{1,0}'),
  ('todo', '{0}');

insert into system_settings (key, value) values
  ('company', '{"name": null}'),
  ('notify', '{"emails": [], "app_url": null}'),
  ('settlement', '{"reminder_day": 25, "cutoff_day": null, "basis": "ship_date", "include_prior_unsettled": true, "confirmed": false}'),
  ('numbering', '{"inquiry": "INQ", "quotation": "QT", "order": "ORD", "receivable": "AR", "settlement": "ST"}'),
  ('quotation', '{"validity_days": 7, "default_terms": "1. 本報價以貨物實際尺寸、重量為準，如有差異將依實際計費。\n2. 報價不含關稅、稅金及目的地其他雜費（另有註明者除外）。\n3. 報價有效期限如上所示。"}'),
  ('transport_modes', '["海運", "快遞"]'),
  ('default_rates', '{"CNY": null, "USD": null}'),
  ('security', '{"max_failed": 5, "lock_minutes": 15, "session_days": 14}');
