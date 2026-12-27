import 'server-only';
import { db } from '../db';
import { D, sum } from '../calc';
import { monthEnd, monthStart } from '../dates';
import { AR_SELECT } from '../domain/accounting';
import { SETTLEMENT_SELECT } from './settlements';

export type CurrencyTotal = { currency: string; n: number; amount: string };
/** 幣別順序：台幣、人民幣、美元 */
const CUR_ORDER = (col: string) => `case ${col} when 'TWD' then 0 when 'CNY' then 1 when 'USD' then 2 else 3 end, ${col}`;

export async function dashboardData(today: string, cost: boolean) {
  const m = today.slice(0, 7);
  const ms = monthStart(m);
  const me = monthEnd(m);
  const [counts, ar, money, byCurrency, costByCurrency, core, unsettled, unpaid] = await Promise.all([
    db.one<any>(
      `select
         (select count(*)::int from inquiries where deleted_at is null and inquiry_date between $1 and $2) as month_inquiries,
         (select count(*)::int from orders o join inquiries i on i.id = o.inquiry_id where o.deleted_at is null and i.status <> 'cancelled' and o.confirmed_date between $1 and $2) as month_deals,
         (select count(*)::int from inquiries where deleted_at is null and status in ('pending_cost', 'costed')) as need_quote,
         (select count(*)::int from inquiries where deleted_at is null and status in ('quoted', 'awaiting_customer')) as awaiting,
         (select count(*)::int from shipments sh join orders o on o.id = sh.order_id join inquiries i on i.id = o.inquiry_id
            where o.deleted_at is null and sh.actual_ship_date is null and i.status not in ('cancelled', 'closed')) as to_ship,
         (select count(*)::int from shipments sh join orders o on o.id = sh.order_id join inquiries i on i.id = o.inquiry_id
            where o.deleted_at is null and sh.actual_ship_date is not null and sh.actual_arrival_date is null and i.status <> 'cancelled') as in_transit,
         (select count(*)::int from shipments sh join orders o on o.id = sh.order_id join inquiries i on i.id = o.inquiry_id
            where o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2) as month_shipped`,
      [ms, me],
    ),
    db.q<any>(
      `select x.status, x.currency, count(*)::int as n, sum(x.outstanding) as outstanding
         from (${AR_SELECT('$1')} and i.status <> 'cancelled') x where x.status <> 'paid' group by x.status, x.currency`,
      [today],
    ),
    // 本月出貨案件的營收與成本（依各自記錄的匯率換算台幣；不同幣別不直接相加）
    db.one<any>(
      `select coalesce(sum(r.amount * r.exchange_rate), 0)::numeric(18,2) as revenue_twd,
              coalesce(sum(p.amount * p.exchange_rate), 0)::numeric(18,2) as cost_twd,
              count(*)::int as n
         from orders o join inquiries i on i.id = o.inquiry_id join shipments sh on sh.order_id = o.id
         left join receivables r on r.order_id = o.id and r.deleted_at is null
         left join payables p on p.order_id = o.id and p.deleted_at is null
        where o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2`,
      [ms, me],
    ),
    // 本月營收依幣別分開（不同幣別不相加；台幣排第一）
    db.q<CurrencyTotal>(
      `select r.currency, count(*)::int as n, sum(r.amount)::numeric(18,2)::text as amount
         from receivables r join orders o on o.id = r.order_id join inquiries i on i.id = o.inquiry_id
         join shipments sh on sh.order_id = o.id
        where r.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2
        group by r.currency order by ${CUR_ORDER('r.currency')}`,
      [ms, me],
    ),
    // 本月成本也依幣別分開（只給看得到成本的人）
    cost ? db.q<CurrencyTotal>(
      `select p.currency, count(*)::int as n, sum(p.amount)::numeric(18,2)::text as amount
         from payables p join orders o on o.id = p.order_id join inquiries i on i.id = o.inquiry_id
         join shipments sh on sh.order_id = o.id
        where p.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled' and sh.actual_ship_date between $1 and $2
        group by p.currency order by ${CUR_ORDER('p.currency')}`,
      [ms, me],
    ) : Promise.resolve([] as CurrencyTotal[]),
    cost ? db.q<any>('select id, name from suppliers where deleted_at is null and is_core order by sort_order, name') : Promise.resolve([]),
    cost ? db.q<any>(
      `select p.supplier_id, p.currency, count(*)::int as n, sum(p.amount) as amount
         from payables p join orders o on o.id = p.order_id join inquiries i on i.id = o.inquiry_id
        where p.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled'
          and not exists (select 1 from settlement_items si where si.payable_id = p.id)
        group by p.supplier_id, p.currency`,
    ) : Promise.resolve([]),
    cost ? db.q<any>(`select supplier_id, currency, sum(unpaid) as unpaid, count(*)::int as n from (${SETTLEMENT_SELECT}) x where pay_status <> 'paid' and x.status = 'locked' group by supplier_id, currency`) : Promise.resolve([]),
  ]);
  /** 依幣別分開加總（不同幣別不相加） */
  const arBy = (statuses: string[]) => {
    const out: { currency: string; n: number; outstanding: string }[] = [];
    for (const r of ar.filter((x) => statuses.includes(x.status))) {
      const e = out.find((x) => x.currency === r.currency);
      if (e) { e.n += r.n; e.outstanding = sum([e.outstanding, r.outstanding]); } else out.push({ currency: r.currency, n: r.n, outstanding: D(r.outstanding).toFixed(2) });
    }
    return { n: out.reduce((s, x) => s + x.n, 0), byCurrency: out };
  };
  const revenue = D(money?.revenue_twd);
  const profit = revenue.sub(D(money?.cost_twd));
  return {
    month: m,
    counts,
    ar: { toBill: arBy(['to_bill']), billedUnpaid: arBy(['billed', 'partial', 'overdue']), overdue: arBy(['overdue']) },
    money: {
      /** 換算台幣（依各筆應收、應付記錄的匯率）：只當參考，主要看分幣別的金額 */
      revenue_twd: revenue.toFixed(2),
      cost_twd: cost ? D(money?.cost_twd).toFixed(2) : null,
      profit_twd: cost ? profit.toFixed(2) : null,
      margin: cost && revenue.gt(0) ? profit.div(revenue).mul(100).toFixed(2) : null,
      n: money?.n ?? 0,
      byCurrency,
      costByCurrency,
    },
    suppliers: core.map((s) => ({
      ...s,
      unsettled: unsettled.filter((u) => u.supplier_id === s.id),
      unpaid: unpaid.filter((u) => u.supplier_id === s.id),
    })),
  };
}
