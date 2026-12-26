import Link from 'next/link';
import { canViewCost, requireUser } from '@/lib/auth';
import { addDays, addMonths, isDate, monthEnd, monthStart, startOfWeek, today } from '@/lib/dates';
import { EVENT_TYPES } from '@/lib/constants';
import { calendarEvents, type CalEvent } from '@/lib/domain/calendar';
import { Card, PageHeader, btnClass, cn } from '@/components/ui';
import { EventChip, NewEventButton } from '@/components/calendar-client';

export const metadata = { title: '行事曆' };

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const COST_TYPES = ['ap_reconcile', 'ap_pay', 'settlement_day'];

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const cost = canViewCost(user);
  const sp = await searchParams;
  const t = today();
  const view = ['month', 'week', 'day'].includes(sp.view) ? sp.view : 'month';
  const date = isDate(sp.date) ? sp.date : t;
  const hide = new Set((sp.hide ?? '').split(',').filter(Boolean));

  let start: string; let end: string; let prev: string; let next: string; let title: string;
  if (view === 'month') {
    const m = date.slice(0, 7);
    start = startOfWeek(monthStart(m));
    end = addDays(startOfWeek(monthEnd(m)), 6);
    prev = `${addMonths(m, -1)}-01`; next = `${addMonths(m, 1)}-01`;
    title = `${m.slice(0, 4)} 年 ${Number(m.slice(5))} 月`;
  } else if (view === 'week') {
    start = startOfWeek(date); end = addDays(start, 6);
    prev = addDays(start, -7); next = addDays(start, 7);
    title = `${start} ~ ${end}`;
  } else {
    start = date; end = date; prev = addDays(date, -1); next = addDays(date, 1);
    title = `${date}（星期${WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()]}）`;
  }
  const all = await calendarEvents(start, end, { cost, today: t });
  const events = all.filter((e) => !hide.has(e.type));
  const byDate = new Map<string, CalEvent[]>();
  for (const e of events) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  const link = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ view, date, hide: sp.hide, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/calendar?${q}`;
  };
  const toggleHide = (type: string) => {
    const h = new Set(hide);
    if (h.has(type)) h.delete(type); else h.add(type);
    return link({ hide: [...h].join(',') || undefined });
  };
  const days: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  const types = Object.entries(EVENT_TYPES).filter(([k]) => cost || !COST_TYPES.includes(k));
  const plain = (e: CalEvent) => JSON.parse(JSON.stringify(e));

  return (
    <>
      <PageHeader
        title="行事曆"
        sub="請款、收款、出貨、到貨、報價到期、結帳與付款日期會自動出現；也可以新增自訂待辦（可重複、可設定 Email 提醒）"
        actions={<NewEventButton date={view === 'day' ? date : undefined} />}
      />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Link className={btnClass('secondary', 'sm')} href={link({ date: prev })}>‹ 上一{view === 'month' ? '月' : view === 'week' ? '週' : '天'}</Link>
          <Link className={btnClass('secondary', 'sm')} href={link({ date: t })}>今天</Link>
          <Link className={btnClass('secondary', 'sm')} href={link({ date: next })}>下一{view === 'month' ? '月' : view === 'week' ? '週' : '天'} ›</Link>
          <span className="ml-2 text-base font-semibold">{title}</span>
        </div>
        <div className="flex rounded-md border border-slate-300 bg-white p-0.5">
          {[['month', '月'], ['week', '週'], ['day', '日']].map(([v, l]) => (
            <Link key={v} href={link({ view: v })} className={cn('rounded px-3 py-1 text-sm', view === v ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100')}>{l}</Link>
          ))}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-1">
        {types.map(([k, v]) => (
          <Link key={k} href={toggleHide(k)} className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs', hide.has(k) ? 'border-slate-200 bg-white text-slate-400 line-through' : v.color)}>
            <span className={cn('h-2 w-2 rounded-full', v.dot)} />{v.label}
          </Link>
        ))}
      </div>

      {view === 'month' && (
        <>
        {/* 手機：一天一天往下列（只列這個月有事的日子，今天一定列出來），不用在小格子裡找 */}
        <Card className="divide-y divide-slate-100 sm:hidden" data-testid="calendar-agenda">
          {days.filter((d) => d.slice(0, 7) === date.slice(0, 7) && ((byDate.get(d) ?? []).length > 0 || d === t)).map((d) => {
            const list = byDate.get(d) ?? [];
            return (
              <div key={d} className={cn('flex gap-3 px-3 py-2.5', d === t && 'bg-blue-50/60')}>
                <Link href={link({ view: 'day', date: d })} className="w-12 shrink-0 text-center">
                  <div className={cn('mx-auto flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold', d === t ? 'bg-blue-600 text-white' : 'text-slate-700')}>{Number(d.slice(8))}</div>
                  <div className="text-[11px] text-slate-500">{d === t ? '今天' : `星期${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}`}</div>
                </Link>
                <div className="min-w-0 flex-1 space-y-1">
                  {list.map((e) => <EventChip key={e.key} e={plain(e)} />)}
                  {!list.length && <div className="py-1.5 text-xs text-slate-400">今天沒有事項</div>}
                </div>
              </div>
            );
          })}
          {!days.some((d) => d.slice(0, 7) === date.slice(0, 7) && (byDate.get(d) ?? []).length > 0) && (
            <div className="py-6 text-center text-sm text-slate-400">這個月沒有事項</div>
          )}
        </Card>
        <Card className="hidden overflow-hidden sm:block">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-medium text-slate-500">
            {WEEK.map((w) => <div key={w} className="py-1.5">{w}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const list = byDate.get(d) ?? [];
              const out = d.slice(0, 7) !== date.slice(0, 7);
              return (
                <div key={d} className={cn('min-h-24 border-b border-r border-slate-100 p-1 sm:min-h-28', out && 'bg-slate-50/70')}>
                  <Link href={link({ view: 'day', date: d })} className={cn('mb-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs', d === t ? 'bg-blue-600 font-bold text-white' : out ? 'text-slate-300' : 'text-slate-600 hover:bg-slate-100')}>{Number(d.slice(8))}</Link>
                  <div className="space-y-0.5">
                    {list.slice(0, 4).map((e) => <EventChip key={e.key} e={plain(e)} compact />)}
                    {list.length > 4 && <Link href={link({ view: 'day', date: d })} className="block text-[11px] text-blue-700">還有 {list.length - 4} 項…</Link>}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        </>
      )}

      {view === 'week' && (
        <div className="grid gap-2 md:grid-cols-7">
          {days.map((d, i) => (
            <Card key={d} className={cn('p-2', d === t && 'ring-2 ring-blue-500')}>
              <Link href={link({ view: 'day', date: d })} className="mb-1 block text-xs font-medium text-slate-600">星期{WEEK[i]}・{d.slice(5)}</Link>
              <div className="space-y-1">
                {(byDate.get(d) ?? []).map((e) => <EventChip key={e.key} e={plain(e)} />)}
                {!(byDate.get(d) ?? []).length && <div className="py-3 text-center text-xs text-slate-300">—</div>}
              </div>
            </Card>
          ))}
        </div>
      )}

      {view === 'day' && (
        <Card className="p-4">
          <div className="space-y-2">
            {events.map((e) => <EventChip key={e.key} e={plain(e)} />)}
            {!events.length && <div className="py-8 text-center text-sm text-slate-400">這天沒有事項</div>}
          </div>
          <div className="mt-4"><NewEventButton date={date} label="＋ 在這天新增待辦" size="sm" /></div>
        </Card>
      )}
    </>
  );
}
