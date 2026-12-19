/** 快速報價表：范范、小小價格比較（換算台幣後比較，只是標示，不會自動選廠商） */
import { D } from './calc';

export interface CostLike { total: string; currency: string; rate: string }

export function toTwdAmount(c: CostLike | null | undefined): string | null {
  if (!c || c.total === '' || c.total == null) return null;
  const rate = c.currency === 'TWD' ? '1' : c.rate;
  if (!rate || !D(rate).gt(0)) return null;
  return D(c.total).mul(D(rate)).toFixed(2);
}

/** 兩家以上都有價格時，回傳最便宜那家的 id；一樣便宜或只有一家報價時回傳 null */
export function cheapestOf(costs: Record<string, CostLike | null | undefined>, ids: string[]): string | null {
  const list = ids.map((id) => ({ id, twd: toTwdAmount(costs[id]) })).filter((x): x is { id: string; twd: string } => x.twd !== null);
  if (list.length < 2) return null;
  list.sort((a, b) => D(a.twd).cmp(D(b.twd)));
  return D(list[0].twd).eq(D(list[1].twd)) ? null : list[0].id;
}

/** 快速報價表的一列（篩選、統計用的欄位） */
export interface QuickRowLike {
  costs: Record<string, CostLike> | null;
  quoted: string[];
  sell_price: string | null;
  quote_total: string | null;
}

/** 還有廠商沒報價（沒有成本權限時看「有沒有報價」） */
export function missingPrice(r: QuickRowLike, ids: string[], showCost: boolean) {
  return ids.some((id) => (showCost ? !r.costs?.[id] : !r.quoted.includes(id)));
}

/** 還沒填賣價（也沒有正式報價單金額） */
export function missingSell(r: QuickRowLike) {
  return r.sell_price == null && r.quote_total == null;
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
