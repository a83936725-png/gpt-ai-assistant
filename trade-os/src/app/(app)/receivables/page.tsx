import Link from 'next/link';
import { Download, FileText } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { AR_STATUS } from '@/lib/constants';
import { fmtMoney } from '@/lib/format';
import { listReceivables } from '@/lib/queries/receivables';
import {
  Card, Empty, FilterBar, FilterInput, FilterSelect, PageHeader, Pager, QuickTabs, StatusBadge, TableWrap, btnClass,
} from '@/components/ui';

export const metadata = { title: '客戶請款' };

export default async function ReceivablesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const t = today();
  const [{ rows, total, totals }, customers] = await Promise.all([
    // 預設只看「未收清」（已收款的要按「已收款」或「全部」才出現）
    listReceivables({ ...sp, status: sp.status === 'all' ? undefined : (sp.status || 'unpaid') }, t, 100, (page - 1) * 100),
    db.q<any>('select id, name from customers where deleted_at is null order by name'),
  ]);
  const qs = new URLSearchParams(Object.entries({ ...sp, status: sp.status || 'unpaid' }).filter(([k, v]) => v && k !== 'page') as [string, string][]).toString();
  return (
    <>
      <PageHeader
        title="客戶請款"
        sub="案件出貨後自動產生「待請款」。寄出請款單後按「標記已請款」，收到款項後按「記錄收款」（可部分收款）。不同幣別分開加總。"
        actions={(
          <>
            {sp.customer && <Link className={btnClass('teal')} href={`/print/billing?customer=${encodeURIComponent(sp.customer)}`}><FileText size={15} />這位客戶的請款單</Link>}
            <a className={btnClass('secondary')} href={`/api/export/receivables?${qs}`}><Download size={15} />匯出 Excel</a>
          </>
        )}
      />
      <QuickTabs param="status" value={sp.status === 'unpaid' ? undefined : sp.status} params={sp} label="狀態" allLabel="未收清" options={[
        ['to_bill', '待請款'], ['billed_unpaid', '已請款未收'], ['partial', '部分收款'], ['overdue', '逾期未收款'], ['paid', '已收款'], ['all', '全部'],
      ]} />
      <QuickTabs param="due" value={sp.due} params={sp} label="提醒" options={[['bill_due', '到了該請款日'], ['soon', '7 天內到期']]} />
      <FilterBar>
        <FilterInput name="q" label="關鍵字" value={sp.q} placeholder="請款編號、案件編號、客戶、品名" />
        <FilterSelect name="customer" label="客戶" value={sp.customer} options={customers.map((c) => [c.id, c.name])} />
        <FilterSelect name="currency" label="幣別" value={sp.currency} options={[['TWD', 'TWD'], ['CNY', 'CNY'], ['USD', 'USD']]} />
        <FilterInput name="from" label="出貨日從" type="date" value={sp.from} />
        <FilterInput name="to" label="出貨日到" type="date" value={sp.to} />
        {sp.status && <input type="hidden" name="status" value={sp.status} />}
        {sp.due && <input type="hidden" name="due" value={sp.due} />}
      </FilterBar>
      {totals.length > 0 && (
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          {totals.map((x) => (
            <div key={x.currency} className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm shadow-sm">
              <div className="text-xs text-slate-500">{x.currency}（{x.n} 筆）</div>
              <div>應收 <b>{fmtMoney(x.amount, x.currency)}</b></div>
              <div>已收 {fmtMoney(x.received, x.currency)}・<span className="font-semibold text-orange-700">未收 {fmtMoney(x.outstanding, x.currency)}</span></div>
            </div>
          ))}
        </div>
      )}
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>請款編號</th><th>客戶</th><th>案件／品名</th><th>出貨日</th><th>建議請款日</th><th>請款日</th><th>付款期限</th><th className="num">應收</th><th className="num">已收</th><th className="num">未收</th><th>狀態</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap"><Link className="link font-medium" href={`/receivables/${r.id}`}>{r.receivable_no}</Link></td>
                <td><Link className="link" href={`/receivables?customer=${r.customer_id}`} title="只看這位客戶（可以把沒收清的合併成一張請款單）">{r.customer_name}</Link></td>
                <td><Link className="link" href={`/orders/${r.order_id}`}>{r.order_no}</Link><div className="max-w-48 truncate text-xs text-slate-500">{r.product_name}</div></td>
                <td className="whitespace-nowrap">{r.actual_ship_date}</td>
                <td className={!r.billed_date && r.planned_bill_date && r.planned_bill_date <= t ? 'whitespace-nowrap font-medium text-orange-700' : 'whitespace-nowrap'}>{r.planned_bill_date ?? '—'}</td>
                <td className="whitespace-nowrap">{r.billed_date ?? '—'}</td>
                <td className={r.status === 'overdue' ? 'whitespace-nowrap font-medium text-red-600' : 'whitespace-nowrap'}>{r.due_date ?? '—'}</td>
                <td className="num">{fmtMoney(r.amount, r.currency)}</td>
                <td className="num">{fmtMoney(r.received, r.currency)}</td>
                <td className="num font-medium">{fmtMoney(r.outstanding, r.currency)}</td>
                <td><StatusBadge map={AR_STATUS} value={r.status} /></td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <Empty>沒有符合的請款資料（案件出貨後才會出現在這裡）</Empty>}
        </TableWrap>
        <Pager page={page} pages={Math.ceil(total / 100)} params={sp} />
      </Card>
    </>
  );
}
