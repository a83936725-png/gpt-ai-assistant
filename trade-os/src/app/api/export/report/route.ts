import { canViewCost } from '@/lib/auth';
import { isDate, today } from '@/lib/dates';
import { excelResponse } from '@/lib/excel';
import { exportGuard, logExport } from '@/lib/export-guard';
import { REPORTS, runReport } from '@/lib/queries/reports';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const cost = canViewCost(g.user);
  const rep = REPORTS.find((r) => r.key === g.sp.r);
  if (!rep) return new Response('找不到報表', { status: 404 });
  if (rep.cost && !cost) return new Response('沒有檢視成本的權限', { status: 403 });
  const t = today();
  const from = isDate(g.sp.from) ? g.sp.from : `${t.slice(0, 4)}-01-01`;
  const to = isDate(g.sp.to) ? g.sp.to : t;
  const res = await runReport(rep.key, from, to, t, cost);
  await logExport(g.user, 'report', `匯出報表「${rep.label}」${from} ~ ${to}`);
  return excelResponse(`${rep.label.replace(/[／/]/g, '_')}_${from}_${to}`, [{
    name: rep.label.replace(/[／/]/g, '_'),
    title: rep.label,
    meta: [`期間：${from} ~ ${to}`, rep.hint, ...(res.note ? [res.note] : [])],
    columns: res.columns,
    rows: res.rows,
    totals: res.totals,
  }]);
}
