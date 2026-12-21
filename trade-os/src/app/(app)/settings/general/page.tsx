import { requireAdminPage } from '@/lib/auth';
import { getSettings } from '@/lib/settings';
import { demoCount } from '@/lib/queries/demo';
import { DemoClearButton, DemoLoadButton } from '@/components/demo-client';
import { Card, CardHeader, PageHeader } from '@/components/ui';
import { BillingDefaultsForm,
  CompanyForm, DefaultQuoteStyleForm, FeaturesForm, MarginAlertForm, NumberingForm, QuotationDefaultsForm, RatesForm, SecurityForm, TransportModesForm,
} from '@/components/settings-client';

export const metadata = { title: '一般設定' };

export default async function GeneralSettingsPage() {
  await requireAdminPage();
  const [s, demo] = await Promise.all([getSettings(), demoCount()]);
  return (
    <>
      <PageHeader title="一般設定" back={{ href: '/settings', label: '系統設定' }} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader title="系統名稱與網址" /><div className="p-4"><CompanyForm name={s.company.name ?? ''} appUrl={s.notify.app_url ?? ''} /></div></Card>
        <Card><CardHeader title="功能開關" sub="目前只記成本：詢價管理、報價單可以先藏起來" /><div className="p-4"><FeaturesForm value={s.features} /></div></Card>
        <Card>
          <CardHeader title="示範資料" sub="放幾筆範例看看怎麼用（含范范／小小價格、示範照片），看完一鍵清除" />
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-slate-600">
            <span>{demo > 0 ? `目前有 ${demo} 筆示範資料（編號「示範-」開頭、客戶名稱有「（示範）」）` : '目前沒有示範資料'}</span>
            {demo > 0 ? <DemoClearButton /> : <DemoLoadButton />}
          </div>
        </Card>
        <Card><CardHeader title="運輸方式" sub="詢價、客戶、廠商、計費規則都會用到；之後可以再新增" /><div className="p-4"><TransportModesForm modes={s.transport_modes} /></div></Card>
        <Card><CardHeader title="客戶請款" sub="新客戶的付款天數；請款單上的匯款資訊在「報價預設值」填" /><div className="p-4"><BillingDefaultsForm days={s.billing.default_terms_days} /></div></Card>
        <Card><CardHeader title="預設匯率" /><div className="p-4"><RatesForm CNY={s.default_rates.CNY ?? ''} USD={s.default_rates.USD ?? ''} /></div></Card>
        <Card><CardHeader title="價差提醒" sub="賣價賺太少時提醒（只提醒，不會擋）" /><div className="p-4"><MarginAlertForm value={s.margin_alert} /></div></Card>
        <Card><CardHeader title="報價預設值" /><div className="p-4"><QuotationDefaultsForm days={s.quotation.validity_days} terms={s.quotation.default_terms} companyLine={s.quotation.company_line} bankInfo={s.quotation.bank_info} /></div></Card>
        <Card><CardHeader title="報價單樣式" sub="標題、主色、要顯示哪些區塊" /><div className="p-4"><DefaultQuoteStyleForm value={s.quotation.style} /></div></Card>
        <Card className="lg:col-span-2"><CardHeader title="自動編號前綴" /><div className="p-4"><NumberingForm value={s.numbering} /></div></Card>
        <Card className="lg:col-span-2"><CardHeader title="登入安全" /><div className="p-4"><SecurityForm value={s.security} /></div></Card>
      </div>
    </>
  );
}
