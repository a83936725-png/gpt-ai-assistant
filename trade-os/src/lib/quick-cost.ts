/** 快速報價表：范范、小小價格比較（換算台幣後比較，只是標示，不會自動選廠商） */
import { D } from './calc';

/** method：per_kg＝一公斤多少錢（unit 是單價），fixed＝整筆 */
export interface CostLike { total: string; currency: string; rate: string; method?: string; unit?: string | null }

const CUR: Record<string, string> = { TWD: 'NT$', CNY: 'RMB ', USD: 'US$' };

/** 千分位；whole＝小數全是 0 才拿掉（金額用），否則去掉尾巴的 0 */
function grouped(v: string | number, dp: number, whole = false) {
  const [i, f] = D(v).toFixed(dp).split('.');
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = whole ? (/^0*$/.test(f ?? '') ? '' : f) : (f ?? '').replace(/0+$/, '');
  return frac ? `${int}.${frac}` : int;
}

/** NT$27,500／RMB 3,200.5／US$120 */
export function money(v: string | number | null | undefined, currency: string, dp = 2): string {
  if (v === null || v === undefined || v === '') return '';
  return `${CUR[currency] ?? `${currency} `}${grouped(v, currency === 'TWD' ? 0 : dp, true)}`;
}

/** NT$55/kg（單價保留到小數 4 位，不補零） */
export function perKg(v: string | number | null | undefined, currency: string): string {
  if (v === null || v === undefined || v === '') return '';
  return `${CUR[currency] ?? `${currency} `}${grouped(v, 4)}/kg`;
}

/** 數字顯示（去掉多餘的 0） */
export function num(v: string | number | null | undefined, dp = 3): string {
  if (v === null || v === undefined || v === '') return '';
  return grouped(v, dp);
}

/** 換算台幣的每公斤單價（不是每公斤的回傳 null） */
export function unitTwd(c: CostLike | null | undefined): string | null {
  if (!c || c.method !== 'per_kg' || c.unit == null || c.unit === '') return null;
  const rate = c.currency === 'TWD' ? '1' : c.rate;
  if (!rate || !D(rate).gt(0)) return null;
  return D(c.unit).mul(D(rate)).toFixed(4);
}

export function toTwdAmount(c: CostLike | null | undefined): string | null {
  if (!c || c.total === '' || c.total == null) return null;
  const rate = c.currency === 'TWD' ? '1' : c.rate;
  if (!rate || !D(rate).gt(0)) return null;
  return D(c.total).mul(D(rate)).toFixed(2);
}

/**
 * 兩家以上都有價格時，回傳最便宜那家的 id；一樣便宜、只有一家報價、或比不出來時回傳 null。
 * 先比換算台幣後的總金額；還沒填貨重（總金額是 0）時，兩家都是每公斤單價就比每公斤單價。
 */
export function cheapestOf(costs: Record<string, CostLike | null | undefined>, ids: string[]): string | null {
  const quoted = ids.map((id) => ({ id, c: costs[id] })).filter((x): x is { id: string; c: CostLike } => !!x.c && x.c.total !== '' && x.c.total != null);
  if (quoted.length < 2) return null;
  let list = quoted.map((x) => ({ id: x.id, v: toTwdAmount(x.c) }));
  if (list.some((x) => x.v === null || !D(x.v).gt(0))) {
    list = quoted.map((x) => ({ id: x.id, v: unitTwd(x.c) }));
    if (list.some((x) => x.v === null)) return null;
  }
  const ok = list as { id: string; v: string }[];
  ok.sort((a, b) => D(a.v).cmp(D(b.v)));
  return D(ok[0].v).eq(D(ok[1].v)) ? null : ok[0].id;
}

/** 快速報價表的一列（篩選、統計用的欄位） */
export interface QuickRowLike {
  costs: Record<string, CostLike> | null;
  quoted: string[];
  sell_price: string | null;
  sell_unit_price?: string | null;
  quote_total: string | null;
  created_by?: string | null;
}

/** 還有廠商沒報價（沒有成本權限時看「有沒有報價」） */
export function missingPrice(r: QuickRowLike, ids: string[], showCost: boolean) {
  return ids.some((id) => (showCost ? !r.costs?.[id] : !r.quoted.includes(id)));
}

/** 還沒填賣價（也沒有正式報價單金額） */
export function missingSell(r: QuickRowLike) {
  return r.sell_price == null && r.sell_unit_price == null && r.quote_total == null;
}

/** 本月統計：幾筆、還缺廠商價格、還沒填賣價、各家比較便宜幾筆（只有可看成本的人才算便宜） */
export function quickCounts(rows: QuickRowLike[], ids: string[], showCost: boolean) {
  const cheaper: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  let missing = 0;
  let noSell = 0;
  for (const r of rows) {
    if (missingPrice(r, ids, showCost)) missing += 1;
    if (missingSell(r)) noSell += 1;
    const best = showCost && r.costs ? cheapestOf(r.costs, ids) : null;
    if (best) cheaper[best] += 1;
  }
  return { total: rows.length, missing, noSell, cheaper };
}

/** 長寬高尺寸（公分）× 件數 */
export interface Dim { l: string | number | null; w: string | number | null; h: string | number | null; qty: string | number | null }

const okNum = (v: unknown) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) > 0;

/** 尺寸算材積：Σ 長×寬×高×件數 ÷ 1,000,000（CBM，6 位小數）；沒填完整的那行不算 */
export function dimsTotals(dims: Dim[] | null | undefined): { cbm: string; pieces: number } | null {
  const ok = (dims ?? []).filter((d) => okNum(d.l) && okNum(d.w) && okNum(d.h) && okNum(d.qty));
  if (!ok.length) return null;
  let cbm = D(0);
  let pieces = 0;
  for (const d of ok) {
    cbm = cbm.add(D(d.l as string).mul(D(d.w as string)).mul(D(d.h as string)).mul(D(d.qty as string)).div(1_000_000));
    pieces += Number(d.qty);
  }
  return { cbm: cbm.toFixed(6), pieces };
}

const n0 = (v: string | number | null) => String(Number(v));

/** 「60×40×50 cm ×12、80×60×40 cm ×2」 */
export function dimsText(dims: Dim[] | null | undefined): string {
  return (dims ?? []).filter((d) => okNum(d.l) && okNum(d.w) && okNum(d.h)).map((d) => `${n0(d.l)}×${n0(d.w)}×${n0(d.h)} cm${okNum(d.qty) ? ` ×${n0(d.qty)}` : ''}`).join('、');
}

/** 賣價和廠商成本的價差（都換算台幣）：每公斤差多少、整筆差多少、毛利率 */
export function priceGap(
  sell: { method: 'per_kg' | 'fixed'; unit: string | null; total: string | null; currency: string; rate: string | null },
  cost: CostLike,
) {
  const sRate = sell.currency === 'TWD' ? '1' : sell.rate;
  if (!sRate || !D(sRate).gt(0)) return null;
  const cUnit = unitTwd(cost);
  const perKgGap = sell.method === 'per_kg' && sell.unit && cUnit !== null ? D(sell.unit).mul(D(sRate)).sub(D(cUnit)).toFixed(4) : null;
  const sTotal = sell.total != null && sell.total !== '' ? D(sell.total).mul(D(sRate)) : null;
  const cTotal = toTwdAmount(cost);
  const totalGap = sTotal && sTotal.gt(0) && cTotal !== null && D(cTotal).gt(0) ? sTotal.sub(D(cTotal)).toFixed(2) : null;
  const margin = totalGap !== null && sTotal ? D(totalGap).div(sTotal).mul(100).toFixed(1) : null;
  if (perKgGap === null && totalGap === null) return null;
  return { perKg: perKgGap, total: totalGap, margin };
}

/** 傳給客戶的 LINE 文字需要的欄位（不含任何廠商、成本） */
export interface LineQuoteInput {
  customer_name: string;
  product_name: string;
  direction: 'import' | 'export';
  transport_mode: string;
  dims: Dim[] | null;
  weight_kg: string | null;
  cbm: string | null;
  pieces: number | null;
  charge_kg: string | null;
  /** 用材積重計費（材積重比實重大）；只是進位到 1 公斤的不算 */
  charge_by_volume?: boolean;
  sell_pricing: 'per_kg' | 'fixed';
  sell_unit_price: string | null;
  sell_price: string | null;
  sell_currency: string;
  pickup_date: string | null;
  eta_date: string | null;
  validity_days: number;
}

const mdText = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');

/** 一鍵複製給客戶的 LINE 報價文字：只有賣價，絕對不放廠商名稱和成本 */
export function lineQuoteText(r: LineQuoteInput): string {
  const lines: string[] = [];
  lines.push(`${r.customer_name} 您好，報價如下：`);
  lines.push(`品名：${r.product_name}`);
  lines.push(`${r.direction === 'import' ? '進口' : '出口'}・${r.transport_mode}`);
  const dims = dimsText(r.dims);
  if (dims) lines.push(`尺寸：${dims}`);
  const cargo: string[] = [];
  if (r.weight_kg && D(r.weight_kg).gt(0)) cargo.push(`貨重 ${num(r.weight_kg)} kg`);
  if (r.cbm && D(r.cbm).gt(0)) cargo.push(`材積 ${num(r.cbm, 4)} CBM`);
  if (cargo.length || r.pieces) lines.push(`${cargo.join('／')}${r.pieces ? `${cargo.length ? '（' : ''}共 ${r.pieces} 件${cargo.length ? '）' : ''}` : ''}`);
  if (r.sell_pricing === 'per_kg' && r.sell_unit_price) {
    lines.push(`運費：${perKg(r.sell_unit_price, r.sell_currency)}`);
    if (r.charge_kg && D(r.charge_kg).gt(0)) {
      const byVol = r.charge_by_volume ?? (r.weight_kg != null && !D(r.charge_kg).eq(D(r.weight_kg)));
      lines.push(`計費重量 ${num(r.charge_kg)} kg${byVol ? '（依材積計）' : ''}，合計約 ${money(D(r.sell_unit_price).mul(D(r.charge_kg)).toFixed(2), r.sell_currency)}`);
    }
  } else if (r.sell_price) {
    lines.push(`運費：${money(r.sell_price, r.sell_currency)}（整筆）`);
  } else {
    lines.push('運費：（還沒填賣價）');
  }
  const when = [r.pickup_date && `提貨 ${mdText(r.pickup_date)}`, r.eta_date && `預計到貨 ${mdText(r.eta_date)}`].filter(Boolean);
  if (when.length) lines.push(when.join('・'));
  if (r.validity_days > 0) lines.push(`報價 ${r.validity_days} 天內有效，謝謝！`);
  else lines.push('謝謝！');
  return lines.join('\n');
}

/** 價差提醒的設定（系統設定 → 一般設定 → 價差提醒） */
export interface MarginAlert { enabled: boolean; min_per_kg: string | null; min_percent: string | null }

/**
 * 價差太低嗎？每公斤多不到 min_per_kg 台幣、或毛利率低於 min_percent% 就回傳原因（給畫面顯示）；夠的話回傳 null。
 * 賠錢（價差是負的）也算。
 */
export function lowGap(g: ReturnType<typeof priceGap>, a: MarginAlert | null | undefined): string | null {
  if (!g || !a?.enabled) return null;
  const why: string[] = [];
  if (a.min_per_kg && g.perKg !== null && D(g.perKg).lt(D(a.min_per_kg))) {
    const neg = D(g.perKg).lt(0);
    why.push(`每公斤${neg ? '賠' : '只多'} ${perKg(D(g.perKg).abs().toFixed(4), 'TWD')}（設定至少多 ${perKg(a.min_per_kg, 'TWD')}）`);
  }
  if (a.min_percent && g.margin !== null && D(g.margin).lt(D(a.min_percent))) why.push(`毛利率 ${g.margin}%（設定至少 ${D(a.min_percent).toString()}%）`);
  return why.length ? why.join('、') : null;
}
