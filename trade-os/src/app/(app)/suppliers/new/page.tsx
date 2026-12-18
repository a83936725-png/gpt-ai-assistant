import { requireCostPage } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { PageHeader } from '@/components/ui';
import { SupplierForm } from '@/components/forms/supplier-form';

export const metadata = { title: '新增廠商' };

export default async function NewSupplierPage() {
  await requireCostPage();
  const s = await getSettings();
  return (
    <>
      <PageHeader title="新增廠商" back={{ href: '/suppliers', label: '廠商管理' }} />
      <SupplierForm transportModes={s.transport_modes} />
    </>
  );
}
