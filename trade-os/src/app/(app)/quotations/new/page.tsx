import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { addDays, today } from '@/lib/dates';
import { INQUIRY_STATUS } from '@/lib/constants';
import { isUuid } from '@/lib/validate';
import { D } from '@/lib/calc';
import { appName, getSettings, quoteBrand } from '@/lib/settings';
import { customerPaymentText } from '@/lib/quote-helpers';
import { fmtMoney } from '@/lib/format';
import { quotationFormData, quoteFrom } from '@/lib/queries/quotations';
import { Alert, Card, Empty, LinkButton, PageHeader, StatusBadge } from '@/components/ui';
import { defaultContainers, emptyFreightDetail } from '@/lib/quote-kind';
import { QuotationForm } from '@/components/forms/quotation-form';
import { InquirySummary } from '@/components/inquiry-summary';

export const metadata = { title: '建立報價' };

export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  if (!isUuid(sp.inquiry)) {
    const { features } = await getSettings();
    const inqOn = features.inquiries;
    const open = await db.q<any>(
      `select i.*, c.name as customer_name, q.id as quotation_id, q.quotation_no
         from inquiries i join customers c on c.id = i.customer_id
         left join lateral (select id, quotation_no from quotations where inquiry_id = i.id and deleted_at is null order by created_at desc limit 1) q on true
        where i.deleted_at is null and i.status in ('pending_cost','costed','quoted','awaiting_customer')
        order by (q.id is not null), i.inquiry_date desc, i.inquiry_no desc limit 50`,
    );
    return (
      <>
        <PageHeader title={inqOn ? '建立報價' : '建立報價單'}
          sub={inqOn ? '報價資料直接從詢價帶入，請先選擇詢價案件' : '選一筆快速報價表上的貨，客戶、品名、重量、賣價都會帶入；新的貨請先在快速報價表新增一列'}
          actions={inqOn
            ? <LinkButton href="/inquiries/new" variant="secondary">先新增詢價</LinkButton>
            : <LinkButton href="/quick?new=1" variant="secondary">到快速報價表新增一列</LinkButton>} />
        <Card>
          {/* 一列一筆（手機上也好點）：左邊客戶、品名，右邊「建立報價單」或「已有報價單」 */}
          <div className="divide-y divide-slate-100">
            {open.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">{i.customer_name}・{i.product_name}</div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {inqOn && <span>{i.inquiry_no}</span>}<span>{i.inquiry_date}</span><StatusBadge map={INQUIRY_STATUS} value={i.status} />
                  </div>
                </div>
                {i.quotation_id
                  ? <Link className="link shrink-0 text-xs text-slate-500" href={`/quotations/${i.quotation_id}`}>已有報價單 {i.quotation_no} →</Link>
                  : <LinkButton href={`/quotations/new?inquiry=${i.id}`} size="sm" variant="teal">建立報價單 →</LinkButton>}
              </div>
            ))}
            {!open.length && <Empty>{inqOn ? '目前沒有詢價中的案件' : '快速報價表上沒有還在報價中的貨'}</Empty>}
          </div>
        </Card>
      </>
    );
  }
  const cost = canViewCost(user);
  const data = await quotationFormData(sp.inquiry, cost);
  if (!data) notFound();
  const { inq, settings } = data;
  const order = await db.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [inq.id]);
  // 從快速報價表來的：直接帶入表上的賣價（固定價格），可以再改
  const sheetKg = inq.sell_pricing === 'per_kg' && inq.sell_unit_price != null && D(inq.sell_unit_price).gt(0);
  const fromSheet = sheetKg || (inq.sell_price !== null && inq.sell_price !== undefined && D(inq.sell_price).gt(0));
  const sheetCur: string = fromSheet ? inq.sell_currency : 'TWD';
  return (
    <>
      <PageHeader title="建立客戶報價" back={settings.features.inquiries ? { href: `/inquiries/${inq.id}`, label: inq.inquiry_no } : { href: '/quick', label: '快速報價表' }} />
      {order ? <Alert tone="red">此詢價已成交，不能再建立報價。</Alert> : (
        <>
          <InquirySummary inq={inq} items={data.items} totals={data.totals} ch={data.ch} linkInquiry={settings.features.inquiries} />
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
              quote_date: today(), valid_until: addDays(today(), settings.quotation.validity_days || 7), customer_contact: inq.customer_contact || data.customer?.contact_name || '',
              pricing_method: fromSheet && !sheetKg ? 'fixed' : 'per_kg', charge_qty: fromSheet && !sheetKg ? '1' : data.suggest.per_kg,
              unit_price: sheetKg ? D(inq.sell_unit_price).toString() : fromSheet ? D(inq.sell_price).toString() : '', extra_charges: [], discount: '', currency: sheetCur,
              exchange_rate: sheetCur === 'TWD' ? '1' : (data.rates[sheetCur] ?? ''), origin: inq.origin ?? '', destination: inq.destination ?? '',
              terms: settings.quotation.default_terms, customer_notes: '', internal_notes: '', selected_supplier_quote_id: '', change_note: '',
              style: settings.quotation.style,
              quote_kind: 'mini', freight_detail: { ...emptyFreightDetail(), containers: defaultContainers() }, rate_lines: [],
            }}
          />
        </>
      )}
    </>
  );
}
