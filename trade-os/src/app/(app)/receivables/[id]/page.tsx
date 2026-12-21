import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { AR_STATUS, BILLING_CYCLES, DIRECTIONS } from '@/lib/constants';
import { fmtDateTime, fmtMoney, fmtNum } from '@/lib/format';
import { AR_SELECT } from '@/lib/domain/accounting';
import { isUuid } from '@/lib/validate';
import { D } from '@/lib/calc';
import { Alert, Card, CardHeader, DL, Empty, LinkButton, PageHeader, StatusBadge, TableWrap } from '@/components/ui';
import { FileText } from 'lucide-react';
import { AttachmentsCard } from '@/components/attachments';
import { AuditTrail } from '@/components/audit-trail';
import { AdjustArButton, ArInfoButton, BillButton, ReceiptButton, UnbillButton, VoidPaymentButton } from '@/components/payment-client';

export const metadata = { title: '客戶請款' };

export default async function ReceivablePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const r = await db.one<any>(`${AR_SELECT('$2')} and r.id = $1`, [id, today()]);
  if (!r) notFound();
  const [cust, payments] = await Promise.all([
    db.one<any>('select * from customers where id = $1', [r.customer_id]),
    db.q<any>(`select p.*, u.display_name as by_name, v.display_name as void_name from payments p left join users u on u.id = p.created_by left join users v on v.id = p.voided_by
      where p.receivable_id = $1 order by p.paid_date, p.created_at`, [id]),
  ]);
  const outstanding = D(r.outstanding).toFixed(2);
  const s = (x: unknown) => (x === null || x === undefined ? '' : String(x));
  return (
    <>
      <PageHeader
        title={<>{r.receivable_no} <StatusBadge map={AR_STATUS} value={r.status} /></>}
        sub={`${r.customer_name}・${r.product_name}・${DIRECTIONS[r.direction]}・${r.transport_mode}`}
        back={{ href: '/receivables', label: '客戶請款' }}
        actions={(
          <>
            {r.status !== 'paid' && <LinkButton variant={r.billed_date ? 'secondary' : 'teal'} href={`/print/billing?ids=${id}`}><FileText size={15} />請款單（列印／LINE）</LinkButton>}
            {r.status !== 'paid' && <BillButton id={id} termsDays={Number(cust.payment_terms_days || 0)} billed={!!r.billed_date} billedDate={r.billed_date} dueDate={r.due_date} />}
            {r.billed_date && D(r.received).isZero() && <UnbillButton id={id} />}
            {D(r.outstanding).gt(0) && <ReceiptButton id={id} outstanding={outstanding} currency={r.currency} />}
            <AdjustArButton id={id} amount={D(r.amount).toFixed(2)} currency={r.currency} />
            <ArInfoButton id={id} planned={s(r.planned_bill_date)} due={s(r.due_date)} notes={s(r.notes)} billed={!!r.billed_date} />
          </>
        )}
      />
      {!r.billed_date && <Alert className="mb-3">尚未請款。先按「請款單」列印、存成 PDF 或複製文字傳 LINE 給客戶；寄出後再按「標記已請款」（系統不會自動標記）。</Alert>}
      {r.status === 'overdue' && <Alert tone="red" className="mb-3">已超過付款期限 {r.due_date}，尚未收 {fmtMoney(r.outstanding, r.currency)}。</Alert>}
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="請款資料" />
          <div className="p-4">
            <DL items={[
              ['客戶', <Link key="c" className="link" href={`/customers/${r.customer_id}`}>{r.customer_name}</Link>],
              ['成交案件', <Link key="o" className="link" href={`/orders/${r.order_id}`}>{r.order_no}</Link>],
              ['詢價編號', <Link key="i" className="link" href={`/inquiries/${r.inquiry_id}`}>{r.inquiry_no}</Link>],
              ['實際出貨日', r.actual_ship_date],
              ['請款週期', `${BILLING_CYCLES[cust.billing_cycle] ?? cust.billing_cycle}${cust.billing_cycle === 'monthly' ? `（每月 ${cust.billing_day ?? '月底'} 日）` : ''}`],
              ['付款天數', `${cust.payment_terms_days ?? 0} 天`],
              ['建議請款日', r.planned_bill_date],
              ['請款日', r.billed_date ?? '尚未請款'],
              ['付款期限', r.due_date],
              ['幣別／匯率', `${r.currency}${r.currency !== 'TWD' ? `（1 = ${fmtNum(r.exchange_rate, 4, true)} TWD）` : ''}`],
              ['備註', r.notes],
            ]} />
          </div>
        </Card>
        <Card>
          <CardHeader title="金額" />
          <div className="space-y-2 p-4 text-sm">
            <div className="flex justify-between"><span>應收金額</span><b>{fmtMoney(r.amount, r.currency)}</b></div>
            <div className="flex justify-between"><span>已收金額</span><span className="text-green-700">{fmtMoney(r.received, r.currency)}</span></div>
            <div className="flex justify-between border-t border-slate-100 pt-2 text-base"><span>未收金額</span><b className="text-orange-700">{fmtMoney(r.outstanding, r.currency)}</b></div>
            {r.last_paid_date && <div className="text-xs text-slate-500">最後收款日：{r.last_paid_date}</div>}
          </div>
        </Card>
      </div>
      <Card className="mb-4">
        <CardHeader title="收款紀錄" sub="作廢的紀錄會保留並標示" />
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>收款日</th><th className="num">金額</th><th>方式</th><th>參考號碼</th><th>備註</th><th>登錄</th><th /></tr></thead>
            <tbody>{payments.map((p) => (
              <tr key={p.id} className={p.voided_at ? 'text-slate-400 line-through' : ''}>
                <td>{p.paid_date}</td>
                <td className="num">{fmtMoney(p.amount, p.currency)}</td>
                <td>{p.method ?? '—'}</td>
                <td>{p.reference ?? '—'}</td>
                <td>{p.notes ?? ''}{p.voided_at && <div className="text-xs no-underline">作廢：{p.void_reason}（{p.void_name} {fmtDateTime(p.voided_at)}）</div>}</td>
                <td className="whitespace-nowrap text-xs">{p.by_name} {fmtDateTime(p.created_at)}</td>
                <td>{!p.voided_at && <VoidPaymentButton id={p.id} />}</td>
              </tr>
            ))}</tbody>
          </table>
          {!payments.length && <Empty>尚無收款紀錄</Empty>}
        </TableWrap>
      </Card>
      <div className="mb-4"><AttachmentsCard title="請款單與匯款證明" refCol="receivable_id" id={id} category="invoice" sub="請款單、發票、匯款截圖等" /></div>
      <AuditTrail entity="receivable" ids={[id]} cost={canViewCost(user)} />
    </>
  );
}
