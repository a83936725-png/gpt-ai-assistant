import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { PageHeader } from '@/components/ui';
import { CustomerForm } from '@/components/forms/customer-form';

export const metadata = { title: '編輯客戶' };

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const c = await db.one<any>('select * from customers where id = $1 and deleted_at is null', [id]).catch(() => null);
  if (!c) notFound();
  const s = await getSettings();
  const initial = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)]));
  return (
    <>
      <PageHeader title={`編輯客戶：${c.name}`} back={{ href: `/customers/${id}`, label: c.name }} />
      <CustomerForm id={id} initial={initial} transportModes={s.transport_modes} />
    </>
  );
}
