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
