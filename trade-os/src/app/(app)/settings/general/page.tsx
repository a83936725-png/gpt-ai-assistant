import { requireAdminPage } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { Card, CardHeader, PageHeader } from '@/components/ui';
import {
  CompanyForm, DefaultQuoteStyleForm, FeaturesForm, NumberingForm, QuotationDefaultsForm, RatesForm, SecurityForm, TransportModesForm,
} from '@/components/settings-client';

export const metadata = { title: '一般設定' };

export default async function GeneralSettingsPage() {
  await requireAdminPage();
  const s = await getSettings();
  return (
    <>
      <PageHeader title="一般設定" back={{ href: '/settings', label: '系統設定' }} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader title="系統名稱與網址" /><div className="p-4"><CompanyForm name={s.company.name ?? ''} appUrl={s.notify.app_url ?? ''} /></div></Card>
        <Card><CardHeader title="功能開關" sub="目前只記成本：詢價管理、報價單可以先藏起來" /><div className="p-4"><FeaturesForm value={s.features} /></div></Card>
        <Card><CardHeader title="運輸方式" sub="詢價、客戶、廠商、計費規則都會用到；之後可以再新增" /><div className="p-4"><TransportModesForm modes={s.transport_modes} /></div></Card>
        <Card><CardHeader title="預設匯率" /><div className="p-4"><RatesForm CNY={s.default_rates.CNY ?? ''} USD={s.default_rates.USD ?? ''} /></div></Card>
        <Card><CardHeader title="報價預設值" /><div className="p-4"><QuotationDefaultsForm days={s.quotation.validity_days} terms={s.quotation.default_terms} companyLine={s.quotation.company_line} bankInfo={s.quotation.bank_info} /></div></Card>
        <Card><CardHeader title="報價單樣式" sub="標題、主色、要顯示哪些區塊" /><div className="p-4"><DefaultQuoteStyleForm value={s.quotation.style} /></div></Card>
        <Card className="lg:col-span-2"><CardHeader title="自動編號前綴" /><div className="p-4"><NumberingForm value={s.numbering} /></div></Card>
        <Card className="lg:col-span-2"><CardHeader title="登入安全" /><div className="p-4"><SecurityForm value={s.security} /></div></Card>
      </div>
    </>
  );
}
