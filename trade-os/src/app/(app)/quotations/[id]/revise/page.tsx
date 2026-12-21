import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { D } from '@/lib/calc';
import { today } from '@/lib/dates';
import { isUuid } from '@/lib/validate';
import { appName, quoteBrand } from '@/lib/settings';
import { normalizeStyle } from '@/lib/quote-style';
import { customerPaymentText } from '@/lib/quote-helpers';
import { quotationFormData, quoteFrom } from '@/lib/queries/quotations';
import { Alert, PageHeader } from '@/components/ui';
import { defaultContainers, isKind, normalizeFreightDetail, normalizeRateLines } from '@/lib/quote-kind';
import { QuotationForm } from '@/components/forms/quotation-form';
import { InquirySummary } from '@/components/inquiry-summary';

export const metadata = { title: '修改報價' };

export default async function ReviseQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const q = await db.one<any>('select * from quotations where id = $1 and deleted_at is null', [id]);
  if (!q) notFound();
  const v = await db.one<any>('select v.*, (select st.style from quotation_version_styles st where st.version_id = v.id) as style from quotation_versions v where v.quotation_id = $1 and v.version_no = $2', [id, q.current_version]);
  const cost = canViewCost(user);
  const data = await quotationFormData(q.inquiry_id, cost, id);
  if (!data || !v) notFound();
  const s = (x: unknown) => (x === null || x === undefined ? '' : String(x));
  const n = (x: unknown) => (x === null || x === undefined ? '' : D(x as string).toString());
  // 成本有新版本時，自動對應到同一家廠商的最新成本
  let selected = s(v.selected_supplier_quote_id);
  if (selected && !data.costs.some((c) => c.id === selected) && v.selected_supplier_id) {
    const latest = await db.one<any>('select id from supplier_quotes where inquiry_id = $1 and supplier_id = $2 and superseded_at is null and deleted_at is null', [q.inquiry_id, v.selected_supplier_id]);
    selected = latest?.id ?? '';
  }
  return (
    <>
      <PageHeader title={`修改報價 ${q.quotation_no}（將另存為 v${q.current_version + 1}）`} back={{ href: `/quotations/${id}`, label: q.quotation_no }} />
      {q.status === 'accepted' ? <Alert tone="red">已成交的報價不能修改。</Alert> : (
        <>
          <Alert tone="blue" className="mb-3">修改不會覆蓋舊版本：v1～v{q.current_version} 都會保留，可隨時查詢。</Alert>
          <InquirySummary inq={data.inq} items={data.items} totals={data.totals} ch={data.ch} linkInquiry={data.settings.features.inquiries} />
          <QuotationForm
            quotationId={id}
            quotationNo={q.quotation_no}
            nextVersion={q.current_version + 1}
            inquiryId={q.inquiry_id}
            company={appName(data.settings)}
            brand={quoteBrand(data.settings)}
            canSaveDefaultStyle={user.role === 'admin'}
            previewBase={{ ...data.previewBase, ...(await quoteFrom(user.id)) }}
            places={data.places}
            presets={data.presets}
            lastQuotes={data.lastQuotes}
            feeNames={data.feeNames}
            feeLast={data.feeLast}
            customerPayment={customerPaymentText(data.customer)}
            isRevision
            suggest={data.suggest}
            costs={data.costs}
            canCost={cost}
            rates={data.rates}
            kindTemplates={data.settings.quote_kinds}
            rateLast={data.rateLast}
            initial={{
              quote_date: today(), valid_until: s(v.valid_until), customer_contact: s(v.customer_contact), pricing_method: v.pricing_method,
              charge_qty: n(v.charge_qty), unit_price: n(v.unit_price),
              extra_charges: (v.extra_charges ?? []).map((x: any) => ({ name: x.name, amount: n(x.amount) })),
              discount: Number(v.discount) ? n(v.discount) : '', currency: v.currency, exchange_rate: n(v.exchange_rate), terms: s(v.terms),
              customer_notes: s(v.customer_notes), internal_notes: cost ? s(v.internal_notes) : '', selected_supplier_quote_id: cost ? selected : '', change_note: '',
              origin: s(v.origin ?? data.inq.origin), destination: s(v.destination ?? data.inq.destination),
              style: normalizeStyle(v.style, data.settings.quotation.style),
              quote_kind: isKind(v.quote_kind) ? v.quote_kind : 'mini',
              freight_detail: (() => { const fd = normalizeFreightDetail(v.freight_detail); return fd.containers.length ? fd : { ...fd, containers: defaultContainers() }; })(),
              rate_lines: normalizeRateLines(v.rate_lines),
            }}
          />
        </>
      )}
    </>
  );
}
