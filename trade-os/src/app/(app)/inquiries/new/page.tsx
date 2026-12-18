import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { isUuid } from '@/lib/validate';
import { inquiryFormOptions } from '@/lib/queries/options';
import { PageHeader } from '@/components/ui';
import { InquiryForm } from '@/components/forms/inquiry-form';
import { emptyRow } from '@/lib/cargo-row';

export const metadata = { title: '新增詢價' };

export default async function NewInquiryPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const opts = await inquiryFormOptions();
  const c = isUuid(sp.customer) ? await db.one<any>('select * from customers where id = $1 and deleted_at is null', [sp.customer]) : null;
  return (
    <>
      <PageHeader title="新增詢價" back={{ href: '/inquiries', label: '詢價管理' }} sub="詢價編號會自動產生；尚未成交前不會進入任何帳務" />
      <InquiryForm
        {...opts}
        initial={{
          inquiry_date: today(), customer_id: c?.id ?? '', customer_name: c?.name ?? '', customer_contact: c?.contact_name ?? '',
          product_name: '', source: 'line', direction: 'import', transport_mode: c?.preferred_transport || opts.transportModes[0] || '',
          origin: '', destination: '', notes: '', items: [emptyRow()],
        }}
      />
    </>
  );
}
