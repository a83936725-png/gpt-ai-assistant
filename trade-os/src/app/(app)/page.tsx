import Link from 'next/link';
import { canViewCost, requireUser } from '@/lib/auth';
import { addDays, monthEnd, monthStart, startOfWeek, today } from '@/lib/dates';
import { EVENT_TYPES } from '@/lib/constants';
import { fmtMoney, fmtPct } from '@/lib/format';
import { D } from '@/lib/calc';
import { calendarEvents } from '@/lib/domain/calendar';
import { getSettings } from '@/lib/settings';
import { dashboardData } from '@/lib/queries/dashboard';
import { quickSheet, type QuickRow } from '@/lib/queries/quick';
import { db } from '@/lib/db';
import { cheapestOf, money, perKg, quickCounts } from '@/lib/quick-cost';
import { demoSummary } from '@/lib/queries/demo';
import { ensureAutoDemo } from '@/lib/domain/demo';
import { runPendingRecalc } from '@/lib/domain/recalc';
import { Alert, Card, CardHeader, Empty, LinkButton, PageHeader, Stat, cn } from '@/components/ui';
import { InstallTip } from '@/components/install-tip';
import { EventChip, NewEventButton } from '@/components/calendar-client';
import { DemoClearButton } from '@/components/demo-client';

export const metadata = { title: '首頁儀表板' };

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const DUE_TYPES = ['ar_bill', 'ar_collect', 'settlement_day', 'ap_reconcile', 'ap_pay'];
/** 過期還沒完成就要一直提醒的種類 */
const LATE_TYPES = ['ar_bill', 'ar_collect', 'ap_pay', 'ship'];

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 首頁「本月快速報價表」的小格子：點了直接打開快速報價表（帶篩選） */
function Tile({ href, label, value, tone = 'slate' }: { href: string; label: string; value: number; tone?: 'slate' | 'amber' | 'green' }) {
  const color = { slate: 'text-slate-900', amber: value ? 'text-amber-700' : 'text-slate-400', green: value ? 'text-green-700' : 'text-slate-400' }[tone];
  return (
    <Link href={href} className="block rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2 transition hover:border-blue-300 hover:bg-white">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cn('text-lg font-bold tabular-nums', color)}>{value}</div>
    </Link>
  );
}

/** 最近幾筆：客戶｜品名、范范／小小價格（便宜的打勾）、賣價；點了打開那一列 */
function RecentRow({ r, suppliers, cost }: { r: QuickRow; suppliers: { id: string; name: string }[]; cost: boolean }) {
  const best = cost && r.costs ? cheapestOf(r.costs, suppliers.map((s) => s.id)) : null;
  const sell = r.quote_total != null ? money(r.quote_total, r.quote_currency ?? 'TWD')
    : r.sell_pricing === 'per_kg' && r.sell_unit_price != null ? perKg(r.sell_unit_price, r.sell_currency)
      : r.sell_price != null ? money(r.sell_price, r.sell_currency) : null;
  return (
    <Link href={`/quick?edit=${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm hover:bg-blue-50/50">
      <span className="w-10 shrink-0 text-xs text-slate-400">{md(r.inquiry_date)}</span>
      <span className="min-w-0 flex-1 truncate"><span className="font-medium">{r.customer_name}</span><span className="mx-1 text-slate-300">｜</span>{r.product_name}
        <span className="ml-1.5 text-xs text-slate-400">{r.direction === 'import' ? '進口' : '出口'}・{r.transport_mode}</span></span>
      <span className="flex flex-wrap items-center gap-1.5 pl-[3.25rem] sm:pl-0">
        {suppliers.map((s) => {
          const c = r.costs?.[s.id];
          const has = cost ? !!c : r.quoted.includes(s.id);
          return (
            <span key={s.id} className={cn('rounded border px-1.5 py-0.5 text-xs', best === s.id ? 'border-green-300 bg-green-50 text-green-800' : has ? 'border-slate-200 text-slate-600' : 'border-dashed border-slate-200 text-slate-400')}>
              {s.name} {cost ? (c ? <>{best === s.id && '✓ '}{c.method === 'per_kg' ? perKg(c.unit, c.currency) : money(c.total, c.currency)}</> : '未報價') : has ? '✓' : '未報價'}
            </span>
          );
        })}
        <span className="text-xs text-slate-500">賣價 {sell ?? '—'}</span>
      </span>
    </Link>
  );
}

function Amounts({ list, empty = '—' }: { list: { currency: string; outstanding?: string; amount?: string; unpaid?: string }[]; empty?: string }) {
  if (!list.length) return <>{empty}</>;
  return <>{list.map((x) => <div key={x.currency}>{fmtMoney(x.outstanding ?? x.amount ?? x.unpaid, x.currency)}</div>)}</>;
}

/** 本月營收／成本：每個幣別一行（不同幣別不相加）；有兩種以上幣別時，每行後面寫幾件 */
function ByCurrency({ list, label }: { list: { currency: string; n: number; amount: string }[]; label: string }) {
  if (!list.length) return <>0</>;
  return (
    <div role="list" aria-label={label} className={cn('space-y-0.5', list.length > 1 && 'text-lg')}>
      {list.map((x) => (
        <div key={x.currency} role="listitem" className="flex flex-wrap items-baseline gap-x-1.5">
          <span>{fmtMoney(x.amount, x.currency)}</span>
          {list.length > 1 && <span className="text-xs font-normal text-slate-500">{x.n} 件</span>}
        </div>
      ))}
    </div>
  );
}

/** 有外幣時才附「約合台幣」（照各筆記錄的匯率換算，只是參考） */
const twdNote = (list: { currency: string }[], twd: string | null, n: number) =>
  !list.length ? '本月尚無出貨' : list.some((x) => x.currency !== 'TWD') && twd != null ? `約合 ${fmtMoney(twd, 'TWD')}（照各筆匯率換算）` : `${n} 件出貨`;

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  // 正式網站第一次由管理者打開時，自動放一次示範資料（清除後不會再放）
  await ensureAutoDemo(user);
  // 系統更新改了計費規則（例如海快照海運算）時，還沒報價、沒成交的價格依新的計費重量重算一次
  await runPendingRecalc(user);
  const cost = canViewCost(user);
  const sp = await searchParams;
  const t = today();
  const m = t.slice(0, 7);
  const calStart = startOfWeek(monthStart(m));
  const calEnd = addDays(startOfWeek(monthEnd(m)), 6);
  const [d, monthEvents, pastEvents, settings, demo, quick, coreSuppliers, deals] = await Promise.all([
    dashboardData(t, cost),
    calendarEvents(calStart < t ? calStart : t, addDays(t, 30) > calEnd ? addDays(t, 30) : calEnd, { cost, today: t }),
    // 過了日期還沒做的（還沒請款、還沒收到款、還沒付廠商、還沒出貨、沒打勾的待辦）：留在今日待辦，不會因為過了那天就消失
    calendarEvents(addDays(t, -180), addDays(t, -1), { cost, today: t }),
    getSettings(),
    demoSummary(),
    quickSheet({ month: m, showCost: cost }),
    db.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name'),
    db.one<{ yes: boolean }>('select exists (select 1 from orders where deleted_at is null) as yes'),
  ]);
  const qc = quickCounts(quick.rows, coreSuppliers.map((s) => s.id), cost);
  // 只記成本、也還沒有成交時，成交／出貨／請款的數字都是 0，先收起來，首頁只放用得到的東西
  const lite = !settings.features.quotations && !deals?.yes;
  const { features } = settings;
  const late = pastEvents.filter((e) => !e.done && (LATE_TYPES.includes(e.type) || (e.custom && e.custom.recurrence === 'none')))
    .sort((a, b) => a.date.localeCompare(b.date));
  const todays = [...late, ...monthEvents.filter((e) => e.date === t && !e.done)];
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
              : <LinkButton href="/quick?new=1" size="lg">{cost ? '＋ 新增一列（記成本）' : '＋ 新增一列'}</LinkButton>}
            {features.quotations && <LinkButton href="/quotations/new" size="lg" variant="teal">＋ 新增報價</LinkButton>}
          </>
        )}
      />
      <InstallTip />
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

      {/* 手機上「今日待辦」排第一個（每天打開先看到要做什麼）；電腦版維持原本的排列 */}
      <div className="flex flex-col">
      <Card className="mb-4">
        <CardHeader
          title={`本月快速報價表（${Number(m.slice(5))} 月）`}
          sub={coreSuppliers.length > 1 ? `${coreSuppliers.map((s) => s.name).join('、')}的價格並排；點一筆就能修改` : '點一筆就能修改'}
          actions={<LinkButton href="/quick" size="sm" variant="secondary">打開報價表 →</LinkButton>}
        />
        <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 lg:grid-cols-5">
          <Tile href="/quick" label="本月筆數" value={qc.total} />
          <Tile href="/quick?f=missing" label="還缺廠商價格" value={qc.missing} tone="amber" />
          {cost && coreSuppliers.length > 1 && coreSuppliers.map((s) => (
            <Tile key={s.id} href={`/quick?f=cheap-${s.id}`} label={`${s.name}比較便宜`} value={qc.cheaper[s.id] ?? 0} tone="green" />
          ))}
          <Tile href="/quick?f=nosell" label="還沒填賣價" value={qc.noSell} tone="amber" />
        </div>
        {quick.rows.length ? (
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {quick.rows.slice(0, 5).map((r) => <RecentRow key={r.id} r={r} suppliers={coreSuppliers} cost={cost} />)}
            {quick.rows.length > 5 && <Link href="/quick" className="block px-4 py-2 text-center text-xs text-blue-700 hover:bg-blue-50/50">看本月全部 {quick.rows.length} 筆 →</Link>}
          </div>
        ) : (
          <div className="border-t border-slate-100 px-4 py-6 text-center text-sm text-slate-400">
            這個月還沒有資料
            <div className="mt-2"><LinkButton href="/quick?new=1" size="sm">＋ 新增一列</LinkButton></div>
          </div>
        )}
      </Card>

      {lite && (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="今日待辦事項" value={todays.length} tone={todays.length ? 'amber' : 'slate'} href={`/calendar?view=day&date=${t}`} sub="點開看今天的行事曆" />
          <div className="col-span-2 flex items-center rounded-lg border border-dashed border-slate-300 px-4 py-3 text-xs text-slate-500 md:col-span-3">
            成交、出貨、請款、廠商結帳的數字，等開始成交後會自動出現在這裡（目前只記成本）。
          </div>
        </div>
      )}
      <div className={cn('mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6', lite && 'hidden')}>
        <Stat label="今日待辦事項" value={todays.length} tone={todays.length ? 'amber' : 'slate'} href={`/calendar?view=day&date=${t}`} sub="點開看今天的行事曆" />
        <Stat label={features.inquiries ? '本月詢價數' : '本月新增貨物'} value={d.counts.month_inquiries} tone="blue" href={features.inquiries ? `/inquiries?from=${ms}&to=${me}` : '/quick'} sub={`待報價 ${d.counts.need_quote}・等回覆 ${d.counts.awaiting}`} />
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
        <Stat label={`${Number(m.slice(5))} 月營收（分幣別）`} tone="teal" href={`/reports?r=monthly&from=${ms}&to=${me}`}
          value={<ByCurrency list={d.money.byCurrency} label="本月營收各幣別" />} sub={twdNote(d.money.byCurrency, d.money.revenue_twd, d.money.n)} />
        {cost && <Stat label={`${Number(m.slice(5))} 月成本（分幣別）`} href={`/reports?r=monthly&from=${ms}&to=${me}`}
          value={<ByCurrency list={d.money.costByCurrency} label="本月成本各幣別" />} sub={twdNote(d.money.costByCurrency, d.money.cost_twd, d.money.n)} />}
        {cost && <Stat label={`${Number(m.slice(5))} 月毛利（換算台幣）`} tone={D(d.money.profit_twd ?? 0).lt(0) ? 'red' : 'green'} value={fmtMoney(d.money.profit_twd, 'TWD')} href={`/reports?r=monthly&from=${ms}&to=${me}`}
          sub={`毛利率 ${fmtPct(d.money.margin)}・照各筆匯率換算台幣`} />}
      </div>

      <div className="mb-4 grid gap-4 max-lg:contents lg:grid-cols-3">
        <Card className="max-lg:order-first max-lg:mb-4">
          <CardHeader title={`今日待辦（${todays.length}）`} sub={late.length ? `含 ${late.length} 件過期還沒完成` : undefined} actions={<NewEventButton size="sm" label="＋ 待辦" />} />
          <div className="space-y-1.5 p-3">
            {todays.map((e) => e.date < t ? (
              <div key={e.key} className="flex items-start gap-1.5">
                <span className="mt-1 shrink-0 rounded bg-red-100 px-1 text-[11px] font-medium text-red-700">逾期 {md(e.date)}</span>
                <div className="min-w-0 flex-1"><EventChip e={plain(e)} /></div>
              </div>
            ) : <EventChip key={e.key} e={plain(e)} />)}
            {!todays.length && <Empty>今天沒有待辦事項</Empty>}
          </div>
        </Card>
        <Card className="max-lg:mb-4">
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
        <Card className="max-lg:mb-4">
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
      </div>
    </>
  );
}
