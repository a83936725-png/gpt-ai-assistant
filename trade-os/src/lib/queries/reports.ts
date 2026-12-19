import 'server-only';
import { db } from '../db';
import { D, sum } from '../calc';
import { daysBetween } from '../dates';
import { DEAL_STATUSES, PAY_STATUS, RECONCILE_STATUS, SETTLEMENT_STATUS } from '../constants';
import { AR_SELECT } from '../domain/accounting';
import { SETTLEMENT_SELECT } from './settlements';
import type { Col } from '../excel';
import { getSettings } from '../settings';
import { cheapestOf, unitTwd, type CostLike } from '../quick-cost';

export interface ReportDef { key: string; label: string; cost: boolean; hint: string }
export const REPORTS: ReportDef[] = [
  { key: 'compare', label: '范范／小小比價', cost: true, hint: '依詢價日期，每月各家報了幾筆、誰比較便宜幾次、平均一公斤多少錢（換算台幣）' },
  { key: 'monthly', label: '月營收／成本／毛利', cost: false, hint: '依實際出貨日統計；台幣金額依每筆記錄的匯率換算，原幣金額分開列示' },
  { key: 'conversion', label: '詢價成交率', cost: false, hint: '依詢價日期統計每月詢價、成交、未成交' },
  { key: 'customers', label: '客戶統計', cost: false, hint: '各客戶詢價數、成交數、出貨營收與未收款' },
  { key: 'aging', label: '應收帳齡', cost: false, hint: '截至今天尚未收清的款項，依逾期天數分組（不同幣別分開）' },
  { key: 'shipments', label: '出貨統計', cost: false, hint: '每月各運輸方式的出貨件數、重量、材積（有實際尺寸用實際，沒有則用預估）' },
  { key: 'suppliers', label: '廠商使用與成本', cost: true, hint: '各廠商的報價次數、被採用（成交）次數、應付金額' },
  { key: 'settlements', label: '廠商結帳統計', cost: true, hint: '各廠商每月結帳單金額、已付、未付與對帳狀態' },
];

export interface ReportResult { columns: Col[]; rows: Record<string, unknown>[]; totals?: Record<string, unknown>[]; note?: string }

const CURS = ['TWD', 'CNY', 'USD'];

export async function runReport(key: string, from: string, to: string, today: string, cost: boolean): Promise<ReportResult> {
  switch (key) {
    case 'compare': {
      if (!cost) return { columns: [], rows: [] };
      const [sups, settings] = await Promise.all([
        db.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name'),
        getSettings(),
      ]);
      const list = await db.q<{ month: string; costs: Record<string, CostLike>; sell_pricing: string; sell_unit_price: string | null; sell_currency: string }>(
        `select to_char(i.inquiry_date, 'YYYY-MM') as month, i.sell_pricing, i.sell_unit_price, i.sell_currency,
            (select coalesce(json_object_agg(x.supplier_id, json_build_object('total', coalesce(x.actual_total, x.estimated_total)::text,
                'currency', x.currency, 'rate', x.exchange_rate::text, 'method', x.pricing_method, 'unit', x.unit_price::text)), '{}'::json)
               from (select distinct on (supplier_id) * from supplier_quotes
                      where inquiry_id = i.id and deleted_at is null and superseded_at is null order by supplier_id, created_at desc) x) as costs
           from inquiries i
          where i.deleted_at is null and i.status <> 'cancelled' and i.inquiry_date between $1 and $2
          order by i.inquiry_date`,
        [from, to],
      );
      const ids = sups.map((x) => x.id);
      const rate = (cur: string) => (cur === 'TWD' ? '1' : (settings.default_rates as Record<string, string | null>)[cur] ?? null);
      const avg = (xs: string[]) => (xs.length ? D(sum(xs, 4)).div(xs.length).toFixed(2) : null);
      const stat = (label: string, rows: typeof list) => {
        const out: Record<string, unknown> = { month: label, n: rows.length };
        let all = 0;
        const gaps: string[] = [];
        const sells: string[] = [];
        sups.forEach((sp, k) => {
          const quoted = rows.filter((r) => r.costs[sp.id]);
          out[`q${k}`] = quoted.length;
          out[`c${k}`] = rows.filter((r) => cheapestOf(r.costs, ids) === sp.id).length;
          out[`kg${k}`] = avg(quoted.map((r) => unitTwd(r.costs[sp.id])).filter((v): v is string => v !== null));
        });
        for (const r of rows) {
          if (ids.every((id) => r.costs[id])) all += 1;
          if (ids.length === 2) {
            const a = unitTwd(r.costs[ids[0]]);
            const b = unitTwd(r.costs[ids[1]]);
            if (a !== null && b !== null) gaps.push(D(b).sub(D(a)).toFixed(4));
          }
          const sr = rate(r.sell_currency);
          if (r.sell_pricing === 'per_kg' && r.sell_unit_price != null && sr) sells.push(D(r.sell_unit_price).mul(D(sr)).toFixed(4));
        }
        out.all = all;
        out.gap = avg(gaps);
        out.sell = avg(sells);
        return out;
      };
      const months = [...new Set(list.map((r) => r.month))];
      return {
        columns: [
          { header: '月份', key: 'month' }, { header: '詢價筆數', key: 'n', type: 'int' },
          ...sups.map((sp, k) => ({ header: `${sp.name} 報價`, key: `q${k}`, type: 'int' as const })),
          { header: sups.length > 2 ? '每家都有報' : '兩家都有報', key: 'all', type: 'int', width: 12 },
          ...sups.map((sp, k) => ({ header: `${sp.name} 比較便宜`, key: `c${k}`, type: 'int' as const, width: 12 })),
          ...sups.map((sp, k) => ({ header: `${sp.name} 平均每公斤（台幣）`, key: `kg${k}`, type: 'num' as const, width: 18 })),
          ...(sups.length === 2 ? [{ header: `${sups[1].name}比${sups[0].name} 每公斤平均差`, key: 'gap', type: 'num' as const, width: 20 }] : []),
          { header: '平均賣價每公斤（台幣）', key: 'sell', type: 'num', width: 18 },
        ],
        rows: months.map((m) => stat(m, list.filter((r) => r.month === m))),
        totals: list.length ? [stat('合計', list)] : [],
        note: '「比較便宜」：兩家都有報價時，換算台幣後比總金額（還沒填貨重時比每公斤單價）。平均每公斤只算「每公斤」計價的報價；人民幣、美元依各筆的匯率換算，賣價依系統設定的預設匯率換算。正數的「每公斤平均差」表示後面那家比較貴。',
      };
    }
    case 'monthly': {
      const rows = await db.q<any>(
        `select to_char(sh.actual_ship_date, 'YYYY-MM') as month, count(*)::int as n,
                sum(r.amount) filter (where r.currency = 'TWD') as rev_TWD,
                sum(r.amount) filter (where r.currency = 'CNY') as rev_CNY,
                sum(r.amount) filter (where r.currency = 'USD') as rev_USD,
                coalesce(sum(r.amount * r.exchange_rate), 0)::numeric(18,2) as revenue_twd,
                coalesce(sum(p.amount * p.exchange_rate), 0)::numeric(18,2) as cost_twd
           from orders o join inquiries i on i.id = o.inquiry_id join shipments sh on sh.order_id = o.id
           left join receivables r on r.order_id = o.id and r.deleted_at is null
           left join payables p on p.order_id = o.id and p.deleted_at is null
          where o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2
          group by 1 order by 1`,
        [from, to],
      );
      const out = rows.map((r) => {
        const profit = D(r.revenue_twd).sub(D(r.cost_twd));
        return { ...r, rev_TWD: r.rev_twd, rev_CNY: r.rev_cny, rev_USD: r.rev_usd, profit_twd: profit.toFixed(2), margin: D(r.revenue_twd).gt(0) ? profit.div(D(r.revenue_twd)).toFixed(4) : null };
      });
      const tr = sum(out.map((r) => r.revenue_twd));
      const tc = sum(out.map((r) => r.cost_twd));
      const tp = D(tr).sub(D(tc));
      return {
        columns: [
          { header: '月份', key: 'month' }, { header: '出貨件數', key: 'n', type: 'int' },
          { header: '營收 TWD（原幣）', key: 'rev_TWD', type: 'money', width: 16 }, { header: '營收 CNY（原幣）', key: 'rev_CNY', type: 'money', width: 16 },
          { header: '營收 USD（原幣）', key: 'rev_USD', type: 'money', width: 16 }, { header: '營收（換算台幣）', key: 'revenue_twd', type: 'money', width: 16 },
          ...(cost ? [
            { header: '成本（換算台幣）', key: 'cost_twd', type: 'money' as const, width: 16 }, { header: '毛利（台幣）', key: 'profit_twd', type: 'money' as const, width: 16 },
            { header: '毛利率', key: 'margin', type: 'pct' as const },
          ] : []),
        ],
        rows: out,
        totals: [{
          month: '合計', n: out.reduce((s, r) => s + r.n, 0), rev_TWD: sum(out.map((r) => r.rev_TWD)), rev_CNY: sum(out.map((r) => r.rev_CNY)), rev_USD: sum(out.map((r) => r.rev_USD)),
          revenue_twd: tr, cost_twd: tc, profit_twd: tp.toFixed(2), margin: D(tr).gt(0) ? tp.div(D(tr)).toFixed(4) : null,
        }],
        note: '成本採用應付帳款（已含實際運費與額外費用）；結帳單上的金額調整不分攤到個別月份。',
      };
    }
    case 'conversion': {
      const rows = await db.q<any>(
        `select to_char(inquiry_date, 'YYYY-MM') as month, count(*)::int as total,
                count(*) filter (where status = any($3))::int as won,
                count(*) filter (where status = 'lost')::int as lost,
                count(*) filter (where status = 'cancelled')::int as cancelled,
                count(*) filter (where status in ('pending_cost', 'costed', 'quoted', 'awaiting_customer'))::int as open
           from inquiries where deleted_at is null and inquiry_date between $1 and $2 group by 1 order by 1`,
        [from, to, DEAL_STATUSES],
      );
      const withRate = (r: any) => ({ ...r, rate: r.total ? (r.won / r.total).toFixed(4) : null, decided: r.won + r.lost ? (r.won / (r.won + r.lost)).toFixed(4) : null });
      const t = rows.reduce((a, r) => ({ total: a.total + r.total, won: a.won + r.won, lost: a.lost + r.lost, cancelled: a.cancelled + r.cancelled, open: a.open + r.open }), { total: 0, won: 0, lost: 0, cancelled: 0, open: 0 });
      return {
        columns: [
          { header: '月份', key: 'month' }, { header: '詢價數', key: 'total', type: 'int' }, { header: '已成交', key: 'won', type: 'int' },
          { header: '未成交', key: 'lost', type: 'int' }, { header: '已取消', key: 'cancelled', type: 'int' }, { header: '進行中', key: 'open', type: 'int' },
          { header: '成交率（成交÷詢價）', key: 'rate', type: 'pct', width: 18 }, { header: '已決定案件成交率', key: 'decided', type: 'pct', width: 18 },
        ],
        rows: rows.map(withRate),
        totals: [{ month: '合計', ...withRate(t) }],
      };
    }
    case 'customers': {
      const [inq, rev, out, custs] = await Promise.all([
        db.q<any>(`select customer_id, count(*)::int as inquiries, count(*) filter (where status = any($3))::int as won, count(*) filter (where status = 'lost')::int as lost
            from inquiries where deleted_at is null and inquiry_date between $1 and $2 group by customer_id`, [from, to, DEAL_STATUSES]),
        db.q<any>(`select r.customer_id, r.currency, sum(r.amount) as amount, sum(r.amount * r.exchange_rate)::numeric(18,2) as twd
            from receivables r join orders o on o.id = r.order_id join inquiries i on i.id = o.inquiry_id join shipments sh on sh.order_id = o.id
           where r.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2 group by r.customer_id, r.currency`, [from, to]),
        db.q<any>(`select x.customer_id, x.currency, sum(x.outstanding) as outstanding from (${AR_SELECT('$1')} and i.status <> 'cancelled') x where x.status <> 'paid' group by x.customer_id, x.currency`, [today]),
        db.q<any>('select id, name from customers where deleted_at is null order by name'),
      ]);
      const rows = custs.map((c) => {
        const i = inq.find((x) => x.customer_id === c.id);
        const row: Record<string, unknown> = { name: c.name, inquiries: i?.inquiries ?? 0, won: i?.won ?? 0, lost: i?.lost ?? 0, rate: i?.inquiries ? (i.won / i.inquiries).toFixed(4) : null };
        const rv = rev.filter((x) => x.customer_id === c.id);
        for (const cur of CURS) {
          row[`rev_${cur}`] = rv.find((x) => x.currency === cur)?.amount ?? null;
          row[`out_${cur}`] = out.find((x) => x.customer_id === c.id && x.currency === cur)?.outstanding ?? null;
        }
        row.revenue_twd = sum(rv.map((x) => x.twd));
        return row;
      }).filter((r) => (r.inquiries as number) > 0 || D(r.revenue_twd as string).gt(0) || CURS.some((c) => r[`out_${c}`]))
        .sort((a, b) => D(b.revenue_twd as string).cmp(D(a.revenue_twd as string)) || (b.inquiries as number) - (a.inquiries as number));
      return {
        columns: [
          { header: '客戶', key: 'name', width: 20 }, { header: '詢價數', key: 'inquiries', type: 'int' }, { header: '成交', key: 'won', type: 'int' },
          { header: '未成交', key: 'lost', type: 'int' }, { header: '成交率', key: 'rate', type: 'pct' },
          ...CURS.map((c) => ({ header: `出貨營收 ${c}`, key: `rev_${c}`, type: 'money' as const, width: 15 })),
          { header: '營收（換算台幣）', key: 'revenue_twd', type: 'money', width: 16 },
          ...CURS.map((c) => ({ header: `目前未收 ${c}`, key: `out_${c}`, type: 'money' as const, width: 15 })),
        ],
        rows,
        totals: [{
          name: '合計', inquiries: rows.reduce((s, r) => s + (r.inquiries as number), 0), won: rows.reduce((s, r) => s + (r.won as number), 0), lost: rows.reduce((s, r) => s + (r.lost as number), 0),
          ...Object.fromEntries(CURS.flatMap((c) => [[`rev_${c}`, sum(rows.map((r) => r[`rev_${c}`] as string))], [`out_${c}`, sum(rows.map((r) => r[`out_${c}`] as string))]])),
          revenue_twd: sum(rows.map((r) => r.revenue_twd as string)),
        }],
        note: '詢價數依詢價日期；營收依實際出貨日期；未收款為截至今天的金額。',
      };
    }
    case 'aging': {
      const list = await db.q<any>(`select * from (${AR_SELECT('$1')} and i.status <> 'cancelled') x where x.status <> 'paid' and (x.actual_ship_date between $2 and $3) order by x.customer_name`, [today, from, to]);
      const bucket = (r: any) => {
        if (!r.billed_date) return 'unbilled';
        if (!r.due_date || r.due_date >= today) return 'not_due';
        const d = daysBetween(r.due_date, today);
        return d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : 'd90p';
      };
      const map = new Map<string, Record<string, any>>();
      for (const r of list) {
        const k = `${r.customer_id}|${r.currency}`;
        const row = map.get(k) ?? { name: r.customer_name, currency: r.currency, unbilled: null, not_due: null, d30: null, d60: null, d90: null, d90p: null, total: null, n: 0 };
        const b = bucket(r);
        row[b] = sum([row[b], r.outstanding]);
        row.total = sum([row.total, r.outstanding]);
        row.n += 1;
        map.set(k, row);
      }
      const rows = [...map.values()];
      const keys = ['unbilled', 'not_due', 'd30', 'd60', 'd90', 'd90p', 'total'];
      return {
        columns: [
          { header: '客戶', key: 'name', width: 20 }, { header: '幣別', key: 'currency' }, { header: '筆數', key: 'n', type: 'int' },
          { header: '尚未請款', key: 'unbilled', type: 'money', width: 14 }, { header: '未到期', key: 'not_due', type: 'money', width: 14 },
          { header: '逾期 1–30 天', key: 'd30', type: 'money', width: 14 }, { header: '逾期 31–60 天', key: 'd60', type: 'money', width: 14 },
          { header: '逾期 61–90 天', key: 'd90', type: 'money', width: 14 }, { header: '逾期 90 天以上', key: 'd90p', type: 'money', width: 14 },
          { header: '未收合計', key: 'total', type: 'money', width: 14 },
        ],
        rows,
        totals: CURS.filter((c) => rows.some((r) => r.currency === c)).map((c) => ({
          name: `${c} 合計`, currency: c, n: rows.filter((r) => r.currency === c).reduce((s, r) => s + r.n, 0),
          ...Object.fromEntries(keys.map((k) => [k, sum(rows.filter((r) => r.currency === c).map((r) => r[k]))])),
        })),
        note: `以今天（${today}）為基準；日期篩選套用在出貨日。`,
      };
    }
    case 'shipments': {
      const rows = await db.q<any>(
        `select to_char(sh.actual_ship_date, 'YYYY-MM') as month, i.transport_mode, count(*)::int as n,
                sum(coalesce(si.q, ci.q, i.bulk_pieces))::int as pieces, sum(coalesce(si.w, ci.w, i.bulk_weight_kg)) as weight, sum(coalesce(si.c, ci.c, i.bulk_cbm)) as cbm
           from orders o join inquiries i on i.id = o.inquiry_id join shipments sh on sh.order_id = o.id
           left join lateral (select sum(quantity) as q, sum(total_weight_kg) as w, sum(total_cbm) as c, count(*) as k from shipment_items where shipment_id = sh.id) si on si.k > 0
           left join lateral (select sum(quantity) as q, sum(total_weight_kg) as w, sum(total_cbm) as c from cargo_items where inquiry_id = i.id) ci on true
          where o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2
          group by 1, 2 order by 1, 2`,
        [from, to],
      );
      return {
        columns: [
          { header: '月份', key: 'month' }, { header: '運輸方式', key: 'transport_mode' }, { header: '出貨案件', key: 'n', type: 'int' },
          { header: '件數', key: 'pieces', type: 'int' }, { header: '重量 KG', key: 'weight', type: 'kg', width: 14 }, { header: '材積 CBM', key: 'cbm', type: 'cbm', width: 14 },
        ],
        rows,
        totals: [{ month: '合計', n: rows.reduce((s, r) => s + r.n, 0), pieces: rows.reduce((s, r) => s + (r.pieces ?? 0), 0), weight: sum(rows.map((r) => r.weight), 3), cbm: sum(rows.map((r) => r.cbm), 6) }],
      };
    }
    case 'suppliers': {
      if (!cost) return { columns: [], rows: [] };
      const [sups, quotes, orders, pay] = await Promise.all([
        db.q<any>('select id, name, is_core from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
        db.q<any>(`select supplier_id, count(distinct inquiry_id)::int as inquiries, count(*)::int as quotes from supplier_quotes
            where deleted_at is null and quote_date between $1 and $2 group by supplier_id`, [from, to]),
        db.q<any>(`select o.supplier_id, count(*)::int as n from orders o join inquiries i on i.id = o.inquiry_id
            where o.deleted_at is null and i.status <> 'cancelled' and o.confirmed_date between $1 and $2 group by o.supplier_id`, [from, to]),
        db.q<any>(`select p.supplier_id, p.currency, sum(p.amount) as amount, sum(p.amount * p.exchange_rate)::numeric(18,2) as twd
            from payables p join orders o on o.id = p.order_id join inquiries i on i.id = o.inquiry_id join shipments sh on sh.order_id = o.id
           where p.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2 group by p.supplier_id, p.currency`, [from, to]),
      ]);
      const rows = sups.map((s) => {
        const q = quotes.find((x) => x.supplier_id === s.id);
        const o = orders.find((x) => x.supplier_id === s.id);
        const p = pay.filter((x) => x.supplier_id === s.id);
        return {
          name: s.name, inquiries: q?.inquiries ?? 0, quotes: q?.quotes ?? 0, orders: o?.n ?? 0,
          rate: q?.inquiries ? ((o?.n ?? 0) / q.inquiries).toFixed(4) : null,
          ...Object.fromEntries(CURS.map((c) => [`ap_${c}`, p.find((x) => x.currency === c)?.amount ?? null])),
          ap_twd: sum(p.map((x) => x.twd)),
        };
      }).filter((r) => r.inquiries || r.orders || D(r.ap_twd).gt(0));
      return {
        columns: [
          { header: '廠商', key: 'name', width: 14 }, { header: '詢價案件數', key: 'inquiries', type: 'int' }, { header: '成本報價筆數（含修改）', key: 'quotes', type: 'int', width: 20 },
          { header: '被採用（成交）', key: 'orders', type: 'int' }, { header: '採用率', key: 'rate', type: 'pct' },
          ...CURS.map((c) => ({ header: `應付 ${c}`, key: `ap_${c}`, type: 'money' as const, width: 14 })),
          { header: '應付（換算台幣）', key: 'ap_twd', type: 'money', width: 16 },
        ],
        rows,
        note: '詢價／報價依廠商報價日期；成交依成交日期；應付依實際出貨日期。',
      };
    }
    case 'settlements': {
      if (!cost) return { columns: [], rows: [] };
      const list = await db.q<any>(`select * from (${SETTLEMENT_SELECT}) x where x.period between $1 and $2 order by x.period, x.supplier_name, x.currency`, [from.slice(0, 7), to.slice(0, 7)]);
      return {
        columns: [
          { header: '結帳單號', key: 'settlement_no', width: 18 }, { header: '廠商', key: 'supplier_name', width: 14 }, { header: '月份', key: 'period' },
          { header: '期間', key: 'range', width: 24 }, { header: '幣別', key: 'currency' }, { header: '筆數', key: 'item_count', type: 'int' },
          { header: '明細合計', key: 'items_total', type: 'money', width: 14 }, { header: '調整', key: 'adjustment_total', type: 'money' },
          { header: '應付總額', key: 'total_amount', type: 'money', width: 14 }, { header: '已付', key: 'paid', type: 'money', width: 14 },
          { header: '未付', key: 'unpaid', type: 'money', width: 14 }, { header: '對帳', key: 'reconcile' }, { header: '結帳', key: 'st' }, { header: '付款', key: 'pay' },
        ],
        rows: list.map((s) => ({
          ...s, range: `${s.period_start} ~ ${s.period_end}`, reconcile: RECONCILE_STATUS[s.reconcile_status]?.label, st: SETTLEMENT_STATUS[s.status]?.label, pay: PAY_STATUS[s.pay_status]?.label,
        })),
        totals: CURS.filter((c) => list.some((s) => s.currency === c)).map((c) => {
          const l = list.filter((s) => s.currency === c);
          return { settlement_no: `${c} 合計`, currency: c, item_count: l.reduce((n, s) => n + s.item_count, 0), items_total: sum(l.map((s) => s.items_total)), adjustment_total: sum(l.map((s) => s.adjustment_total)), total_amount: sum(l.map((s) => s.total_amount)), paid: sum(l.map((s) => s.paid)), unpaid: sum(l.map((s) => s.unpaid)) };
        }),
      };
    }
    default:
      return { columns: [], rows: [] };
  }
}
