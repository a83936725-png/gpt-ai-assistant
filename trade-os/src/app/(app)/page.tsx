import Link from 'next/link';
import { canViewCost, requireUser } from '@/lib/auth';
import { addDays, monthEnd, monthStart, startOfWeek, today } from '@/lib/dates';
import { EVENT_TYPES } from '@/lib/constants';
import { fmtMoney, fmtPct } from '@/lib/format';
import { D } from '@/lib/calc';
import { calendarEvents } from '@/lib/domain/calendar';
import { getSettings } from '@/lib/settings';
import { dashboardData } from '@/lib/queries/dashboard';
import { demoSummary } from '@/lib/queries/demo';
import { ensureAutoDemo } from '@/lib/domain/demo';
import { Alert, Card, CardHeader, Empty, LinkButton, PageHeader, Stat, cn } from '@/components/ui';
import { EventChip, NewEventButton } from '@/components/calendar-client';
import { DemoClearButton } from '@/components/demo-client';

export const metadata = { title: '首頁儀表板' };

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const DUE_TYPES = ['ar_bill', 'ar_collect', 'settlement_day', 'ap_reconcile', 'ap_pay'];

function Amounts({ list, empty = '—' }: { list: { currency: string; outstanding?: string; amount?: string; unpaid?: string }[]; empty?: string }) {
  if (!list.length) return <>{empty}</>;
  return <>{list.map((x) => <div key={x.currency}>{fmtMoney(x.outstanding ?? x.amount ?? x.unpaid, x.currency)}</div>)}</>;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  // 正式網站第一次由管理者打開時，自動放一次示範資料（清除後不會再放）
  await ensureAutoDemo(user);
  const cost = canViewCost(user);
  const sp = await searchParams;
  const t = today();
  const m = t.slice(0, 7);
  const calStart = startOfWeek(monthStart(m));
  const calEnd = addDays(startOfWeek(monthEnd(m)), 6);
  const [d, monthEvents, settings, demo] = await Promise.all([
    dashboardData(t, cost),
    calendarEvents(calStart < t ? calStart : t, addDays(t, 30) > calEnd ? addDays(t, 30) : calEnd, { cost, today: t }),
    getSettings(),
    demoSummary(),
  ]);
  const { features } = settings;
  const todays = monthEvents.filter((e) => e.date === t && !e.done);
  const upcoming = monthEvents.filter((e) => e.date > t && e.date <= addDays(t, 14) && DUE_TYPES.includes(e.type));
  const overdueBill = d.ar.toBill.byCurrency.length;
  const plain = (e: unknown) => JSON.parse(JSON.stringify(e));
  const days: string[] = [];
  for (let x = calStart; x <= calEnd; x = addDays(x, 1)) days.push(x);
  const byDate = new Map<string, string[]>();
  for (const e of monthEvents) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e.type]);
  const ms = monthStart(m);
  const me = monthEnd(m);

  return (
    <>
      <PageHeader
        title="首頁儀表板"
        sub={`${t}・${user.display_name} 您好`}
        actions={(
          <>
            {features.inquiries
              ? <LinkButton href="/inquiries/new" size="lg">＋ 新增詢價</LinkButton>
              : <LinkButton href="/quick?new=1" size="lg">＋ 新增一列（記成本）</LinkButton>}
            {features.quotations && <LinkButton href="/quotations/new" size="lg" variant="teal">＋ 新增報價</LinkButton>}
          </>
        )}
      />
      {sp.denied === 'cost' && <Alert tone="red" className="mb-3">您沒有檢視成本與廠商結帳的權限，請聯絡管理者。</Alert>}
      {sp.denied === 'admin' && <Alert tone="red" className="mb-3">這個功能只有管理者可以使用。</Alert>}
      {demo.n > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div>
            <div className="font-medium">已經幫你放好 {demo.n} 筆示範資料，先看看怎麼用</div>
            <div className="mt-0.5 text-xs text-amber-800">
              范范、小小的價格並排、哪家比較便宜（綠色打勾）、貨物照片。編號「示範-」開頭、客戶名稱有「（示範）」；看完可以一鍵清除，你自己輸入的資料不受影響。
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton href={demo.month && demo.month !== m ? `/quick?month=${demo.month}` : '/quick'} variant="primary">看示範：快速報價表 →</LinkButton>
            {user.role === 'admin' && <DemoClearButton />}
          </div>
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="今日待辦事項" value={todays.length} tone={todays.length ? 'amber' : 'slate'} href={`/calendar?view=day&date=${t}`} sub="點開看今天的行事曆" />
        <Stat label="本月詢價數" value={d.counts.month_inquiries} tone="blue" href={`/inquiries?from=${ms}&to=${me}`} sub={`待報價 ${d.counts.need_quote}・等回覆 ${d.counts.awaiting}`} />
        <Stat label="本月成交數" value={d.counts.month_deals} tone="teal" href={`/orders?from=${ms}&to=${me}`} />
        <Stat label="待出貨" value={d.counts.to_ship} tone={d.counts.to_ship ? 'amber' : 'slate'} href="/shipments?stage=pending" />
        <Stat label="已出貨（運送中）" value={d.counts.in_transit} tone="blue" href="/shipments?stage=transit" sub={`本月已出貨 ${d.counts.month_shipped} 件`} />
        <Stat label="待請款" value={d.ar.toBill.n} tone={overdueBill ? 'amber' : 'slate'} href="/receivables?status=to_bill" sub={<Amounts list={d.ar.toBill.byCurrency} />} />
        <Stat label="已請款未收款" value={d.ar.billedUnpaid.n} tone="blue" href="/receivables?status=billed_unpaid" sub={<Amounts list={d.ar.billedUnpaid.byCurrency} />} />
        <Stat label="逾期未收款" value={d.ar.overdue.n} tone={d.ar.overdue.n ? 'red' : 'slate'} href="/receivables?status=overdue" sub={<Amounts list={d.ar.overdue.byCurrency} />} />
        {cost && d.suppliers.map((s) => (
          <Stat key={s.id} label={`${s.name} 待結帳`} tone="amber" href={`/settlements?supplier=${s.id}`}
            value={<Amounts list={s.unsettled} empty="0" />}
            sub={s.unpaid.length ? <>已結帳未付：<Amounts list={s.unpaid} /></> : '已結帳的都已付清'} />
        ))}
        <Stat label={`本月營收（${m}，台幣）`} tone="teal" value={fmtMoney(d.money.revenue_twd, 'TWD')} href={`/reports?r=monthly&from=${ms}&to=${me}`}
          sub={d.money.byCurrency.length ? d.money.byCurrency.map((x: any) => fmtMoney(x.amount, x.currency)).join('、') : '本月尚無出貨'} />
        {cost && <Stat label="本月成本（台幣）" value={fmtMoney(d.money.cost_twd, 'TWD')} href={`/reports?r=monthly&from=${ms}&to=${me}`} sub={`${d.money.n} 件出貨`} />}
        {cost && <Stat label="本月毛利（台幣）" tone={D(d.money.profit_twd).lt(0) ? 'red' : 'green'} value={fmtMoney(d.money.profit_twd, 'TWD')} href={`/reports?r=monthly&from=${ms}&to=${me}`} sub={`毛利率 ${fmtPct(d.money.margin)}・依記錄匯率換算`} />}
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title={`今日待辦（${todays.length}）`} actions={<NewEventButton size="sm" label="＋ 待辦" />} />
          <div className="space-y-1.5 p-3">
            {todays.map((e) => <EventChip key={e.key} e={plain(e)} />)}
            {!todays.length && <Empty>今天沒有待辦事項</Empty>}
          </div>
        </Card>
        <Card>
          <CardHeader title="近期結帳日／請款日／付款日" sub="未來 14 天" />
          <div className="space-y-1.5 p-3">
            {upcoming.map((e) => (
              <div key={e.key} className="flex items-start gap-2">
                <span className="w-12 shrink-0 pt-1 text-xs text-slate-500">{e.date.slice(5)}</span>
                <div className="min-w-0 flex-1"><EventChip e={plain(e)} /></div>
              </div>
            ))}
            {!upcoming.length && <Empty>未來兩週沒有結帳或請款日期</Empty>}
          </div>
        </Card>
        <Card>
          <CardHeader title={`${Number(m.slice(5))} 月行事曆`} actions={<Link className="link text-xs" href="/calendar">完整行事曆</Link>} />
          <div className="p-3">
            <div className="grid grid-cols-7 text-center text-[11px] text-slate-400">{WEEK.map((w) => <div key={w}>{w}</div>)}</div>
            <div className="grid grid-cols-7 gap-0.5">
              {days.map((x) => {
                const types = [...new Set(byDate.get(x) ?? [])];
                const out = x.slice(0, 7) !== m;
                return (
                  <Link key={x} href={`/calendar?view=day&date=${x}`} className={cn('flex h-11 flex-col items-center rounded py-0.5 text-xs hover:bg-blue-50', out && 'text-slate-300', x === t && 'bg-blue-600 text-white hover:bg-blue-700')}>
                    {Number(x.slice(8))}
                    <span className="mt-0.5 flex flex-wrap justify-center gap-0.5">
                      {types.slice(0, 4).map((ty) => <span key={ty} className={cn('h-1.5 w-1.5 rounded-full', EVENT_TYPES[ty]?.dot ?? 'bg-slate-400')} />)}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
