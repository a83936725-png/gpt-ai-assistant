/**
 * 報價單樣式（前後端共用）：標題、主色、要顯示哪些區塊。
 * 每個報價版本存自己的樣式；沒有存的用系統設定的預設樣式。
 */
export interface QuoteStyle {
  title: string;
  color: string;
  show_cargo: boolean;
  show_terms: boolean;
  show_bank: boolean;
  show_signature: boolean;
}

/** 標題 → 英文副標 */
export const QUOTE_TITLES: Record<string, string> = { 報價單: 'QUOTATION', 估價單: 'ESTIMATE', 報價確認單: 'QUOTATION CONFIRMATION' };

export const QUOTE_COLORS: Record<string, { label: string; hex: string }> = {
  navy: { label: '深藍', hex: '#0f1f3d' },
  blue: { label: '藍', hex: '#2563eb' },
  teal: { label: '青綠', hex: '#0d9488' },
  green: { label: '綠', hex: '#16a34a' },
  purple: { label: '紫', hex: '#7c3aed' },
  red: { label: '紅', hex: '#dc2626' },
  orange: { label: '橘', hex: '#ea580c' },
};

export const QUOTE_SECTIONS: [keyof QuoteStyle, string][] = [
  ['show_cargo', '貨物明細'],
  ['show_terms', '報價條款'],
  ['show_bank', '匯款資訊'],
  ['show_signature', '簽章欄'],
];

export const DEFAULT_QUOTE_STYLE: QuoteStyle = {
  title: '報價單', color: 'navy', show_cargo: true, show_terms: true, show_bank: false, show_signature: true,
};

/** 補齊缺少的欄位、擋掉不認得的值（舊資料或手動輸入都安全） */
export function normalizeStyle(x: unknown, base: QuoteStyle = DEFAULT_QUOTE_STYLE): QuoteStyle {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<Record<keyof QuoteStyle, unknown>>;
  const bool = (k: keyof QuoteStyle) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : (base[k] as boolean));
  return {
    title: typeof o.title === 'string' && o.title in QUOTE_TITLES ? o.title : base.title,
    color: typeof o.color === 'string' && o.color in QUOTE_COLORS ? o.color : base.color,
    show_cargo: bool('show_cargo'),
    show_terms: bool('show_terms'),
    show_bank: bool('show_bank'),
    show_signature: bool('show_signature'),
  };
}

export const colorHex = (s: QuoteStyle) => QUOTE_COLORS[s.color]?.hex ?? QUOTE_COLORS.navy.hex;

/** 報價單抬頭的公司資訊與匯款資訊（系統設定 → 一般設定 → 報價預設值） */
export interface QuoteBrand { company_line: string; bank_info: string }

/** 沒有看成本權限時，送到瀏覽器前先拿掉內部欄位 */
export function customerSafeVersion<T extends Record<string, any>>(v: T): T {
  const { cost_snapshot: _a, est_cost: _b, est_cost_twd: _c, est_profit: _d, est_margin: _e, internal_notes: _f,
    selected_supplier_quote_id: _g, selected_supplier_id: _h, ...rest } = v;
  return { ...rest, cost_snapshot: [] } as unknown as T;
}
