/** 代碼與中文名稱、狀態顏色（資料庫存英文代碼，畫面顯示中文）。 */

export type Tone = 'gray' | 'blue' | 'teal' | 'green' | 'amber' | 'red' | 'purple' | 'slate' | 'orange';

export const INQUIRY_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending_cost: { label: '待詢價', tone: 'gray' },
  costed: { label: '已取得成本', tone: 'blue' },
  quoted: { label: '已報價', tone: 'purple' },
  awaiting_customer: { label: '等待客戶確認', tone: 'amber' },
  lost: { label: '未成交', tone: 'slate' },
  won: { label: '已成交', tone: 'teal' },
  to_ship: { label: '待出貨', tone: 'orange' },
  shipping: { label: '出貨處理中', tone: 'amber' },
  shipped: { label: '已出貨', tone: 'blue' },
  arrived: { label: '已到貨', tone: 'green' },
  cancelled: { label: '已取消', tone: 'red' },
  closed: { label: '已結案', tone: 'slate' },
};
export const INQUIRY_STATUS_ORDER = Object.keys(INQUIRY_STATUS);
/** 詢價階段（尚未成交）可以手動切換的狀態 */
export const PRE_DEAL_STATUSES = ['pending_cost', 'costed', 'quoted', 'awaiting_customer', 'lost', 'cancelled'];
/** 已成交（含之後）的狀態 */
export const DEAL_STATUSES = ['won', 'to_ship', 'shipping', 'shipped', 'arrived', 'closed'];

export const SOURCES: Record<string, string> = { line: 'LINE', teams: 'Teams', phone: '電話', other: '其他' };
export const DIRECTIONS: Record<string, string> = { import: '進口', export: '出口' };
export const PRICING_METHODS: Record<string, string> = {
  per_kg: '依公斤', per_cbm: '依材積(CBM)', per_piece: '依件數', fixed: '固定價格',
};
export const PRICING_UNITS: Record<string, string> = { per_kg: 'KG', per_cbm: 'CBM', per_piece: '件', fixed: '式' };
export const CURRENCIES = ['TWD', 'CNY', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const CURRENCY_LABEL: Record<string, string> = { TWD: '新台幣 TWD', CNY: '人民幣 CNY', USD: '美元 USD' };

export const QUOTATION_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: '草稿', tone: 'gray' },
  sent: { label: '已發送', tone: 'blue' },
  accepted: { label: '已成交', tone: 'teal' },
  rejected: { label: '未成交', tone: 'slate' },
  expired: { label: '已過期', tone: 'amber' },
  cancelled: { label: '已取消', tone: 'red' },
};

export const AR_STATUS: Record<string, { label: string; tone: Tone }> = {
  to_bill: { label: '待請款', tone: 'orange' },
  billed: { label: '已請款', tone: 'blue' },
  partial: { label: '部分收款', tone: 'purple' },
  paid: { label: '已收款', tone: 'green' },
  overdue: { label: '逾期未收款', tone: 'red' },
};

export const SETTLEMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: '草稿（可調整）', tone: 'gray' },
  locked: { label: '已鎖定', tone: 'slate' },
};
export const PAY_STATUS: Record<string, { label: string; tone: Tone }> = {
  unpaid: { label: '未付款', tone: 'orange' },
  partial: { label: '部分付款', tone: 'purple' },
  paid: { label: '已付款', tone: 'green' },
};
export const RECONCILE_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: '待對帳', tone: 'amber' },
  matched: { label: '對帳相符', tone: 'green' },
  difference: { label: '有差異', tone: 'red' },
};

export const SETTLEMENT_BASIS: Record<string, string> = {
  ship_date: '實際出貨日', arrival_date: '實際到貨日', confirmed_date: '成交日',
};

export const BILLING_CYCLES: Record<string, string> = { per_shipment: '每筆出貨後請款', monthly: '月結' };

/** auto：系統自動產生、不能自己新增的類型 */
export const EVENT_TYPES: Record<string, { label: string; color: string; dot: string; auto?: boolean }> = {
  ar_bill: { label: '客戶請款', color: 'bg-orange-100 text-orange-800 border-orange-200', dot: 'bg-orange-500' },
  ar_collect: { label: '客戶收款', color: 'bg-green-100 text-green-800 border-green-200', dot: 'bg-green-600' },
  ap_reconcile: { label: '廠商對帳', color: 'bg-violet-100 text-violet-800 border-violet-200', dot: 'bg-violet-500' },
  ap_pay: { label: '廠商付款', color: 'bg-rose-100 text-rose-800 border-rose-200', dot: 'bg-rose-500' },
  settlement_day: { label: '每月結帳', color: 'bg-indigo-100 text-indigo-800 border-indigo-200', dot: 'bg-indigo-600' },
  ship: { label: '預計出貨', color: 'bg-sky-100 text-sky-800 border-sky-200', dot: 'bg-sky-500' },
  arrive: { label: '預計到貨', color: 'bg-teal-100 text-teal-800 border-teal-200', dot: 'bg-teal-500' },
  quote_expire: { label: '報價到期', color: 'bg-amber-100 text-amber-800 border-amber-200', dot: 'bg-amber-500' },
  todo: { label: '自訂待辦', color: 'bg-slate-100 text-slate-800 border-slate-200', dot: 'bg-slate-500' },
  quote_missing: { label: '等廠商回價', color: 'bg-yellow-100 text-yellow-900 border-yellow-300', dot: 'bg-yellow-500', auto: true },
  customer_followup: { label: '等客戶回覆', color: 'bg-lime-100 text-lime-900 border-lime-300', dot: 'bg-lime-600', auto: true },
};

/** 自己可以新增的行事曆類型 */
export const CUSTOM_EVENT_TYPES = Object.fromEntries(Object.entries(EVENT_TYPES).filter(([, v]) => !v.auto));

export const RECURRENCE: Record<string, string> = { none: '不重複', weekly: '每週', monthly: '每月', yearly: '每年' };

export const REMINDER_TYPES: Record<string, { label: string; hint: string }> = {
  settlement_monthly: { label: '每月結帳提醒（范范、小小等廠商待結帳）', hint: '在結帳提醒日（預設每月25日）前 N 天寄出' },
  ar_to_bill: { label: '客戶待請款', hint: '建議請款日前 N 天寄出' },
  ar_due_soon: { label: '客戶付款即將到期', hint: '付款期限前 N 天寄出' },
  ar_overdue: { label: '客戶逾期未付款', hint: '付款期限過後第 N 天寄出' },
  ship_expected: { label: '預計出貨提醒', hint: '預計出貨日前 N 天寄出' },
  todo: { label: '自訂待辦事項', hint: '依每個待辦事項自己的提醒天數' },
  quote_missing: { label: '還缺廠商價格（范范、小小還沒回價）', hint: '詢價後超過 N 天還沒報齊就列進每天的清單（有好幾個天數時用最小的）' },
  customer_followup: { label: '等客戶回覆（報價後客戶還沒回）', hint: '在快速報價表報給客戶後超過 N 天，客戶還沒答應也沒說不要，就列進每天的清單（有好幾個天數時用最小的）' },
};

export const ATTACHMENT_CATEGORY: Record<string, string> = {
  photo: '貨物照片', supplier_reply: '廠商回覆截圖', document: '文件', invoice: '請款單', other: '其他',
};

export const VOLUMETRIC_METHODS: Record<string, string> = {
  divisor: '長×寬×高(cm) ÷ 除數', cbm_factor: '總材積(CBM) × 係數', none: '不計材積重量',
};
export const CHARGEABLE_BASIS: Record<string, string> = {
  max: '實重與材積重取大', actual: '只用實際重量', volumetric: '只用材積重量',
};
export const ROUND_MODES: Record<string, string> = { none: '不進位', up: '無條件進位', nearest: '四捨五入', down: '無條件捨去' };

export const ROLES: Record<string, string> = { admin: '管理者', staff: '業務人員' };

export const AUDIT_ENTITIES: Record<string, string> = {
  user: '使用者', customer: '客戶', supplier: '廠商', charge_rule: '計費規則', inquiry: '詢價', supplier_quote: '廠商成本',
  quotation: '報價單', order: '成交案件', shipment: '出貨', receivable: '應收帳款', payable: '應付帳款',
  settlement: '結帳單', payment: '收付款', calendar_event: '行事曆', setting: '系統設定', attachment: '附件',
  reminder_rule: '提醒規則', backup: '備份', session: '登入', report: '報表', notification: 'Email 通知',
};
export const AUDIT_ACTIONS: Record<string, string> = {
  create: '新增', update: '修改', delete: '刪除', restore: '復原', login: '登入', login_failed: '登入失敗', logout: '登出',
  status: '變更狀態', revise: '另存新版本', convert: '轉成交', lock: '鎖定', unlock: '解除鎖定', adjust: '調整金額',
  pay: '付款', receive: '收款', void: '作廢', bill: '請款', export: '匯出', reconcile: '對帳', generate: '產生',
  close: '結案', reopen: '重新開啟', backup: '備份', import: '還原', password: '變更密碼',
};
