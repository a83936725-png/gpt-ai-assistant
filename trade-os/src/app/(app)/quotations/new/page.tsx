import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { addDays, today } from '@/lib/dates';
import { INQUIRY_STATUS } from '@/lib/constants';
import { isUuid } from '@/lib/validate';
import { D } from '@/lib/calc';
import { appName, quoteBrand } from '@/lib/settings';
import { customerPaymentText } from '@/lib/quote-helpers';
import { fmtMoney } from '@/lib/format';
import { quotationFormData, quoteFrom } from '@/lib/queries/quotations';
import { Alert, Card, Empty, LinkButton, PageHeader, StatusBadge, TableWrap } from '@/components/ui';
import { defaultContainers, emptyFreightDetail } from '@/lib/quote-kind';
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
  // 從快速報價表來的：直接帶入表上的賣價（固定價格），可以再改
  const sheetKg = inq.sell_pricing === 'per_kg' && inq.sell_unit_price != null && D(inq.sell_unit_price).gt(0);
  const fromSheet = sheetKg || (inq.sell_price !== null && inq.sell_price !== undefined && D(inq.sell_price).gt(0));
  const sheetCur: string = fromSheet ? inq.sell_currency : 'TWD';
  return (
    <>
      <PageHeader title="建立客戶報價" back={{ href: `/inquiries/${inq.id}`, label: inq.inquiry_no }} />
      {order ? <Alert tone="red">此詢價已成交，不能再建立報價。</Alert> : (
        <>
          <InquirySummary inq={inq} items={data.items} totals={data.totals} ch={data.ch} />
          {fromSheet && <Alert tone="blue" className="mb-3">已帶入快速報價表上的賣價 {sheetKg ? `${fmtMoney(inq.sell_unit_price, sheetCur, 4).replace(/\.?0+$/, '')}/kg（每公斤）` : `${fmtMoney(inq.sell_price, sheetCur)}（整筆）`}，可以直接改。</Alert>}
          <QuotationForm
            inquiryId={inq.id}
            company={appName(settings)}
            brand={quoteBrand(settings)}
            canSaveDefaultStyle={user.role === 'admin'}
            previewBase={{ ...data.previewBase, ...(await quoteFrom(user.id)) }}
            places={data.places}
            presets={data.presets}
            lastQuotes={data.lastQuotes}
            feeNames={data.feeNames}
            feeLast={data.feeLast}
            customerPayment={customerPaymentText(data.customer)}
            suggest={data.suggest}
            costs={data.costs}
            canCost={cost}
            rates={data.rates}
            kindTemplates={settings.quote_kinds}
            rateLast={data.rateLast}
            initial={{
              quote_date: today(), valid_until: addDays(today(), settings.quotation.validity_days || 7), customer_contact: inq.customer_contact ?? '',
              pricing_method: fromSheet && !sheetKg ? 'fixed' : 'per_kg', charge_qty: fromSheet && !sheetKg ? '1' : data.suggest.per_kg,
              unit_price: sheetKg ? D(inq.sell_unit_price).toString() : fromSheet ? D(inq.sell_price).toString() : '', extra_charges: [], discount: '', currency: sheetCur,
              exchange_rate: sheetCur === 'TWD' ? '1' : (data.rates[sheetCur] ?? ''), origin: inq.origin ?? '', destination: inq.destination ?? '',
              terms: settings.quotation.default_terms, customer_notes: '', internal_notes: '', selected_supplier_quote_id: cheapest?.id ?? '', change_note: '',
              style: settings.quotation.style,
              quote_kind: 'mini', freight_detail: { ...emptyFreightDetail(), containers: defaultContainers() }, rate_lines: [],
            }}
          />
        </>
      )}
    </>
  );
}
