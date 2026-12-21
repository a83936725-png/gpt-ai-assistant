import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { QUOTATION_STATUS } from '@/lib/constants';
import { fmtDateTime, fmtMoney, fmtNum, fmtPct } from '@/lib/format';
import { today } from '@/lib/dates';
import { isUuid } from '@/lib/validate';
import { quotationView } from '@/lib/queries/quotations';
import { softDelete } from '@/actions/master';
import {
  Alert, Card, CardHeader, LinkButton, PageHeader, StatusBadge, TableWrap, cn,
} from '@/components/ui';
import { ActionButton } from '@/components/client';
import { SavedQuotePreview } from '@/components/quote-preview';
import { ConvertButton, QuotationStatusControl } from '@/components/quotation-client';
import { AuditTrail } from '@/components/audit-trail';

export const metadata = { title: '報價單' };

export default async function QuotationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const view = await quotationView(id, Number(sp.v) || null, user);
  if (!view) notFound();
  const { q, versions, v, cost, order, editable, convertSuppliers, defSupplier, defQuote } = view;

  return (
    <>
      <PageHeader
        title={<>{q.quotation_no} <StatusBadge map={QUOTATION_STATUS} value={q.status} /></>}
        sub={<>{v?.customer_name}・{v?.product_name}・詢價 <Link className="link" href={`/inquiries/${q.inquiry_id}`}>{q.inquiry_no}</Link></>}
        back={{ href: '/quotations', label: '報價管理' }}
        actions={editable && (
          <>
            <ConvertButton quotationId={id} versions={versions.map((x) => x.version_no)} current={q.current_version} suppliers={convertSuppliers} defaultSupplierId={defSupplier} defaultQuoteId={defQuote} today={today()} showCost={cost} />
            <LinkButton variant="secondary" href={`/quotations/${id}/revise`}>修改報價（另存新版）</LinkButton>
            <QuotationStatusControl id={id} status={q.status} />
            <ActionButton size="md" variant="dangerOutline" confirm="確定刪除這張報價單？（可在資源回收筒復原）" action={softDelete.bind(null, 'quotation', id)}>刪除</ActionButton>
          </>
        )}
      />
      {q.deleted_at && <Alert tone="red" className="mb-3">此報價單已刪除。</Alert>}
      {order && <Alert tone="green" className="mb-3">已轉為成交案件 <Link className="link font-medium" href={`/orders/${order.id}`}>{order.order_no}</Link>（採用 v{versions.find((x) => x.id === order.quotation_version_id)?.version_no}）。</Alert>}

      <div className="mb-3 flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1 text-slate-500">版本：</span>
        {versions.slice().reverse().map((x) => (
          <Link key={x.id} href={`?v=${x.version_no}`} className={cn('rounded-md border px-2.5 py-1', x.version_no === v.version_no ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:bg-slate-50')}>
            v{x.version_no}{x.version_no === q.current_version && '（最新）'}
          </Link>
        ))}
      </div>

      <Card className="mb-4">
        <CardHeader title="報價單預覽" sub="客戶版不顯示供應商名稱、內部成本與毛利；按「樣式」可換標題、顏色、顯示區塊。確認後請自行發送給客戶" />
        <div className="mx-auto max-w-4xl p-3 sm:p-4">
          <SavedQuotePreview quotationId={id} versionNo={v.version_no} q={{ quotation_no: q.quotation_no }} v={view.clientV} company={view.company} brand={view.brand}
            canCost={cost} initialStyle={view.style} canSaveDefault={user.role === 'admin'} />
        </div>
      </Card>

      <Card className="mb-4">
        <CardHeader title="歷史報價版本" sub="所有版本永久保存，不可修改" />
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>版本</th><th>報價日期</th><th>有效期限</th><th className="num">單價</th><th className="num">報價總金額</th>{cost && <th>採用廠商</th>}{cost && <th className="num">預估毛利</th>}{cost && <th className="num">毛利率</th>}<th>修改原因</th><th>建立</th></tr></thead>
            <tbody>{versions.map((x) => (
              <tr key={x.id} className={x.version_no === v.version_no ? 'bg-blue-50/50' : ''}>
                <td><Link className="link" href={`?v=${x.version_no}`}>v{x.version_no}</Link></td><td>{x.quote_date}</td><td>{x.valid_until ?? '—'}</td>
                <td className="num">{fmtNum(x.unit_price, 2)}</td><td className="num">{fmtMoney(x.total_amount, x.currency)}</td>
                {cost && <td>{x.supplier_name ?? '—'}</td>}
                {cost && <td className="num">{x.est_profit ? fmtMoney(x.est_profit, x.currency) : '—'}</td>}
                {cost && <td className="num">{fmtPct(x.est_margin)}</td>}
                <td>{x.change_note ?? '—'}</td>
                <td className="whitespace-nowrap text-xs text-slate-500">{x.created_by_name}・{fmtDateTime(x.created_at)}</td>
              </tr>
            ))}</tbody>
          </table>
        </TableWrap>
      </Card>
      <AuditTrail entity="quotation" ids={[id]} cost={canViewCost(user)} />
    </>
  );
}
