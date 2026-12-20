-- 報價類型：小三通（mini）／散貨（lcl）／整櫃（fcl）
-- freight_detail：船公司、結關日、航程、Remark、整櫃各櫃型的運費與櫃數、費率表標題
-- rate_lines：費率表（LOCAL CHARGE），一行一項「名稱：NTD 480/CBM」，依實際數量收，不算進總金額
alter table quotation_versions add column if not exists quote_kind text not null default 'mini'
  check (quote_kind in ('mini', 'lcl', 'fcl'));
alter table quotation_versions add column if not exists freight_detail jsonb not null default '{}';
alter table quotation_versions add column if not exists rate_lines jsonb not null default '[]';
