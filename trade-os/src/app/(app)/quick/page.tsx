import Link from 'next/link';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { addMonths, currentMonth, isMonth } from '@/lib/dates';
import { appName, getSettings } from '@/lib/settings';
import { followupDays, quickPickLists, quickRules, quickSheet } from '@/lib/queries/quick';
import { demoSummary } from '@/lib/queries/demo';
import { ensureAutoDemo } from '@/lib/domain/demo';
import { runPendingRecalc } from '@/lib/domain/recalc';
import { DemoClearButton, DemoLoadButton } from '@/components/demo-client';
import { PageHeader, btnClass } from '@/components/ui';
import { QuickSheet, type QuickSupplier } from '@/components/quick-sheet';

export const metadata = { title: '快速報價表' };

export default async function QuickPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  // 正式網站第一次由管理者打開時，自動放一次示範資料（清除後不會再放）
  await ensureAutoDemo(user);
  // 系統更新改了計費規則（例如海快照海運算）時，還沒報價、沒成交的價格依新的計費重量重算一次
  await runPendingRecalc(user);
  const sp = await searchParams;
  const showCost = canViewCost(user);
  const [suppliers, settings, picks, demo, anyRow, waitDays] = await Promise.all([
    // 表上並排的廠商：核心廠商（范范、小小…）
    db.q<QuickSupplier>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name'),
    getSettings(),
    quickPickLists(),
    demoSummary(),
    db.one<{ yes: boolean }>('select exists (select 1 from inquiries where deleted_at is null) as yes'),
    followupDays(),
  ]);
  const monthParam = sp.month === 'all' ? 'all' : isMonth(sp.month) ? sp.month : currentMonth();
  const modes = settings.transport_modes.length ? settings.transport_modes : ['海運'];
  const [{ rows, month }, rules] = await Promise.all([
    quickSheet({ month: monthParam, q: sp.q, showCost }),
    // 沒有成本權限的人只拿到賣價用的計費規則
    quickRules(modes, showCost ? suppliers.map((s) => s.id) : []),
  ]);
  const href = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ month: monthParam, q: sp.q, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/quick?${q.toString()}`;
  };
  const m = month ?? currentMonth();
  const [y, mo] = m.split('-');
  const names = suppliers.map((s) => s.name).join('、') || '廠商';
  const title = `${suppliers.map((s) => s.name).join('／') || '廠商'} 價格`;

  return (
    <>
      <PageHeader
        title="快速報價表"
        sub={(
          <>
            <span className="sm:hidden">點一筆就能修改、上傳貨物照片。</span>
            <span className="hidden sm:inline">{showCost
              ? <>一列一筆貨：填貨重，{names}一公斤多少錢並排填在同一列，系統標出哪家比較便宜。點一列就能修改、上傳照片或明細表。</>
              : <>一列一筆貨：填客戶、品名、貨重和賣價；{names}有沒有報價會打勾。點一列就能修改、上傳照片或明細表。</>}</span>
          </>
        )}
        actions={(
          <a href={`/api/export/quick?${new URLSearchParams({ month: monthParam, ...(sp.q ? { q: sp.q } : {}) })}`} aria-label="下載 Excel" title="下載 Excel" className={btnClass('secondary', 'sm')}>
            <Download size={14} /><span className="hidden sm:inline">下載 Excel</span>
          </a>
        )}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form action="/quick" className="flex gap-2">
          <input type="hidden" name="month" value={monthParam} />
          <input name="q" autoComplete="off" spellCheck={false} aria-label="搜尋快速報價表" defaultValue={sp.q ?? ''} placeholder="找客戶、品名" className="h-9 w-full max-w-xs rounded-md border border-slate-300 bg-white px-2.5 text-base sm:text-sm" />
          <button type="submit" className={btnClass('secondary', 'sm')}>搜尋</button>
        </form>
        <div className="ml-auto flex items-center gap-1 text-sm">
          <Link aria-label="上個月" href={href({ month: addMonths(m, -1) })} className={btnClass('ghost', 'sm')}><ChevronLeft size={16} /></Link>
          <span className="min-w-24 text-center font-medium">{monthParam === 'all' ? '全部月份' : `${y} 年 ${Number(mo)} 月`}</span>
          <Link aria-label="下個月" href={href({ month: addMonths(m, 1) })} className={btnClass('ghost', 'sm')}><ChevronRight size={16} /></Link>
          {monthParam !== currentMonth() && <Link href={href({ month: currentMonth() })} className={btnClass('secondary', 'sm')}>本月</Link>}
          {monthParam !== 'all' && <Link href={href({ month: 'all' })} className={btnClass('ghost', 'sm')}>全部月份</Link>}
        </div>
      </div>
      {demo.n > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>
            這裡有 {demo.n} 筆<b>示範資料</b>（編號「示範-」開頭、客戶名稱有「（示範）」）。看完可以一鍵清除，你自己輸入的資料不受影響。
            {demo.month && monthParam !== 'all' && monthParam !== demo.month && (
              <> 示範資料在 <Link className="link font-medium" href={href({ month: demo.month })}>{Number(demo.month.slice(5))} 月</Link>。</>
            )}
          </span>
          {user.role === 'admin' && <DemoClearButton />}
        </div>
      )}
      {!anyRow?.yes && user.role === 'admin' && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-3 text-sm text-slate-700">
          <div>
            <div className="font-medium text-slate-900">第一次用？先放幾筆示範資料看看</div>
            <div className="mt-0.5 text-xs text-slate-500">范范、小小的價格怎麼並排、哪家比較便宜、貨物照片長什麼樣子。看完可以一鍵清除。</div>
          </div>
          <DemoLoadButton />
        </div>
      )}
      <QuickSheet
        title={monthParam === 'all' ? title : `${title}（${Number(mo)} 月）`}
        rows={rows}
        suppliers={suppliers}
        showCost={showCost}
        transportModes={modes}
        rules={rules}
        currentUserId={user.id}
        validityDays={settings.quotation.validity_days || 7}
        rates={{ TWD: '1', CNY: settings.default_rates.CNY, USD: settings.default_rates.USD }}
        customers={picks.customers}
        products={picks.products}
        canAdd
        quotations={settings.features.quotations}
        marginAlert={showCost ? settings.margin_alert : null}
        followupDays={waitDays}
        brand={appName(settings)}
      />
      <p className="mt-3 text-xs text-slate-500">
        {showCost ? `${names}欄是一公斤多少錢（NT$55/kg），下面小字是乘上計費重量的約合總金額；綠色打勾的是換算台幣後比較便宜的那家。` : `${names}欄的 ✓ 表示那家已經報價。`}
        每列右邊的「複製給客戶」是給客戶的 LINE 文字（不含廠商和成本）；修改、複製一列、預覽報價單、詳細頁（價格修改紀錄）在「更多」裡。
      </p>
    </>
  );
}
