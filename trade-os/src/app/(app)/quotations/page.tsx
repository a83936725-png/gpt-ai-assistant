import Link from 'next/link';
import { ExternalLink, Pencil, X } from 'lucide-react';
import { canViewCost, requireUser, type SessionUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { DIRECTIONS, QUOTATION_STATUS } from '@/lib/constants';
import { fmtMoney, fmtPct } from '@/lib/format';
import { isDate, today } from '@/lib/dates';
import { getSettings } from '@/lib/settings';
import { isUuid } from '@/lib/validate';
import { quotationView } from '@/lib/queries/quotations';
import {
  Alert, Card, Empty, FilterBar, FilterInput, FilterSelect, LinkButton, PageHeader, StatusBadge, TableWrap, Pager, btnClass,
} from '@/components/ui';
import { ClosePanelOnEscape, PreviewRow } from '@/components/list-preview';
import { SavedQuotePreview } from '@/components/quote-preview';
import { ConvertButton, QuotationStatusControl } from '@/components/quotation-client';

export const metadata = { title: '報價管理' };

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const cost = canViewCost(user);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = ['q.deleted_at is null'];
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (sp.q?.trim()) { const k = p(`%${sp.q.trim()}%`); where.push(`(q.quotation_no ilike ${k} or v.customer_name ilike ${k} or v.product_name ilike ${k} or v.origin ilike ${k} or v.destination ilike ${k} or i.inquiry_no ilike ${k})`); }
  if (sp.status && QUOTATION_STATUS[sp.status]) where.push(`q.status = ${p(sp.status)}`);
  if (sp.direction) where.push(`v.direction = ${p(sp.direction)}`);
  if (sp.transport) where.push(`v.transport_mode = ${p(sp.transport)}`);
  if (isDate(sp.from)) where.push(`v.quote_date >= ${p(sp.from)}`);
  if (isDate(sp.to)) where.push(`v.quote_date <= ${p(sp.to)}`);
  const base = `from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
    join inquiries i on i.id = q.inquiry_id left join suppliers s on s.id = v.selected_supplier_id where ${where.join(' and ')}`;
  const [rows, count, settings] = await Promise.all([
    db.q<any>(`select q.*, v.quote_date, v.valid_until, v.customer_name, v.product_name, v.direction, v.transport_mode, v.origin, v.destination,
        v.total_amount, v.currency, v.est_profit, v.est_margin, s.name as supplier_name, i.inquiry_no ${base}
        order by v.quote_date desc, q.quotation_no desc limit 50 offset ${(page - 1) * 50}`, params),
    db.one<{ n: number }>(`select count(*)::int as n ${base}`, params),
    getSettings(),
  ]);
  const view = isUuid(sp.view) ? sp.view : null;
  const qs = (extra: Record<string, string | null>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...extra })) if (v) u.set(k, v);
    const str = u.toString();
    return str ? `?${str}` : '?';
  };
  const closeHref = `/quotations${qs({ view: null })}`;
  const compact = !!view;
  return (
    <>
      <PageHeader title="報價管理" sub={`共 ${count?.n ?? 0} 張報價單（可查詢所有歷史報價）`} actions={<LinkButton href="/quotations/new" variant="teal">＋ 新增報價</LinkButton>} />
      <FilterBar>
        <FilterInput name="q" label="關鍵字" value={sp.q} placeholder="報價/詢價編號、客戶、品名、地點" />
        <FilterSelect name="status" label="狀態" value={sp.status} options={Object.entries(QUOTATION_STATUS).map(([k, v]) => [k, v.label])} />
        <FilterSelect name="direction" label="進出口" value={sp.direction} options={Object.entries(DIRECTIONS)} />
        <FilterSelect name="transport" label="運輸方式" value={sp.transport} options={settings.transport_modes.map((m) => [m, m])} />
        <FilterInput name="from" label="日期從" type="date" value={sp.from} />
        <FilterInput name="to" label="日期到" type="date" value={sp.to} />
      </FilterBar>
      <p className="mb-2 text-xs text-slate-500">點一下任一列，右邊就會出現報價單預覽，可以直接列印、複製文字、標記已發送、轉成交。</p>
      <div className={compact ? 'grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,540px)]' : ''}>
        <Card className="min-w-0 self-start">
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>報價單號</th>{!compact && <th>報價日期</th>}{!compact && <th>有效期限</th>}<th>客戶</th><th>品名</th>{!compact && <th>方向／運輸</th>}{!compact && <th>版本</th>}<th className="num">報價金額</th>{cost && !compact && <th>採用廠商</th>}{cost && <th className="num">毛利率</th>}<th>狀態</th></tr></thead>
              <tbody>{rows.map((q) => (
                <PreviewRow key={q.id} href={`/quotations${qs({ view: q.id })}`} active={q.id === view}>
                  <td className="whitespace-nowrap"><Link className="link font-medium" scroll={false} href={`/quotations${qs({ view: q.id })}`} aria-label={`預覽 ${q.quotation_no}`}>{q.quotation_no}</Link></td>
                  {!compact && <td className="whitespace-nowrap">{q.quote_date}</td>}{!compact && <td>{q.valid_until ?? '—'}</td>}<td className="min-w-20">{q.customer_name}</td><td className="max-w-56 truncate">{q.product_name}</td>
                  {!compact && <td className="whitespace-nowrap">{DIRECTIONS[q.direction]}・{q.transport_mode}</td>}{!compact && <td>v{q.current_version}</td>}
                  <td className="num">{fmtMoney(q.total_amount, q.currency)}</td>
                  {cost && !compact && <td>{q.supplier_name ?? '—'}</td>}
                  {cost && <td className="num">{fmtPct(q.est_margin)}</td>}
                  <td><StatusBadge map={QUOTATION_STATUS} value={q.status} /></td>
                </PreviewRow>
              ))}</tbody>
            </table>
            {!rows.length && <Empty>沒有符合的報價</Empty>}
          </TableWrap>
          <Pager page={page} pages={Math.ceil((count?.n ?? 0) / 50)} params={sp} />
        </Card>
        {view && <QuotationPanel id={view} user={user} closeHref={closeHref} />}
      </div>
    </>
  );
}

/** 右側預覽（手機：整頁蓋上來，左上角關閉） */
async function QuotationPanel({ id, user, closeHref }: { id: string; user: SessionUser; closeHref: string }) {
  const view = await quotationView(id, null, user);
  const close = (
    <Link href={closeHref} scroll={false} aria-label="關閉預覽" title="關閉（Esc）" className="grid size-8 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X size={18} /></Link>
  );
  return (
    <aside aria-label="報價單預覽" className="fixed inset-0 z-40 overflow-y-auto bg-slate-50 p-3 xl:sticky xl:inset-auto xl:top-16 xl:z-auto xl:max-h-[calc(100vh-5rem)] xl:self-start xl:rounded-lg xl:border xl:border-slate-200 xl:bg-white xl:p-4">
      <ClosePanelOnEscape href={closeHref} />
      {!view || view.q.deleted_at ? (
        <div className="flex items-start justify-between gap-2"><p className="text-sm text-slate-500">找不到這張報價單（可能已刪除）。</p>{close}</div>
      ) : (
        <>
          <div className="mb-2 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-base font-semibold">{view.q.quotation_no}<span className="text-xs font-normal text-slate-500">v{view.v.version_no}（最新）</span><StatusBadge map={QUOTATION_STATUS} value={view.q.status} /></div>
              <div className="truncate text-xs text-slate-500">{view.v.customer_name}・{view.v.product_name}・詢價 <Link className="link" href={`/inquiries/${view.q.inquiry_id}`}>{view.q.inquiry_no}</Link></div>
            </div>
            {close}
          </div>
          {view.order && <Alert tone="green" className="mb-2">已轉為成交案件 <Link className="link font-medium" href={`/orders/${view.order.id}`}>{view.order.order_no}</Link>。</Alert>}
          {view.editable && (
            <div className="mb-3 space-y-2 rounded-md border border-slate-200 bg-white p-2.5">
              <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-500">狀態</span><QuotationStatusControl id={id} status={view.q.status} /></div>
              <div className="flex flex-wrap items-center gap-1.5">
                <ConvertButton size="sm" label="轉成交" quotationId={id} versions={view.versions.map((x) => x.version_no)} current={view.q.current_version}
                  suppliers={view.convertSuppliers} defaultSupplierId={view.defSupplier} defaultQuoteId={view.defQuote} today={today()} showCost={view.cost} />
                <Link className={btnClass('secondary', 'sm')} href={`/quotations/${id}/revise`}><Pencil size={14} />修改（另存新版）</Link>
                <Link className={btnClass('ghost', 'sm')} href={`/quotations/${id}`}><ExternalLink size={14} />開啟完整頁面</Link>
              </div>
            </div>
          )}
          {!view.editable && <div className="mb-2"><Link className={btnClass('ghost', 'sm')} href={`/quotations/${id}`}><ExternalLink size={14} />開啟完整頁面（版本紀錄）</Link></div>}
          <SavedQuotePreview quotationId={id} versionNo={view.v.version_no} q={{ quotation_no: view.q.quotation_no }} v={view.clientV} company={view.company} brand={view.brand}
            canCost={view.cost} initialStyle={view.style} canSaveDefault={user.role === 'admin'} />
        </>
      )}
    </aside>
  );
}
