import Link from 'next/link';
import { getUser, redirectToLogin } from '@/lib/auth';
import { db } from '@/lib/db';
import { AR_STATUS, DIRECTIONS } from '@/lib/constants';
import { fmtMoney } from '@/lib/format';
import { appName, getSettings, quoteBrand } from '@/lib/settings';
import { billingDoc } from '@/lib/queries/billing';
import { billingText, billingTotals, cargoBrief, md, routeText, ymdSlash } from '@/lib/billing-text';
import { D } from '@/lib/calc';
import { BillingToolbar } from '@/components/billing-client';

export const dynamic = 'force-dynamic';
export const metadata = { title: '請款單' };

/**
 * 客戶請款單（列印／存成 PDF／複製 LINE 文字）。
 * ?ids=a,b,c 指定哪幾筆；?customer=… 這位客戶所有還沒收清的（&unbilled=1 只放還沒請款的）。
 * 客戶看的單子：沒有廠商、成本、毛利。
 */
export default async function PrintBilling({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await getUser();
  if (!user) return redirectToLogin();
  const sp = await searchParams;
  const ids = (sp.ids ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const doc = await billingDoc({ ids, customer: sp.customer, onlyUnbilled: sp.unbilled === '1' });
  const shell = (body: React.ReactNode) => <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">{body}</div>;
  if (!doc || 'error' in doc) {
    return shell(
      <div className="mx-auto max-w-md rounded-lg bg-white p-6 text-center shadow">
        <p className="text-slate-700">{doc && 'error' in doc ? doc.error : '請從「客戶請款」選要請款的帳款'}</p>
        <Link className="mt-3 inline-block text-blue-700 underline" href="/receivables">回客戶請款</Link>
      </div>,
    );
  }
  const { customer: c, lines, due } = doc;
  const [settings, from] = await Promise.all([
    getSettings(),
    db.one<any>('select display_name, quote_phone, quote_mobile from users where id = $1', [user.id]),
  ]);
  const brand = quoteBrand(settings);
  const company = appName(settings);
  const totals = billingTotals(lines);
  const fromLine = [from?.display_name, from?.quote_phone, from?.quote_mobile].filter(Boolean).join(' ');
  const text = billingText({ customer: c.name, lines, due, bank: brand.bank_info, from: fromLine ? `${company} ${fromLine}` : company });
  const unbilledIds = lines.filter((l) => !l.billed_date).map((l) => l.id);
  const single = ids.length === 1 && lines.length === 1 && !sp.customer;
  const back = single ? `/receivables/${lines[0].id}` : `/receivables?customer=${c.id}`;
  const qs = (p: Record<string, string>) => `/print/billing?${new URLSearchParams(p)}`;
  const docNo = lines.length === 1 ? lines[0].receivable_no : lines.length ? `${lines[0].receivable_no} 等 ${lines.length} 筆` : '—';

  return shell(
    <>
      <div className="no-print mx-auto mb-4 max-w-[210mm] space-y-2 px-2 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link className="text-blue-700 hover:underline" href={back}>← 回客戶請款</Link>
          {lines.length > 0 && <BillingToolbar text={text} unbilledIds={unbilledIds} today={doc.today} />}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-slate-600">
          {doc.openCount > 1 && (sp.customer ? (
            <>
              <span>這位客戶：</span>
              <Link className={sp.unbilled === '1' ? 'link' : 'font-semibold text-slate-900'} href={qs({ customer: c.id })}>全部未收清（{doc.openCount}）</Link>
              <span>・</span>
              <Link className={sp.unbilled === '1' ? 'font-semibold text-slate-900' : 'link'} href={qs({ customer: c.id, unbilled: '1' })}>只放還沒請款的（{doc.openUnbilled}）</Link>
            </>
          ) : (
            <Link className="link" href={qs({ customer: c.id })}>這位客戶還有其他沒收清的帳款：合併成一張（共 {doc.openCount} 筆）</Link>
          ))}
        </div>
        {lines.length > 1 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="這張請款單的帳款">
            {lines.map((l) => (
              <li key={l.id} className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white py-0.5 pl-2.5 pr-1 text-xs">
                {l.receivable_no}・{l.product_name}
                <span className="text-slate-400">{AR_STATUS[l.status]?.label}</span>
                <Link aria-label={`不要放 ${l.receivable_no}`} title="這筆不要放進請款單" className="rounded-full px-1.5 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                  href={qs({ ids: lines.filter((x) => x.id !== l.id).map((x) => x.id).join(',') })}>✕</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mx-auto max-w-[210mm] overflow-x-auto bg-white p-4 text-sm shadow sm:p-[12mm] print:max-w-none print:overflow-visible print:p-0 print:shadow-none" data-testid="billing-doc">
        <div className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-3">
          <div>
            <div className="text-lg font-bold">{company}</div>
            {brand.company_line && <div className="whitespace-pre-line text-[11px] text-slate-500">{brand.company_line}</div>}
          </div>
          <div className="shrink-0 text-right">
            <h1 className="text-2xl font-bold tracking-widest">請款單</h1>
            <div className="text-[11px] tracking-wider text-slate-500">STATEMENT OF ACCOUNT</div>
          </div>
        </div>
        <div className="mt-3 grid gap-2 text-[13px] sm:grid-cols-2 sm:gap-4 print:grid-cols-2 print:gap-4">
          <div className="space-y-0.5">
            <div><span className="text-slate-500">客戶：</span><b>{c.name}</b></div>
            {c.tax_id && <div><span className="text-slate-500">統一編號：</span>{c.tax_id}</div>}
            {c.contact_name && <div><span className="text-slate-500">ATTN：</span>{c.contact_name}</div>}
            {c.phone && <div><span className="text-slate-500">電話：</span>{c.phone}</div>}
            {c.address && <div><span className="text-slate-500">地址：</span>{c.address}</div>}
          </div>
          <div className="space-y-0.5 sm:text-right print:text-right">
            <div><span className="text-slate-500">單號：</span>{docNo}</div>
            <div><span className="text-slate-500">開立日期：</span>{ymdSlash(doc.today)}</div>
            {due && <div><span className="text-slate-500">付款期限：</span><b>{ymdSlash(due)}</b></div>}
            {fromLine && <div><span className="text-slate-500">承辦：</span>{fromLine}</div>}
          </div>
        </div>
        {lines.length > 0 && (
          // 手機：一筆一張卡片（表格太擠）；電腦和列印用表格
          <ol className="mt-4 divide-y divide-slate-200 border-y border-slate-300 sm:hidden print:hidden" aria-label="請款明細">
            {lines.map((l, i) => (
              <li key={l.id} className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{i + 1}. {md(l.ship_date)} {l.product_name}</span>
                  <span className="whitespace-nowrap font-medium">{fmtMoney(l.amount, l.currency)}</span>
                </div>
                <div className="text-xs text-slate-500">{l.order_no}・{DIRECTIONS[l.direction]}・{l.transport_mode}{routeText(l) ? `・${routeText(l)}` : ''}</div>
                {cargoBrief(l) && <div className="text-xs text-slate-600">{cargoBrief(l)}</div>}
                {l.detail.length > 0 && <div className="text-xs text-slate-600">{l.detail.join(' ＋ ')}</div>}
                {D(l.received).gt(0) && <div className="text-xs text-slate-600">已收 {fmtMoney(l.received, l.currency)}</div>}
              </li>
            ))}
          </ol>
        )}
        {lines.length ? (
          <table className="mt-4 hidden w-full border-collapse text-[12px] sm:table print:table">
            <thead>
              <tr className="border-y border-slate-800 bg-slate-50 text-left">
                <th className="px-1.5 py-1.5">#</th>
                <th className="px-1.5 py-1.5">出貨日</th>
                <th className="px-1.5 py-1.5">品名／案件編號</th>
                <th className="px-1.5 py-1.5">進出口・運輸</th>
                <th className="px-1.5 py-1.5">件數・重量・材積</th>
                <th className="px-1.5 py-1.5">計費說明</th>
                <th className="px-1.5 py-1.5 text-right">金額</th>
                {totals.some((t) => D(t.received).gt(0)) && <th className="px-1.5 py-1.5 text-right">已收</th>}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.id} className="border-b border-slate-200 align-top">
                  <td className="px-1.5 py-1.5">{i + 1}</td>
                  <td className="whitespace-nowrap px-1.5 py-1.5">{md(l.ship_date) || '—'}</td>
                  <td className="px-1.5 py-1.5"><div className="font-medium">{l.product_name}</div><div className="text-[10.5px] text-slate-500">{l.order_no}</div></td>
                  <td className="px-1.5 py-1.5">{DIRECTIONS[l.direction]}・{l.transport_mode}{routeText(l) && <div className="text-[10.5px] text-slate-500">{routeText(l)}</div>}</td>
                  <td className="px-1.5 py-1.5">{cargoBrief(l) || '—'}</td>
                  <td className="px-1.5 py-1.5 text-[11px] text-slate-600">{l.detail.join(' ＋ ')}</td>
                  <td className="whitespace-nowrap px-1.5 py-1.5 text-right font-medium">{fmtMoney(l.amount, l.currency)}</td>
                  {totals.some((t) => D(t.received).gt(0)) && <td className="whitespace-nowrap px-1.5 py-1.5 text-right text-slate-600">{D(l.received).gt(0) ? fmtMoney(l.received, l.currency) : ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="my-8 text-center text-slate-500">這位客戶目前沒有還沒收清的帳款。</p>
        )}
        {totals.length > 0 && (
          <div className="mt-3 flex justify-end">
            <div className="w-full space-y-1 text-[13px] sm:w-auto sm:min-w-[16rem] print:w-auto print:min-w-[16rem]" data-testid="billing-totals">
              {totals.map((t) => (
                <div key={t.currency} className="rounded border border-slate-300 p-2">
                  {D(t.received).gt(0) && (
                    <>
                      <div className="flex justify-between gap-4"><span>合計</span><span>{fmtMoney(t.amount, t.currency)}</span></div>
                      <div className="flex justify-between gap-4 text-slate-600"><span>已收</span><span>− {fmtMoney(t.received, t.currency)}</span></div>
                    </>
                  )}
                  <div className="flex justify-between gap-4 text-base font-bold"><span>本次請款</span><span>{fmtMoney(t.outstanding, t.currency)}</span></div>
                </div>
              ))}
              {totals.length > 1 && <div className="text-right text-[11px] text-slate-500">不同幣別分開計算</div>}
            </div>
          </div>
        )}
        {brand.bank_info && (
          <div className="mt-4 rounded border border-slate-200 p-2 text-[12px]">
            <div className="font-semibold">匯款資訊</div>
            <div className="whitespace-pre-line">{brand.bank_info}</div>
          </div>
        )}
        <div className="mt-6 flex items-end justify-between gap-4 text-[12px] text-slate-500">
          <span>如有疑問請與承辦人聯絡，謝謝。</span>
          <span className="w-48 border-t border-slate-400 pt-1 text-center">客戶確認簽章</span>
        </div>
      </div>
      {!brand.bank_info && (
        <p className="no-print mx-auto mt-3 max-w-[210mm] px-2 text-xs text-slate-500">
          還沒有匯款資訊：到「系統設定 → 一般設定 → 報價預設值」填「匯款資訊」，請款單和報價單都會帶出來。
        </p>
      )}
    </>,
  );
}
