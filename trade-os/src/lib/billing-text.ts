/**
 * 客戶請款單：明細、合計（每個幣別分開，不同幣別絕不相加）、傳 LINE 的文字。
 * 只放客戶看得到的東西：沒有廠商、成本、毛利。
 */
import { D } from './calc';
import { DIRECTIONS } from './constants';
import { fmtKg, fmtMoney, fmtNum } from './format';

export interface BillingLine {
  id: string;
  receivable_no: string;
  order_no: string;
  product_name: string;
  direction: string;
  transport_mode: string;
  origin: string | null;
  destination: string | null;
  ship_date: string | null;
  pieces: string | null;
  weight_kg: string | null;
  cbm: string | null;
  /** 計費說明，例如「計費 350 KG × 70」「報關費 500」；金額跟報價不一樣（實際出貨改過）就不寫 */
  detail: string[];
  amount: string;
  currency: string;
  received: string;
  outstanding: string;
  billed_date: string | null;
  due_date: string | null;
  status: string;
}

export interface BillingTotal { currency: string; amount: string; received: string; outstanding: string; n: number }

/** 每個幣別各自加總（照第一次出現的順序） */
export function billingTotals(lines: Pick<BillingLine, 'currency' | 'amount' | 'received' | 'outstanding'>[]): BillingTotal[] {
  const map = new Map<string, BillingTotal>();
  for (const l of lines) {
    const t = map.get(l.currency) ?? { currency: l.currency, amount: '0', received: '0', outstanding: '0', n: 0 };
    t.amount = D(t.amount).add(D(l.amount)).toFixed(2);
    t.received = D(t.received).add(D(l.received)).toFixed(2);
    t.outstanding = D(t.outstanding).add(D(l.outstanding)).toFixed(2);
    t.n += 1;
    map.set(l.currency, t);
  }
  return [...map.values()];
}

/** 2026-12-21 → 12/21 */
export const md = (d: string | null | undefined) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');
/** 2027-01-20 → 2027/1/20 */
export const ymdSlash = (d: string | null | undefined) => (d ? `${d.slice(0, 4)}/${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');

/** 貨物：件數、貨重、材積（有填的才寫） */
export function cargoBrief(l: Pick<BillingLine, 'pieces' | 'weight_kg' | 'cbm'>): string {
  return [
    l.pieces && Number(l.pieces) > 0 ? `${fmtNum(l.pieces, 0)} 件` : '',
    l.weight_kg && Number(l.weight_kg) > 0 ? `${fmtKg(l.weight_kg)} kg` : '',
    l.cbm && Number(l.cbm) > 0 ? `${fmtNum(l.cbm, 4, true)} CBM` : '',
  ].filter(Boolean).join('・');
}

export function routeText(l: Pick<BillingLine, 'origin' | 'destination'>): string {
  return l.origin || l.destination ? `${l.origin || '—'} → ${l.destination || '—'}` : '';
}

/** 傳給客戶的 LINE 文字 */
export function billingText(p: {
  customer: string;
  lines: BillingLine[];
  due: string | null;
  bank?: string | null;
  from?: string | null;
}): string {
  const totals = billingTotals(p.lines);
  const out: string[] = [`${p.customer} 您好：`, `以下是請款明細，共 ${p.lines.length} 筆：`];
  p.lines.forEach((l, i) => {
    const head = [
      l.ship_date ? `${md(l.ship_date)} 出貨` : '',
      l.product_name,
      [DIRECTIONS[l.direction] ?? '', l.transport_mode].filter(Boolean).join('・'),
      cargoBrief(l),
    ].filter(Boolean).join('｜');
    out.push(`${i + 1}. ${head}`);
    const paid = D(l.received).gt(0) ? `（已收 ${fmtMoney(l.received, l.currency)}）` : '';
    out.push(`   ${l.detail.length ? `${l.detail.join('＋')} = ` : ''}${fmtMoney(l.amount, l.currency)}${paid}`);
  });
  out.push('──────');
  for (const t of totals) {
    if (D(t.received).gt(0)) {
      out.push(`合計 ${fmtMoney(t.amount, t.currency)}，已收 ${fmtMoney(t.received, t.currency)}`);
      out.push(`本次請款 ${fmtMoney(t.outstanding, t.currency)}`);
    } else {
      out.push(`請款金額 ${fmtMoney(t.outstanding, t.currency)}`);
    }
  }
  if (totals.length > 1) out.push('（不同幣別分開計算）');
  if (p.due) out.push(`付款期限：${ymdSlash(p.due)}`);
  if (p.bank?.trim()) out.push('', '匯款資訊：', p.bank.trim());
  out.push('', '麻煩您確認，謝謝！');
  if (p.from?.trim()) out.push(p.from.trim());
  return out.join('\n');
}
