import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { addDays, today } from '@/lib/dates';
import { INQUIRY_STATUS } from '@/lib/constants';
import { isUuid } from '@/lib/validate';
import { quotationFormData } from '@/lib/queries/quotations';
import { Alert, Card, Empty, LinkButton, PageHeader, StatusBadge, TableWrap } from '@/components/ui';
import { QuotationForm } from '@/components/forms/quotation-form';
import { InquirySummary } from '@/components/inquiry-summary';

export const metadata = { title: '建立報價' };

export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  if (!isUuid(sp.inquiry)) {
    const open = await db.q<any>(
      `select i.*, c.name as customer_name from inquiries i join customers c on c.id = i.customer_id
        where i.deleted_at is null and i.status in ('pending_cost','costed','quoted','awaiting_customer')
        order by i.inquiry_date desc, i.inquiry_no desc limit 50`,
    );
    return (
      <>
        <PageHeader title="建立報價" sub="報價資料直接從詢價帶入，請先選擇詢價案件" actions={<LinkButton href="/inquiries/new" variant="secondary">先新增詢價</LinkButton>} />
        <Card>
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>詢價編號</th><th>日期</th><th>客戶</th><th>品名</th><th>狀態</th><th /></tr></thead>
              <tbody>{open.map((i) => (
                <tr key={i.id}>
                  <td>{i.inquiry_no}</td><td>{i.inquiry_date}</td><td>{i.customer_name}</td><td>{i.product_name}</td>
                  <td><StatusBadge map={INQUIRY_STATUS} value={i.status} /></td>
                  <td><Link className="link" href={`/quotations/new?inquiry=${i.id}`}>建立報價 →</Link></td>
                </tr>
              ))}</tbody>
            </table>
            {!open.length && <Empty>目前沒有詢價中的案件</Empty>}
          </TableWrap>
        </Card>
      </>
    );
  }
  const cost = canViewCost(user);
  const data = await quotationFormData(sp.inquiry, cost);
  if (!data) notFound();
  const { inq, settings } = data;
  const order = await db.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [inq.id]);
  const cheapest = [...data.costs].sort((a, b) => Number(a.total_twd) - Number(b.total_twd))[0];
  return (
    <>
      <PageHeader title="建立客戶報價" back={{ href: `/inquiries/${inq.id}`, label: inq.inquiry_no }} />
      {order ? <Alert tone="red">此詢價已成交，不能再建立報價。</Alert> : (
        <>
          <InquirySummary inq={inq} items={data.items} totals={data.totals} ch={data.ch} />
          <QuotationForm
            inquiryId={inq.id}
            suggest={data.suggest}
            costs={data.costs}
            canCost={cost}
            rates={data.rates}
            initial={{
              quote_date: today(), valid_until: addDays(today(), settings.quotation.validity_days || 7), customer_contact: inq.customer_contact ?? '',
              pricing_method: 'per_kg', charge_qty: data.suggest.per_kg, unit_price: '', extra_charges: [], discount: '', currency: 'TWD', exchange_rate: '1',
              terms: settings.quotation.default_terms, customer_notes: '', internal_notes: '', selected_supplier_quote_id: cheapest?.id ?? '', change_note: '',
            }}
          />
        </>
      )}
    </>
  );
}
