-- 報價單新版型「運費報價單」（表格式，抬頭置中、To／From 兩欄、OTHER CHARGE、★ 條款）
-- 每位業務自己的聯絡方式：印在報價單 From 底下（分機／電話、手機），在「我的帳號」填
alter table users add column if not exists quote_phone text;
alter table users add column if not exists quote_mobile text;

-- 新的報價單預設用「運費報價單」版型（已建立的報價單各自存了樣式，不受影響）
update system_settings
   set value = jsonb_set(value, '{style}', coalesce(value->'style', '{}'::jsonb) || '{"layout": "freight", "title": "運費報價單"}'::jsonb, true),
       updated_at = now()
 where key = 'quotation';
