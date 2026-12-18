import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { isUuid } from '@/lib/validate';
import { D } from '@/lib/calc';
import { inquiryFormOptions } from '@/lib/queries/options';
import { Alert, PageHeader } from '@/components/ui';
import { InquiryForm } from '@/components/forms/inquiry-form';

export const metadata = { title: '編輯詢價' };

export default async function EditInquiryPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const inq = await db.one<any>('select i.*, c.name as customer_name from inquiries i join customers c on c.id = i.customer_id where i.id = $1 and i.deleted_at is null', [id]);
  if (!inq) notFound();
  const items = await db.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [id]);
  const opts = await inquiryFormOptions();
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  const n = (v: unknown) => (v === null || v === undefined ? '' : D(v as string).toString());
  return (
    <>
      <PageHeader title={`編輯詢價 ${inq.inquiry_no}`} back={{ href: `/inquiries/${id}`, label: inq.inquiry_no }} />
      {['won', 'to_ship', 'shipping', 'shipped', 'arrived', 'closed'].includes(inq.status) && (
        <Alert className="mb-3">此案件已成交。修改預估資料不會影響已成交的報價版本與帳務；實際尺寸重量請在「出貨管理」填寫。</Alert>
      )}
      <InquiryForm
        id={id}
        {...opts}
        transportModes={Array.from(new Set([...opts.transportModes, inq.transport_mode]))}
        initial={{
          inquiry_date: inq.inquiry_date, customer_id: inq.customer_id, customer_name: inq.customer_name, customer_contact: s(inq.customer_contact),
          product_name: s(inq.product_name), source: inq.source, direction: inq.direction, transport_mode: inq.transport_mode,
          origin: s(inq.origin), destination: s(inq.destination), notes: s(inq.notes),
          items: items.map((it) => ({
            name: it.name, packaging: s(it.packaging), length_cm: n(it.length_cm), width_cm: n(it.width_cm), height_cm: n(it.height_cm),
            unit_weight_kg: n(it.unit_weight_kg), quantity: String(it.quantity), notes: s(it.notes),
          })),
        }}
      />
    </>
  );
}
