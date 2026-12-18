/**
 * 功能開關（系統設定 → 一般設定）。
 * 目前只記成本：詢價管理、報價單先藏起來；資料都還在，之後打開就會回來。
 */
export interface Features {
  /** 左側選單的「詢價管理」、上方的「新增詢價」 */
  inquiries: boolean;
  /** 報價管理、做報價單、報價單預覽 */
  quotations: boolean;
}

export const DEFAULT_FEATURES: Features = { inquiries: false, quotations: false };

export function normalizeFeatures(x: unknown): Features {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<Record<keyof Features, unknown>>;
  return {
    inquiries: typeof o.inquiries === 'boolean' ? o.inquiries : DEFAULT_FEATURES.inquiries,
    quotations: typeof o.quotations === 'boolean' ? o.quotations : DEFAULT_FEATURES.quotations,
  };
}
