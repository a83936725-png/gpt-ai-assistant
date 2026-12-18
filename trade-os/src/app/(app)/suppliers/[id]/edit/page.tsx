import { notFound } from 'next/navigation';
import { requireCostPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { isUuid } from '@/lib/validate';
import { PageHeader } from '@/components/ui';
import { SupplierForm } from '@/components/forms/supplier-form';

export const metadata = { title: '編輯廠商' };

export default async function EditSupplierPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCostPage();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const s = await db.one<any>('select * from suppliers where id = $1 and deleted_at is null', [id]);
  if (!s) notFound();
  const settings = await getSettings();
  const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  return (
    <>
      <PageHeader title={`編輯廠商：${s.name}`} back={{ href: `/suppliers/${id}`, label: s.name }} />
      <SupplierForm
        id={id}
        transportModes={Array.from(new Set([...settings.transport_modes, ...s.services]))}
        initial={{
          name: s.name, is_core: s.is_core, sort_order: str(s.sort_order), contact_name: str(s.contact_name), contact_info: str(s.contact_info),
          services: s.services, trade_types: s.trade_types, pricing_methods: s.pricing_methods, pricing_note: str(s.pricing_note),
          volumetric_note: str(s.volumetric_note), default_currency: s.default_currency, min_charge_amount: str(s.min_charge_amount),
          billing_cycle: str(s.billing_cycle), settlement_cutoff_day: str(s.settlement_cutoff_day), settlement_basis: str(s.settlement_basis),
          payment_terms_days: str(s.payment_terms_days), notes: str(s.notes),
        }}
      />
    </>
  );
}
