/**
 * 報價單快速填寫用的小工具（前後端共用，不碰資料庫）。
 * 付款方式、稅別寫在「報價條款」裡的一行，例如「付款方式：月結 30 天」，
 * 按按鈕只會換掉那一行，其他條款文字不動。
 */
import Decimal from 'decimal.js';
import { D, money } from './calc';

export const TERM_KEYS = ['付款方式', '稅別'] as const;
export type TermKey = (typeof TERM_KEYS)[number];

const lineRe = (key: string) => new RegExp(`^\\s*${key}\\s*[:：]\\s*(.*)$`);

export function getTermLine(terms: string, key: TermKey): string | null {
  for (const l of (terms ?? '').split('\n')) {
    const m = l.match(lineRe(key));
    if (m) return m[1].trim();
  }
  return null;
}

/** value=null 代表移除那一行 */
export function setTermLine(terms: string, key: TermKey, value: string | null): string {
  const lines = (terms ?? '').split('\n');
  const i = lines.findIndex((l) => lineRe(key).test(l));
  if (value === null) {
    if (i >= 0) lines.splice(i, 1);
    return lines.join('\n').replace(/^\n+/, '');
  }
  const line = `${key}：${value}`;
  if (i >= 0) {
    lines[i] = line;
    return lines.join('\n');
  }
  // 新增時放在最前面，並維持「付款方式」在「稅別」之前
  const order = TERM_KEYS.indexOf(key);
  let at = 0;
  lines.forEach((l, j) => {
    const k = TERM_KEYS.findIndex((x) => lineRe(x).test(l));
    if (k >= 0 && k < order) at = j + 1;
  });
  const body = lines.join('\n').trim() ? lines : [];
  body.splice(at, 0, line);
  return body.join('\n');
}

export const PAYMENT_OPTIONS = ['出貨前付清', '貨到付款', '收到請款單 7 天內付款', '月結 30 天', '月結 60 天'];
export const TAX_OPTIONS = ['未稅', '含稅', '不開發票'];

/** 依客戶資料（請款週期、付款期限）產生的付款方式文字 */
export function customerPaymentText(c: { billing_cycle?: string | null; payment_terms_days?: number | null } | null | undefined): string | null {
  if (!c) return null;
  const days = Number(c.payment_terms_days ?? 0);
  if (c.billing_cycle === 'monthly') return days ? `月結 ${days} 天` : '月結';
  if (days) return `收到請款單 ${days} 天內付款`;
  return null;
}

/** 台幣算到整數元，其他幣別到小數 2 位 */
const dpOf = (currency: string) => (currency === 'TWD' ? 0 : 2);

/** 打 X% 折扣的折扣金額 */
export function percentDiscount(subtotal: string, pct: number, currency: string): string {
  if (!D(subtotal).gt(0)) return '';
  return D(subtotal).mul(pct).div(100).toDecimalPlaces(dpOf(currency), Decimal.ROUND_HALF_UP).toFixed(dpOf(currency));
}

/** 抹零：讓總金額變成整百，回傳需要折掉的金額（不需要時回傳 null） */
export function roundOffDiscount(subtotal: string, step = 100): string | null {
  const s = money(subtotal);
  if (!s.gt(step)) return null;
  const drop = s.mod(step);
  return drop.gt(0) ? drop.toFixed(drop.isInteger() ? 0 : 2) : null;
}

/**
 * 依成本加成算銷售單價：成本（已換成報價幣別）×(1+加成%) ÷ 計費數量，無條件進位
 * （台幣固定價到整數、台幣單價到 0.1、其他幣別到 0.01）。
 */
export function markupUnitPrice(costInSales: string, pct: number, qty: string, pricingMethod: string, currency: string): string | null {
  const cost = D(costInSales);
  if (!cost.gt(0)) return null;
  const target = cost.mul(D(100 + pct)).div(100);
  const fixed = pricingMethod === 'fixed';
  const q = fixed ? D(1) : D(qty);
  if (!q.gt(0)) return null;
  const dp = currency === 'TWD' ? (fixed ? 0 : 1) : 2;
  return target.div(q).toDecimalPlaces(dp, Decimal.ROUND_UP).toString();
}

export interface QuotePresetData {
  pricing_method: string;
  unit_price: string;
  currency: string;
  extra_charges: { name: string; amount: string }[];
  terms: string;
  customer_notes: string;
  valid_days: number | null;
  /** 以前存的組合沒有這幾項（當成小三通） */
  quote_kind?: string;
  freight_detail?: unknown;
  rate_lines?: unknown;
}
