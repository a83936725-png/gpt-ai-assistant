import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Download, Printer } from 'lucide-react';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { QUOTATION_STATUS } from '@/lib/constants';
import { fmtDateTime, fmtMoney, fmtPct } from '@/lib/format';
import { today } from '@/lib/dates';
import { appName, getSettings } from '@/lib/settings';
import { quoteText } from '@/lib/quote-text';
import { isUuid } from '@/lib/validate';
import { softDelete } from '@/actions/master';
import {
  Alert, Card, CardHeader, LinkButton, PageHeader, StatusBadge, TableWrap, btnClass, cn,
} from '@/components/ui';
import { ActionButton, CopyButton } from '@/components/client';
import { QuoteDocument } from '@/components/quote-document';
import { ConvertButton, QuotationStatusControl } from '@/components/quotation-client';
import { AuditTrail } from '@/components/audit-trail';
import { fmtNum } from '@/lib/format';

export const metadata = { title: '報價單' };

export default async function QuotationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const q = await db.one<any>(
    `select q.*, i.inquiry_no, i.status as inquiry_status from quotations q join inquiries i on i.id = q.inquiry_id where q.id = $1`, [id],
  );
  if (!q) notFound();
  const cost = canViewCost(user);
  const versions = await db.q<any>(
    `select v.*, u.display_name as created_by_name, s.name as supplier_name from quotation_versions v
       left join users u on u.id = v.created_by left join suppliers s on s.id = v.selected_supplier_id
      where v.quotation_id = $1 order by v.version_no desc`, [id],
  );
  const vn = Number(sp.v) || q.current_version;
  const v = versions.find((x) => x.version_no === vn) ?? versions[0];
  const settings = await getSettings();
  const company = appName(settings);
  const order = await db.one<any>('select id, order_no, quotation_version_id from orders where inquiry_id = $1 and deleted_at is null', [q.inquiry_id]);
  const editable = q.status !== 'accepted' && !order && !q.deleted_at && !['cancelled'].includes(q.inquiry_status);

  const supplierRows = await db.q<any>(
    `select s.id, s.name, coalesce(json_agg(json_build_object('id', sq.id, 'currency', sq.currency, 'total', sq.estimated_total, 'rev', sq.revision, 'date', sq.quote_date)
              order by sq.created_at desc) filter (where sq.id is not null), '[]') as quotes
       from suppliers s left join supplier_quotes sq on sq.supplier_id = s.id and sq.inquiry_id = $1 and sq.deleted_at is null
      where s.deleted_at is null group by s.id order by s.is_core desc, s.sort_order, s.name`, [q.inquiry_id],
  );
  const convertSuppliers = supplierRows.map((s) => ({
    id: s.id,
    name: s.name,
    quotes: s.quotes.map((x: any) => ({ id: x.id, label: cost ? `${x.date} v${x.rev}：${fmtMoney(x.total, x.currency, 2)}` : `${x.date} v${x.rev}` })),
  }));
  const defSupplier = v?.selected_supplier_id ?? '';
  const defQuote = convertSuppliers.find((s) => s.id === defSupplier)?.quotes[0]?.id ?? '';

  return (
    <>
      <PageHeader
        title={<>{q.quotation_no} <StatusBadge map={QUOTATION_STATUS} value={q.status} /></>}
        sub={<>{v?.customer_name}・{v?.product_name}・詢價 <Link className="link" href={`/inquiries/${q.inquiry_id}`}>{q.inquiry_no}</Link></>}
        back={{ href: '/quotations', label: '報價管理' }}
        actions={editable && (
          <>
            <ConvertButton quotationId={id} versions={versions.map((x) => x.version_no)} current={q.current_version} suppliers={convertSuppliers} defaultSupplierId={defSupplier} defaultQuoteId={defQuote} today={today()} />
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

      <div className={cn('mb-4 grid gap-4', cost && 'xl:grid-cols-2')}>
        <Card>
          <CardHeader
            title="客戶版本"
            sub="不顯示供應商名稱、內部成本與毛利；確認後請自行發送給客戶"
            actions={(
              <>
                <a className={btnClass('primary', 'sm')} href={`/print/quotation/${id}?v=${v.version_no}&mode=customer`} target="_blank" rel="noreferrer"><Printer size={14} />列印 / PDF</a>
                <a className={btnClass('secondary', 'sm')} href={`/api/export/quotation/${id}?v=${v.version_no}`}><Download size={14} />Excel</a>
                <CopyButton text={quoteText(q, v, company)} />
              </>
            )}
          />
          <div className="p-4"><QuoteDocument q={q} v={v} company={company} mode="customer" /></div>
        </Card>
        {cost && (
          <Card>
            <CardHeader
              title="內部版本"
              sub="各家廠商成本、採用廠商、毛利與內部備註"
              actions={<a className={btnClass('secondary', 'sm')} href={`/print/quotation/${id}?v=${v.version_no}&mode=internal`} target="_blank" rel="noreferrer"><Printer size={14} />列印內部版</a>}
            />
            <div className="p-4"><QuoteDocument q={q} v={v} company={company} mode="internal" /></div>
          </Card>
        )}
      </div>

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
      <AuditTrail entity="quotation" ids={[id]} />
    </>
  );
}
