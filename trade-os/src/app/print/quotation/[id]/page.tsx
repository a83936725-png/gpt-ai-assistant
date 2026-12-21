import { notFound, redirect } from 'next/navigation';
import { canViewCost, getUser, redirectToLogin } from '@/lib/auth';
import { db } from '@/lib/db';
import { appName, getSettings, quoteBrand } from '@/lib/settings';
import { normalizeStyle } from '@/lib/quote-style';
import { isUuid } from '@/lib/validate';
import { QUOTE_CONTACT_COLS } from '@/lib/queries/quotations';
import { QuoteDocument } from '@/components/quote-document';
import { PrintButton } from '@/components/client';

export const dynamic = 'force-dynamic';
export const metadata = { title: '報價單列印' };

export default async function PrintQuotation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const user = await getUser();
  if (!user) return redirectToLogin();
  const { id } = await params;
  const sp = await searchParams;
  if (!isUuid(id)) notFound();
  const q = await db.one<any>('select * from quotations where id = $1', [id]);
  if (!q) notFound();
  const v = await db.one<any>(
    `select v.*, (select st.style from quotation_version_styles st where st.version_id = v.id) as style, ${QUOTE_CONTACT_COLS}
       from quotation_versions v left join users u on u.id = v.created_by where v.quotation_id = $1 and v.version_no = $2`,
    [id, Number(sp.v) || q.current_version],
  );
  if (!v) notFound();
  const mode = sp.mode === 'internal' && canViewCost(user) ? 'internal' : 'customer';
  const s = await getSettings();
  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between px-2">
        <span className="text-sm text-slate-600">{mode === 'internal' ? '內部版本（含成本）' : '客戶版本'}：按「列印」後可選擇「另存為 PDF」</span>
        <PrintButton />
      </div>
      <div className="mx-auto max-w-[210mm] bg-white p-[12mm] shadow print:max-w-none print:p-0 print:shadow-none">
        <QuoteDocument q={q} v={v} company={appName(s)} mode={mode} style={normalizeStyle(v.style, s.quotation.style)} brand={quoteBrand(s)} />
      </div>
    </div>
  );
}
