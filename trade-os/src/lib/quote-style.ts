/**
 * 報價單樣式（前後端共用）：標題、主色、要顯示哪些區塊。
 * 每個報價版本存自己的樣式；沒有存的用系統設定的預設樣式。
 */
export interface QuoteStyle {
  /** freight＝運費報價單（表格式：抬頭置中、To／From、OTHER CHARGE、★ 條款）；standard＝一般報價單 */
  layout: 'freight' | 'standard';
  title: string;
  color: string;
  show_cargo: boolean;
  show_terms: boolean;
  show_bank: boolean;
  show_signature: boolean;
}

/** 標題 → 英文副標 */
export const QUOTE_TITLES: Record<string, string> = { 運費報價單: 'FREIGHT QUOTATION', 報價單: 'QUOTATION', 估價單: 'ESTIMATE', 報價確認單: 'QUOTATION CONFIRMATION' };

/** 版型 */
export const QUOTE_LAYOUTS: [QuoteStyle['layout'], string][] = [['freight', '運費報價單（表格）'], ['standard', '一般']];

/** 換版型：預設標題跟著換（運費報價單 ↔ 報價單），自己選的標題（估價單…）保留 */
export function withLayout(style: QuoteStyle, layout: QuoteStyle['layout']): QuoteStyle {
  const title = layout === 'freight' ? (style.title === '報價單' ? '運費報價單' : style.title)
    : style.title === '運費報價單' ? '報價單' : style.title;
  return { ...style, layout, title };
}

/** 條款一行一行列成「★ …」（原本的 1. 2. 編號拿掉） */
export function starLines(text: string | null | undefined): string[] {
  return String(text ?? '').split('\n').map((l) => l.trim().replace(/^(★\.?|[0-9０-９]+[.、．)）]|[-•‧・])\s*/, '').trim()).filter(Boolean);
}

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
  layout: 'standard', title: '報價單', color: 'navy', show_cargo: true, show_terms: true, show_bank: false, show_signature: true,
};

/** 新報價單的預設樣式（系統設定還沒存過時） */
export const NEW_QUOTE_STYLE: QuoteStyle = { ...DEFAULT_QUOTE_STYLE, layout: 'freight', title: '運費報價單' };

/** 補齊缺少的欄位、擋掉不認得的值（舊資料或手動輸入都安全） */
export function normalizeStyle(x: unknown, base: QuoteStyle = DEFAULT_QUOTE_STYLE): QuoteStyle {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<Record<keyof QuoteStyle, unknown>>;
  const bool = (k: keyof QuoteStyle) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : (base[k] as boolean));
  // 以前存的樣式沒有版型 → 維持原本的一般版型；完全沒存樣式才用預設
  const stored = !!x && typeof x === 'object' && Object.keys(x as object).length > 0;
  return {
    layout: o.layout === 'freight' || o.layout === 'standard' ? o.layout : stored ? 'standard' : base.layout,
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
