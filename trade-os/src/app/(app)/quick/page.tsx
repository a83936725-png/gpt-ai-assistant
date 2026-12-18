import Link from 'next/link';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { addMonths, currentMonth, isMonth } from '@/lib/dates';
import { getSettings } from '@/lib/settings';
import { quickPickLists, quickSheet } from '@/lib/queries/quick';
import { isUuid } from '@/lib/validate';
import { PageHeader, btnClass, cn } from '@/components/ui';
import { QuickSheet, type QuickSupplier } from '@/components/quick-sheet';

export const metadata = { title: '快速報價表' };

export default async function QuickPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const showCost = canViewCost(user);
  const [suppliers, settings, picks] = await Promise.all([
    db.q<QuickSupplier>('select id, name, is_core from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
    getSettings(),
    quickPickLists(),
  ]);
  const core = suppliers.filter((s) => s.is_core);
  const tab = sp.tab && (isUuid(sp.tab) || ['other', 'none', 'all'].includes(sp.tab)) ? sp.tab : core[0]?.id ?? 'all';
  const monthParam = sp.month === 'all' ? 'all' : isMonth(sp.month) ? sp.month : currentMonth();
  const { rows, month } = await quickSheet({ tab, month: monthParam, q: sp.q, showCost });
  const tabs: [string, string][] = [...core.map((s) => [s.id, s.name] as [string, string]), ['other', '其他廠商'], ['none', '未指定'], ['all', '全部']];
  const title = tabs.find(([v]) => v === tab)?.[1] ?? '全部';
  const href = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ tab, month: monthParam, q: sp.q, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/quick?${q.toString()}`;
  };
  const m = month ?? currentMonth();
  const [y, mo] = m.split('-');

  return (
    <>
      <PageHeader
        title="快速報價表"
        sub="跟 Excel 一樣一列一筆：客戶、品名、詢價時間、提貨時間、貨重／材積、進口／出口、ETA、賣價。點一列就能修改。"
        actions={<a href={`/api/export/quick?${new URLSearchParams({ tab, month: monthParam, ...(sp.q ? { q: sp.q } : {}) })}`} className={btnClass('secondary', 'sm')}><Download size={14} />下載 Excel</a>}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="廠商">
          {tabs.map(([v, l]) => (
            <Link key={v} role="tab" aria-selected={v === tab} href={href({ tab: v })}
              className={cn('inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium transition-colors',
                v === tab ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50')}>{l}</Link>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1 text-sm">
          <Link aria-label="上個月" href={href({ month: addMonths(m, -1) })} className={btnClass('ghost', 'sm')}><ChevronLeft size={16} /></Link>
          <span className="min-w-24 text-center font-medium">{monthParam === 'all' ? '全部月份' : `${y} 年 ${Number(mo)} 月`}</span>
          <Link aria-label="下個月" href={href({ month: addMonths(m, 1) })} className={btnClass('ghost', 'sm')}><ChevronRight size={16} /></Link>
          {monthParam !== currentMonth() && <Link href={href({ month: currentMonth() })} className={btnClass('secondary', 'sm')}>本月</Link>}
          {monthParam !== 'all' && <Link href={href({ month: 'all' })} className={btnClass('ghost', 'sm')}>全部月份</Link>}
        </div>
      </div>
      <form action="/quick" className="mb-3 flex gap-2">
        <input type="hidden" name="tab" value={tab} />
        <input type="hidden" name="month" value={monthParam} />
        <input name="q" autoComplete="off" spellCheck={false} aria-label="搜尋快速報價表" defaultValue={sp.q ?? ''} placeholder="找客戶、品名、詢價編號" className="h-9 w-full max-w-xs rounded-md border border-slate-300 bg-white px-2.5 text-sm" />
        <button type="submit" className={btnClass('secondary', 'sm')}>搜尋</button>
      </form>
      <QuickSheet
        title={monthParam === 'all' ? title : `${title}（${Number(mo)} 月）`}
        rows={rows}
        suppliers={suppliers}
        defaultSupplierId={isUuid(tab) ? tab : null}
        showCost={showCost}
        transportModes={settings.transport_modes.length ? settings.transport_modes : ['海運']}
        rates={{ TWD: '1', CNY: settings.default_rates.CNY, USD: settings.default_rates.USD }}
        customers={picks.customers}
        products={picks.products}
        canAdd
      />
      <p className="mt-3 text-xs text-slate-500">
        {showCost ? '進口／出口欄顯示廠商報的成本；' : '進口／出口欄的 ✓ 表示方向；'}
        賣價欄有藍色連結的是正式報價單金額。要比價、上傳貨物照片、做正式報價單或成交，按每列最右邊的箭頭開啟詳細頁。
      </p>
    </>
  );
}
