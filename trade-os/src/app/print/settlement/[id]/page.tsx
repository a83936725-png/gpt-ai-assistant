import { notFound, redirect } from 'next/navigation';
import { canViewCost, getUser, redirectToLogin } from '@/lib/auth';
import { SETTLEMENT_BASIS } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { appName, getSettings } from '@/lib/settings';
import { isUuid } from '@/lib/validate';
import { settlementDetail } from '@/lib/queries/settlements';
import { SettlementTable } from '@/components/settlement-document';
import { PrintButton } from '@/components/client';

export const dynamic = 'force-dynamic';
export const metadata = { title: '結帳單列印' };

export default async function PrintSettlement({ params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user) return redirectToLogin();
  if (!canViewCost(user)) redirect('/?denied=cost');
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const d = await settlementDetail(id);
  if (!d) notFound();
  const s = d.s;
  const settings = await getSettings();
  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      {/* 對帳單欄位多：這一頁固定 A4 橫向，所有金額欄都印得出來 */}
      <style>{'@media print { @page { size: A4 landscape; margin: 8mm; } }'}</style>
      <div className="no-print mx-auto mb-4 flex max-w-[297mm] items-center justify-between px-2">
        <span className="text-sm text-slate-600">已設定 A4 橫向；按「列印」後可選擇「另存為 PDF」</span>
        <PrintButton />
      </div>
      <div className="mx-auto max-w-[297mm] bg-white p-[10mm] shadow print:max-w-none print:p-0 print:shadow-none">
        <div className="mb-4 flex items-end justify-between border-b-2 border-slate-800 pb-2">
          <div>
            <div className="text-sm text-slate-500">{appName(settings)}</div>
            <h1 className="text-xl font-bold">{s.supplier_name} {s.period} 對帳／結帳單</h1>
          </div>
          <div className="text-right text-xs text-slate-600">
            <div>單號：{s.settlement_no}</div>
            <div>期間：{s.period_start} ~ {s.period_end}（依{SETTLEMENT_BASIS[s.basis]}）</div>
            <div>幣別：{s.currency}{s.due_date ? `・付款期限：${s.due_date}` : ''}</div>
            <div>{s.status === 'locked' ? `已鎖定 ${fmtDateTime(s.locked_at)}` : '草稿（尚未鎖定）'}</div>
          </div>
        </div>
        <SettlementTable d={d} links={false} compact />
        {d.adjustments.length > 0 && (
          <div className="mt-4 text-xs">
            <div className="font-semibold">金額調整說明</div>
            <ul className="list-disc pl-5">{d.adjustments.map((a) => <li key={a.id}>{a.order_no ?? '整張'}：{s.currency} {a.amount}（{a.reason}）</li>)}</ul>
          </div>
        )}
        {s.notes && <div className="mt-3 text-xs">備註：{s.notes}</div>}
      </div>
    </div>
  );
}
