import Link from 'next/link';
import type { ReactNode } from 'react';
import { DIRECTIONS, PRICING_METHODS, SETTLEMENT_BASIS } from '@/lib/constants';
import { fmtCbm, fmtKg, fmtMoney, fmtNum } from '@/lib/format';
import { D } from '@/lib/calc';

type Detail = NonNullable<Awaited<ReturnType<typeof import('@/lib/queries/settlements').settlementDetail>>>;

/** 結帳單明細表（頁面與列印共用）。actions：每列最後一欄（例如「移除」按鈕） */
export function SettlementTable({ d, links = true, actions, compact = false }: { d: Detail; links?: boolean; actions?: (itemId: string) => ReactNode; compact?: boolean }) {
  const { s, lines, totals } = d;
  const cur = s.currency;
  return (
    <div className={compact ? '' : 'overflow-x-auto'}>
      <table className={compact ? 'tbl tbl-compact' : 'tbl text-[13px]'}>
        <thead>
          <tr>
            <th>#</th><th>出貨日期</th><th>案件編號</th><th>客戶</th><th>品名</th><th>進出口／運輸</th><th>尺寸 (cm)</th>
            <th className="num">件數</th><th className="num">重量 KG</th><th className="num">材積 CBM</th><th>計價方式</th><th className="num">單價</th>
            <th className="num">運費</th><th className="num">額外費用</th><th className="num">調整</th><th className="num">金額</th><th className="num">已付</th><th className="num">未付</th>
            {actions && <th className="no-print" />}
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const sn = l.snapshot ?? {};
            return (
              <tr key={l.id}>
                <td>{i + 1}</td>
                <td className="whitespace-nowrap">{sn.ship_date ?? '—'}{s.basis !== 'ship_date' && sn.basis_date && <div className="text-[11px] text-slate-400">{SETTLEMENT_BASIS[s.basis]} {sn.basis_date}</div>}</td>
                <td className="whitespace-nowrap">{links ? <Link className="link" href={`/orders/${l.order_id}`}>{sn.order_no}</Link> : sn.order_no}</td>
                <td className={compact ? '' : 'min-w-24'}>{sn.customer_name}</td>
                <td className={compact ? 'max-w-32' : 'min-w-28 max-w-48'}>{sn.product_name}</td>
                <td className="whitespace-nowrap">{[DIRECTIONS[sn.direction], sn.transport_mode].filter(Boolean).join('・') || '—'}</td>
                <td className={compact ? 'max-w-32' : 'min-w-28 max-w-40 text-xs'}>{sn.dims || '—'}{sn.actual_source === 'estimated' && <div className="text-[11px] text-amber-700">（預估尺寸）</div>}</td>
                <td className="num">{sn.pieces ?? '—'}</td>
                <td className="num">{fmtKg(sn.weight_kg)}</td>
                <td className="num">{fmtCbm(sn.cbm)}</td>
                <td className="whitespace-nowrap">{PRICING_METHODS[sn.pricing_method] ?? '—'}</td>
                <td className="num">{sn.unit_price ? fmtNum(sn.unit_price, 2) : '—'}</td>
                <td className="num">{fmtNum(l.freight_amount, 2)}</td>
                <td className="num">{D(l.extra_amount).isZero() ? '—' : fmtNum(l.extra_amount, 2)}</td>
                <td className="num">{l.adj ? fmtNum(l.adj, 2) : '—'}</td>
                <td className="num font-medium">{fmtNum(l.line_total, 2)}</td>
                <td className="num text-green-700">{fmtNum(l.paid, 2)}</td>
                <td className="num">{fmtNum(l.unpaid, 2)}</td>
                {actions && <td className="no-print">{actions(l.id)}</td>}
              </tr>
            );
          })}
        </tbody>
        <tfoot className="bg-slate-50 font-semibold">
          <tr>
            <td colSpan={7}>合計（{lines.length} 筆）</td>
            <td className="num">{totals.pieces}</td>
            <td className="num">{fmtKg(totals.weight)}</td>
            <td className="num">{fmtCbm(totals.cbm)}</td>
            <td colSpan={2} />
            <td className="num">{fmtNum(totals.freight, 2)}</td>
            <td className="num">{fmtNum(totals.extra, 2)}</td>
            <td />
            <td className="num">{fmtNum(totals.items, 2)}</td>
            <td colSpan={actions ? 3 : 2} />
          </tr>
        </tfoot>
      </table>
      <div className="mt-3 ml-auto max-w-sm space-y-1 px-2 text-sm">
        <div className="flex justify-between"><span>明細合計</span><span>{fmtMoney(totals.items, cur)}</span></div>
        <div className="flex justify-between"><span>金額調整</span><span>{fmtMoney(totals.adjustments, cur)}</span></div>
        <div className="flex justify-between border-t border-slate-200 pt-1 text-base font-bold"><span>本期應付總額</span><span>{fmtMoney(totals.total, cur)}</span></div>
        <div className="flex justify-between text-green-700"><span>已付金額</span><span>{fmtMoney(s.paid, cur)}</span></div>
        <div className="flex justify-between font-semibold text-orange-700"><span>未付金額</span><span>{fmtMoney(s.unpaid, cur)}</span></div>
      </div>
    </div>
  );
}
