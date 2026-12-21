import { requireUser } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { PageHeader } from '@/components/ui';
import { CustomerForm } from '@/components/forms/customer-form';

export const metadata = { title: '新增客戶' };

export default async function NewCustomerPage() {
  await requireUser();
  const s = await getSettings();
  return (
    <>
      <PageHeader title="新增客戶" back={{ href: '/customers', label: '客戶管理' }} />
      <CustomerForm transportModes={s.transport_modes} initial={{ payment_terms_days: String(s.billing.default_terms_days) }} />
    </>
  );
}
