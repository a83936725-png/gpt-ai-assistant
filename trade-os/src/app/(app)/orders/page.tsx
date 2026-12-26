import Link from 'next/link';
import { Download } from 'lucide-react';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { AR_STATUS, DEAL_STATUSES, DIRECTIONS, INQUIRY_STATUS } from '@/lib/constants';
import { fmtMoney, fmtPct } from '@/lib/format';
import { listOrders } from '@/lib/queries/orders';
import {
  Card, Empty, FilterBar, FilterInput, FilterSelect, MobileCard, MobileList, PageHeader, Pager, QuickTabs, StatusBadge, TableWrap, btnClass,
} from '@/components/ui';

export const metadata = { title: '成交案件' };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const cost = canViewCost(user);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const [{ rows, total }, suppliers] = await Promise.all([
    listOrders(sp, today(), 50, (page - 1) * 50),
    db.q<any>('select id, name from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
  ]);
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'page') as [string, string][]).toString();
  return (
    <>
      <PageHeader
        title="成交案件"
        sub={`共 ${total} 件。成交後在案件頁填寫出貨資料；填寫實際出貨日才會產生請款與結帳。`}
        actions={<a className={btnClass('secondary')} href={`/api/export/orders?${qs}`}><Download size={15} />匯出 Excel</a>}
      />
      <QuickTabs param="status" value={sp.status} params={sp} label="狀態"
        options={[['open', '進行中'], ...[...DEAL_STATUSES, 'cancelled'].map((s) => [s, INQUIRY_STATUS[s].label] as [string, string])]} />
      <FilterBar>
        <FilterInput name="q" label="關鍵字" value={sp.q} placeholder="案件／詢價編號、客戶、品名、單號" />
        <FilterSelect name="supplier" label="合作廠商" value={sp.supplier} options={suppliers.map((s) => [s.id, s.name])} />
        <FilterSelect name="ar" label="請款狀態" value={sp.ar} options={Object.entries(AR_STATUS).map(([k, v]) => [k, v.label])} />
        <FilterInput name="from" label="成交日從" type="date" value={sp.from} />
        <FilterInput name="to" label="成交日到" type="date" value={sp.to} />
        {sp.status && <input type="hidden" name="status" value={sp.status} />}
      </FilterBar>
      <Card>
        <MobileList>
          {rows.map((o) => (
            <MobileCard key={o.id} href={`/orders/${o.id}`} title={o.order_no} badge={<StatusBadge map={INQUIRY_STATUS} value={o.status} />}
              sub={`${o.customer_name}｜${o.product_name}・${DIRECTIONS[o.direction]}・${o.transport_mode}`}
              fields={[
                ['報價金額', <b key="m">{fmtMoney(o.actual_sales_amount ?? o.sales_amount, o.sales_currency)}</b>],
                ...(cost ? [['預估毛利', o.est_profit ? `${fmtMoney(o.est_profit, o.sales_currency)}（${fmtPct(o.est_margin)}）` : '—'] as [string, string]] : []),
                ['出貨', o.actual_ship_date ? `已出貨 ${o.actual_ship_date}` : o.expected_ship_date ? `預計 ${o.expected_ship_date}` : '未排定'],
                ['請款', o.ar_id ? <Link key="a" href={`/receivables/${o.ar_id}`}><StatusBadge map={AR_STATUS} value={o.ar_status} /></Link> : '出貨後產生'],
                ['成交日', o.confirmed_date],
                ['合作廠商', o.supplier_name ?? '—'],
              ]} />
          ))}
        </MobileList>
        <TableWrap className="hidden sm:block">
          <table className="tbl">
            <thead><tr>
              <th>案件編號</th><th>成交日</th><th>客戶</th><th>品名</th><th>方向／運輸</th><th>合作廠商</th><th className="num">報價金額</th>
              {cost && <th className="num">預估毛利</th>}<th>出貨</th><th>請款</th><th>狀態</th>
            </tr></thead>
            <tbody>{rows.map((o) => (
              <tr key={o.id}>
                <td className="whitespace-nowrap"><Link className="link font-medium" href={`/orders/${o.id}`}>{o.order_no}</Link><div className="text-xs text-slate-400">{o.inquiry_no}</div></td>
                <td className="whitespace-nowrap">{o.confirmed_date}</td>
                <td>{o.customer_name}</td>
                <td className="max-w-48 truncate">{o.product_name}</td>
                <td className="whitespace-nowrap">{DIRECTIONS[o.direction]}・{o.transport_mode}</td>
                <td>{o.supplier_name}</td>
                <td className="num">{fmtMoney(o.actual_sales_amount ?? o.sales_amount, o.sales_currency)}</td>
                {cost && <td className="num">{o.est_profit ? <>{fmtMoney(o.est_profit, o.sales_currency)}<div className="text-xs text-slate-400">{fmtPct(o.est_margin)}</div></> : '—'}</td>}
                <td className="whitespace-nowrap text-xs">
                  {o.actual_ship_date ? <>已出貨 {o.actual_ship_date}{o.actual_arrival_date && <div>已到貨 {o.actual_arrival_date}</div>}</>
                    : o.expected_ship_date ? <span className="text-sky-700">預計 {o.expected_ship_date}</span> : <span className="text-slate-400">未排定</span>}
                </td>
                <td>{o.ar_id ? <Link href={`/receivables/${o.ar_id}`}><StatusBadge map={AR_STATUS} value={o.ar_status} /></Link> : <span className="text-xs text-slate-400">出貨後產生</span>}</td>
                <td><StatusBadge map={INQUIRY_STATUS} value={o.status} /></td>
              </tr>
            ))}</tbody>
          </table>
        </TableWrap>
        {!rows.length && <Empty>沒有符合的成交案件。到「報價管理」打開報價單，按「一鍵轉為成交案件」即可建立。</Empty>}
        <Pager page={page} pages={Math.ceil(total / 50)} params={sp} />
      </Card>
    </>
  );
}
