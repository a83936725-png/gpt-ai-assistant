import Link from 'next/link';
import { Download } from 'lucide-react';
import { canViewCost, requireUser } from '@/lib/auth';
import { addMonths, isDate, monthEnd, today } from '@/lib/dates';
import { fmtCbm, fmtKg, fmtMoney, fmtNum, fmtPct } from '@/lib/format';
import { D } from '@/lib/calc';
import { REPORTS, runReport } from '@/lib/queries/reports';
import type { Col } from '@/lib/excel';
import { Alert, Card, CardHeader, Empty, MobileCard, MobileList, PageHeader, TableWrap, btnClass, cn } from '@/components/ui';

export const metadata = { title: '報表中心' };

function show(v: unknown, c: Col) {
  if (v === null || v === undefined || v === '') return '—';
  switch (c.type) {
    case 'money': return fmtMoney(v as string, null, 2);
    case 'pct': return fmtPct(D(v as string).mul(100));
    case 'cbm': return fmtCbm(v as string);
    case 'kg': return fmtKg(v as string);
    case 'int': return fmtNum(v as string, 0);
    case 'num': return fmtNum(v as string, 2, true);
    default: return String(v);
  }
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const cost = canViewCost(user);
  const sp = await searchParams;
  const t = today();
  const available = REPORTS.filter((r) => cost || !r.cost);
  const rep = available.find((r) => r.key === sp.r) ?? available[0];
  let from = isDate(sp.from) ? sp.from : `${t.slice(0, 4)}-01-01`;
  let to = isDate(sp.to) ? sp.to : t;
  // 起訖日填反了就對調，不要默默顯示空白
  const swapped = from > to;
  if (swapped) [from, to] = [to, from];
  const res = await runReport(rep.key, from, to, t, cost);
  const qs = (p: Record<string, string>) => `?${new URLSearchParams({ r: rep.key, from, to, ...p })}`;
  const m = t.slice(0, 7);
  const presets: [string, string, string][] = [
    ['本月', `${m}-01`, monthEnd(m)],
    ['上月', `${addMonths(m, -1)}-01`, monthEnd(addMonths(m, -1))],
    ['近 3 個月', `${addMonths(m, -2)}-01`, t],
    ['今年', `${t.slice(0, 4)}-01-01`, t],
    ['去年', `${Number(t.slice(0, 4)) - 1}-01-01`, `${Number(t.slice(0, 4)) - 1}-12-31`],
  ];
  return (
    <>
      <PageHeader
        title="報表中心"
        sub="選擇報表與期間，可直接匯出 Excel。不同幣別分開列示，台幣合計依每筆記錄的匯率換算。"
        actions={<a className={btnClass('primary')} href={`/api/export/report${qs({})}`}><Download size={15} />匯出 Excel</a>}
      />
      <div className="mb-3 flex flex-wrap gap-1">
        {available.map((r) => (
          <Link key={r.key} href={`?${new URLSearchParams({ r: r.key, from, to })}`}
            className={cn('rounded-full border px-3 py-1.5 text-sm', r.key === rep.key ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-blue-50')}>{r.label}</Link>
        ))}
      </div>
      <form method="get" className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
        <input type="hidden" name="r" value={rep.key} />
        <div className="flex flex-wrap gap-1">
          {presets.map(([l, f, e]) => (
            <Link key={l} href={qs({ from: f, to: e })} className={cn('h-9 rounded-md border px-3 text-sm leading-9', from === f && to === e ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:bg-blue-50')}>{l}</Link>
          ))}
        </div>
        <label className="text-xs text-slate-600">從<input type="date" name="from" defaultValue={from} className="ml-1 h-9 rounded-md border border-slate-300 px-2 text-base sm:text-sm" /></label>
        <label className="text-xs text-slate-600">到<input type="date" name="to" defaultValue={to} className="ml-1 h-9 rounded-md border border-slate-300 px-2 text-base sm:text-sm" /></label>
        <button type="submit" className={btnClass('secondary')}>套用</button>
      </form>
      <Card>
        <CardHeader title={`${rep.label}（${from} ~ ${to}）`} sub={rep.hint} />
        {swapped && <Alert tone="amber" className="mx-4 mt-3">開始日比結束日晚，已幫你對調成 {from} ～ {to}。</Alert>}
        {res.note && <Alert tone="blue" className="mx-4 mt-3">{res.note}</Alert>}
        {/* 手機：一列一張卡片（第一欄當標題），合計放最後 */}
        <MobileList className="mt-2">
          {[...res.rows.map((r) => ({ r, total: false })), ...(res.rows.length ? (res.totals ?? []).map((r) => ({ r, total: true })) : [])].map(({ r, total }, i) => {
            const [first, ...rest] = res.columns;
            if (!first) return null;
            return (
              <div key={i} className={total ? 'bg-slate-50' : ''}>
                <MobileCard title={<>{total && <span className="mr-1 text-xs text-slate-500">合計</span>}{r[first.key] === undefined ? '' : show(r[first.key], first)}</>}
                  fields={rest.filter((c) => r[c.key] !== undefined && r[c.key] !== null && r[c.key] !== '').map((c) => [c.header, show(r[c.key], c)] as [string, string])} />
              </div>
            );
          })}
        </MobileList>
        <TableWrap className="hidden p-2 sm:block">
          <table className="tbl">
            <thead><tr>{res.columns.map((c) => <th key={c.key} className={c.type && c.type !== 'text' && c.type !== 'date' ? 'num' : ''}>{c.header}</th>)}</tr></thead>
            <tbody>
              {res.rows.map((r, i) => (
                <tr key={i}>{res.columns.map((c) => <td key={c.key} className={c.type && c.type !== 'text' && c.type !== 'date' ? 'num' : ''}>{show(r[c.key], c)}</td>)}</tr>
              ))}
            </tbody>
            {!!res.rows.length && !!res.totals?.length && (
              <tfoot className="bg-slate-50 font-semibold">
                {res.totals.map((r, i) => (
                  <tr key={i}>{res.columns.map((c) => <td key={c.key} className={c.type && c.type !== 'text' && c.type !== 'date' ? 'num' : ''}>{r[c.key] === undefined ? '' : show(r[c.key], c)}</td>)}</tr>
                ))}
              </tfoot>
            )}
          </table>
        </TableWrap>
        {!res.rows.length && <Empty>這段期間沒有資料</Empty>}
      </Card>
    </>
  );
}
