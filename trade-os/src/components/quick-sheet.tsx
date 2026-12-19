'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Eye, Pencil, Plus, ExternalLink, FileText, X } from 'lucide-react';
import { saveQuickRow } from '@/actions/quick';
import { softDelete } from '@/actions/master';
import { INQUIRY_STATUS } from '@/lib/constants';
import { fmtMoney, fmtNum } from '@/lib/format';
import { cheapestOf, missingPrice, missingSell, quickCounts, toTwdAmount } from '@/lib/quick-cost';
import type { QuickPhoto, QuickRow } from '@/lib/queries/quick';
import { Badge, Button, Field, Input, Textarea, cn } from './ui';
import { ErrorText, FileUploader, uploadFile, useAction, useTouchDevice } from './client';
import { Chips, DateQuick, Segmented, todayTaipei } from './quick';
import { QuickRowPreview } from './quote-preview';

/** 表上並排的廠商（范范、小小…） */
export interface QuickSupplier { id: string; name: string }

/** 手機（窄螢幕）改用卡片顯示，表格太寬 */
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 767px)');
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

const md = (d: string | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');
const trim = (v: string | number | null | undefined, dp: number) => (v === null || v === undefined || v === '' ? '' : fmtNum(v, dp, true));
const CURRENCIES: [string, string][] = [['TWD', '台幣 TWD'], ['CNY', '人民幣 CNY'], ['USD', '美元 USD']];

/** 「貨重 / 材積」欄：350 KG / 2.3 CBM（5 件） */
function cargoText(r: QuickRow) {
  const parts = [];
  if (r.weight_kg != null && Number(r.weight_kg) > 0) parts.push(`${trim(r.weight_kg, 3)} KG`);
  if (r.cbm != null && Number(r.cbm) > 0) parts.push(`${trim(r.cbm, 4)} CBM`);
  return parts.join(' / ');
}

/** 一家廠商的價格格子：便宜的那家打勾；沒有成本權限只看得到「有沒有報價」 */
function PriceCell({ r, s, cheapest, showCost }: { r: QuickRow; s: QuickSupplier; cheapest: string | null; showCost: boolean }) {
  if (!showCost) return r.quoted.includes(s.id) ? <span className="text-teal-700">✓ 已報價</span> : <span className="text-slate-300">—</span>;
  const c = r.costs?.[s.id];
  if (!c) return <span className="text-slate-300">—</span>;
  const best = cheapest === s.id;
  return (
    <span className={cn('inline-flex flex-col items-end', best && 'text-green-700')}>
      <span className="font-medium">{best && <span aria-label="比較便宜">✓ </span>}{fmtMoney(c.total, c.currency)}</span>
      {c.currency !== 'TWD' && toTwdAmount(c) && <span className="text-[11px] text-slate-400">≈ TWD {fmtNum(toTwdAmount(c)!, 0)}</span>}
    </span>
  );
}

/** 列上的貨物照片小縮圖：點開看原圖（不會觸發「編輯這一列」） */
function PhotoStrip({ photos, max = 3, size = 'h-9 w-9' }: { photos: QuickPhoto[]; max?: number; size?: string }) {
  if (!photos.length) return null;
  const more = photos.length - max;
  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {photos.slice(0, max).map((p) => (
        <a key={p.id} href={`/api/files/${p.id}`} target="_blank" rel="noreferrer" title={p.file_name} aria-label={`看照片 ${p.file_name}`}
          className={cn('block shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-50 hover:border-blue-400', size)}>
          <img src={`/api/files/${p.id}?v=thumb`} alt="" loading="lazy" className="h-full w-full object-cover" />
        </a>
      ))}
      {more > 0 && <span className="text-[11px] text-slate-500">+{more}</span>}
    </div>
  );
}

/** 還沒有正式報價單、也還沒成交／取消的列，可以直接做報價單 */
const canQuote = (r: QuickRow) => !r.quotation_id && ['pending_cost', 'costed', 'quoted', 'awaiting_customer'].includes(r.status);

function sellCell(r: QuickRow) {
  if (r.quote_total != null) {
    return <Link href={`/quotations/${r.quotation_id}`} className="font-medium text-blue-700 hover:underline" title={`正式報價單 ${r.quotation_no}`}>{fmtMoney(r.quote_total, r.quote_currency)}</Link>;
  }
  if (r.sell_price != null) return <span className="font-medium">{fmtMoney(r.sell_price, r.sell_currency)}</span>;
  return null;
}

function EmptyRows({ text, onAll, bare }: { text: string; onAll?: () => void; bare?: boolean }) {
  return (
    <div className={cn('px-3 py-10 text-center text-sm text-slate-400', !bare && 'rounded-md border border-slate-200 bg-white')}>
      {text}
      {onAll && <div className="mt-2"><Button size="sm" variant="secondary" onClick={onAll}>看全部</Button></div>}
    </div>
  );
}

/** 「儲存，再新增一筆」帶到下一筆的欄位 */
type Seed = { customer_name: string; inquiry_date: string; direction: 'import' | 'export'; transport_mode: string; source: string };

export function QuickSheet({ title, rows, suppliers, showCost, transportModes, rates, customers, products, canAdd, quotations }: {
  title: string;
  rows: QuickRow[];
  suppliers: QuickSupplier[];
  showCost: boolean;
  transportModes: string[];
  rates: Record<string, string | null>;
  customers: { id: string; name: string }[];
  products: string[];
  canAdd: boolean;
  /** 報價單功能有沒有打開（系統設定 → 功能開關） */
  quotations: boolean;
}) {
  const [editing, setEditingRaw] = useState<string | null>(null);
  // 「儲存，再新增一筆」：帶入上一筆的客戶、日期，表單重新開一張
  const [seed, setSeed] = useState<Seed | null>(null);
  const [newKey, setNewKey] = useState(0);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const setEditing = (v: string | null) => { setSeed(null); setSavedMsg(null); setEditingRaw(v); };
  // 上方／首頁的「新增一列」連到 /quick?new=1：打開空白列後把 new=1 拿掉，下次再按一樣會打開
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // 首頁「最近幾筆」連到 /quick?edit=<id>：直接打開那一列
  useEffect(() => {
    const isNew = sp.get('new') === '1';
    const edit = sp.get('edit');
    if (!isNew && !edit) return;
    if (isNew && canAdd) { setSeed(null); setSavedMsg(null); setEditingRaw('new'); }
    if (edit && rows.some((r) => r.id === edit)) {
      setEditingRaw(edit);
      setTimeout(() => document.getElementById(`row-${edit}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
    }
    const rest = new URLSearchParams(sp.toString());
    rest.delete('new');
    rest.delete('edit');
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [sp, canAdd, router, pathname, rows]);
  // 篩選：全部／還缺廠商價格／哪家比較便宜／還沒填賣價（首頁的連結會帶 ?f=missing）
  const [filter, setFilter] = useState<string>(() => sp.get('f') ?? 'all');
  const [previewing, setPreviewing] = useState<QuickRow | null>(null);
  // 新增的列已經存好、但有照片沒傳成功時，改打開那一列並顯示提醒
  const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);
  const narrow = useNarrow();
  const ids = suppliers.map((s) => s.id);
  const cheapest = (r: QuickRow) => (showCost && r.costs ? cheapestOf(r.costs, ids) : null);
  const cols = 9 + suppliers.length;
  const counts = quickCounts(rows, ids, showCost);
  const filters: { key: string; label: string; n: number; test: (r: QuickRow) => boolean }[] = [
    { key: 'all', label: '全部', n: counts.total, test: () => true },
    { key: 'missing', label: '還缺廠商價格', n: counts.missing, test: (r) => missingPrice(r, ids, showCost) },
    ...(showCost && suppliers.length > 1
      ? suppliers.map((s) => ({ key: `cheap-${s.id}`, label: `${s.name}比較便宜`, n: counts.cheaper[s.id] ?? 0, test: (r: QuickRow) => cheapest(r) === s.id }))
      : []),
    { key: 'nosell', label: '還沒填賣價', n: counts.noSell, test: missingSell },
  ];
  const active = filters.find((x) => x.key === filter) ?? filters[0];
  const shown = rows.filter(active.test);
  const editor = (r: QuickRow | null) => (
    <RowEditor
      key={r?.id ?? `new-${newKey}`}
      row={r}
      seed={r ? undefined : seed ?? undefined}
      onNext={(next, product) => { setSeed(next); setSavedMsg(`已儲存「${product}」，接著填下一筆（客戶、日期已經幫你帶好）`); setNewKey((k) => k + 1); }}
      suppliers={suppliers}
      showCost={showCost}
      transportModes={transportModes}
      rates={rates}
      customers={customers}
      products={products}
      quotations={quotations}
      notice={r && notice?.id === r.id ? notice.text : undefined}
      onSavedWithIssue={(id, text) => { setNotice({ id, text }); setEditing(id); }}
      onDone={() => setEditing(null)}
      onPreview={r && quotations ? () => setPreviewing(r) : undefined}
    />
  );
  const status = (r: QuickRow) => (r.status !== 'pending_cost' && r.status !== 'costed' ? <Badge tone={INQUIRY_STATUS[r.status]?.tone}>{INQUIRY_STATUS[r.status]?.label}</Badge> : null);
  const emptyText = rows.length === 0 ? '這個月還沒有資料，按「新增一列」開始記' : `沒有「${active.label}」的資料`;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {canAdd && editing !== 'new' && <Button onClick={() => setEditing('new')}><Plus size={16} />新增一列</Button>}
        {rows.length > 0 && (
          <div role="group" aria-label="篩選" className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 py-0.5 sm:ml-auto sm:flex-wrap sm:overflow-visible">
            {filters.map((x) => {
              const on = active.key === x.key;
              return (
                <button key={x.key} type="button" aria-pressed={on} onClick={() => setFilter(x.key)}
                  className={cn('inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors',
                    on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-blue-400 hover:text-blue-700',
                    !on && x.n === 0 && x.key !== 'all' && 'opacity-60')}>
                  {x.label}<span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', on ? 'bg-white/20' : 'bg-slate-100')}>{x.n}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {editing === 'new' && (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
          {savedMsg && <div role="status" className="mb-3 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">✓ {savedMsg}</div>}
          {editor(null)}
        </div>
      )}
      {narrow ? (
        <div className="space-y-2">
          <div className="rounded-md bg-navy-900 px-3 py-2 text-center text-sm font-semibold text-white">{title}</div>
          {shown.length === 0 && <EmptyRows text={emptyText} onAll={active.key !== 'all' ? () => setFilter('all') : undefined} />}
          {shown.map((r) => (
            <div key={r.id} id={`row-${r.id}`} className={cn('scroll-mt-16 rounded-lg border bg-white shadow-sm', editing === r.id ? 'border-blue-300' : 'border-slate-200')}>
              <button type="button" onClick={() => setEditing(editing === r.id ? null : r.id)} className="block w-full px-3 py-2.5 text-left text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{r.customer_name}<span className="mx-1 text-slate-300">｜</span>{r.product_name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-400">{r.inquiry_no}・{r.direction === 'import' ? '進口' : '出口'}{status(r)}</div>
                  </div>
                  <div className="flex shrink-0 items-start gap-1 text-right">
                    {sellCell(r) ?? <span className="text-xs text-slate-400">未填賣價</span>}
                    <ChevronDown size={16} aria-hidden className={cn('mt-0.5 text-slate-400 transition-transform', editing === r.id && 'rotate-180')} />
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1 text-xs text-slate-600">
                  <span><span className="text-slate-400">詢價 </span>{md(r.inquiry_date)}</span>
                  <span><span className="text-slate-400">提貨 </span>{md(r.pickup_date) || '—'}</span>
                  <span><span className="text-slate-400">ETA </span>{md(r.eta_date) || '—'}</span>
                  <span className="col-span-3">{cargoText(r) || '—'}{r.pieces ? `（${r.pieces} 件）` : ''}</span>
                </div>
                <div className={cn('mt-2 grid gap-1.5 text-xs', suppliers.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                  {suppliers.map((s) => (
                    <div key={s.id} className={cn('flex items-start justify-between gap-1 rounded-md border px-2 py-1.5', cheapest(r) === s.id ? 'border-green-300 bg-green-50' : 'border-slate-200 bg-slate-50')}>
                      <span className="font-medium text-slate-500">{s.name}</span>
                      <PriceCell r={r} s={s} cheapest={cheapest(r)} showCost={showCost} />
                    </div>
                  ))}
                </div>
              </button>
              {editing !== r.id && r.photos.length > 0 && <div className="px-3 pb-2.5"><PhotoStrip photos={r.photos} max={5} size="h-12 w-12" /></div>}
              {editing !== r.id && quotations && (
                <div className="flex justify-end border-t border-slate-100 px-2 py-1">
                  <button type="button" onClick={() => setPreviewing(r)} aria-label={`預覽 ${r.customer_name} ${r.product_name}`}
                    className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-blue-700 hover:bg-blue-50"><Eye size={14} aria-hidden />{r.quotation_id ? '預覽報價單' : '預覽（草稿）'}</button>
                </div>
              )}
              {editing === r.id && <div className="border-t border-blue-200 bg-blue-50/40 p-3">{editor(r)}</div>}
            </div>
          ))}
        </div>
      ) : (
      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white shadow-sm min-[1360px]:overflow-visible">
        {/* 寬螢幕放得下整張表時不用橫向捲動，編輯列下方的「儲存」才能固定在畫面底部 */}
        <table className="w-full min-w-[1040px] border-collapse text-sm">
          <thead>
            <tr><th colSpan={cols} className="rounded-t-lg border-b border-slate-300 bg-slate-50 py-2 text-center text-base font-semibold tracking-wide text-slate-800">{title}</th></tr>
            <tr className="bg-navy-900 text-left text-[13px] text-white">
              {['客戶', '品名', '詢價時間', '提貨時間', '貨重 / 材積', '進／出口'].map((h) => (
                <th key={h} className={cn('whitespace-nowrap border-r border-white/10 px-3 py-2 font-medium', h === '品名' && 'min-w-[9rem]')}>{h}</th>
              ))}
              {suppliers.map((s) => <th key={s.id} className="whitespace-nowrap border-r border-white/10 bg-white/5 px-3 py-2 text-right font-semibold">{s.name}</th>)}
              <th className="whitespace-nowrap border-r border-white/10 px-3 py-2 font-medium">ETA</th>
              <th className="whitespace-nowrap border-r border-white/10 px-3 py-2 text-right font-medium">賣價</th>
              <th className="px-3 py-2" aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={cols} className="p-0"><EmptyRows text={emptyText} onAll={active.key !== 'all' ? () => setFilter('all') : undefined} bare /></td></tr>
            )}
            {shown.map((r) => {
              const best = cheapest(r);
              return (
                <Fragment key={r.id}>
                  <tr
                    id={`row-${r.id}`}
                    onClick={() => setEditing(editing === r.id ? null : r.id)}
                    className={cn('scroll-mt-16 cursor-pointer border-b border-slate-200 align-top hover:bg-blue-50/50', editing === r.id && 'bg-blue-50', ['lost', 'cancelled'].includes(r.status) && 'text-slate-400')}
                  >
                    <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 font-medium">{r.customer_name}</td>
                    <td className="border-r border-slate-100 px-3 py-2">
                      <div>{r.product_name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-400"><span className="whitespace-nowrap">{r.inquiry_no}</span>{status(r)}</div>
                      {r.photos.length > 0 && <div className="mt-1.5"><PhotoStrip photos={r.photos} /></div>}
                    </td>
                    <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">{md(r.inquiry_date)}</td>
                    <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">{md(r.pickup_date)}</td>
                    <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">
                      {cargoText(r)}
                      {r.pieces ? <span className="ml-1 text-xs text-slate-400">（{r.pieces} 件）</span> : null}
                    </td>
                    <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">{r.direction === 'import' ? '進口' : '出口'}</td>
                    {suppliers.map((s) => (
                      <td key={s.id} className={cn('whitespace-nowrap border-r border-slate-100 px-3 py-2 text-right', best === s.id && 'bg-green-50')}>
                        <PriceCell r={r} s={s} cheapest={best} showCost={showCost} />
                      </td>
                    ))}
                    <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">{md(r.eta_date)}</td>
                    <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 text-right">{sellCell(r)}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                      {quotations && <button type="button" aria-label={`預覽 ${r.customer_name} ${r.product_name}`} title={r.quotation_id ? `預覽報價單 ${r.quotation_no}` : '預覽報價單（草稿）'} onClick={() => setPreviewing(r)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><Eye size={15} /></button>}
                      <button type="button" aria-label="編輯這一列" title="編輯" onClick={() => setEditing(editing === r.id ? null : r.id)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><Pencil size={15} /></button>
                      {quotations && canQuote(r) && <Link aria-label="做報價單" title="做正式報價單（帶入這列的賣價）" href={`/quotations/new?inquiry=${r.id}`} className="inline-block rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><FileText size={15} /></Link>}
                      <Link aria-label="開啟詳細頁" title="詳細頁（貨物照片、價格紀錄）" href={`/inquiries/${r.id}`} className="inline-block rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><ExternalLink size={15} /></Link>
                    </td>
                  </tr>
                  {editing === r.id && (
                    <tr className="border-b border-blue-200 bg-blue-50/40"><td colSpan={cols} className="p-3">{editor(r)}</td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
      {previewing && (
        <QuickRowPreview inquiryId={previewing.id} open onClose={() => setPreviewing(null)}
          title={`${previewing.customer_name}｜${previewing.product_name}　${previewing.quotation_id ? '報價單預覽' : '報價單預覽（草稿）'}`} />
      )}
    </div>
  );
}

type CostForm = { amount: string; currency: string; rate: string };

function RowEditor({ row, seed, onNext, suppliers, showCost, transportModes, rates, customers, products, quotations, notice, onSavedWithIssue, onDone, onPreview }: {
  row: QuickRow | null;
  seed?: Seed;
  onNext: (seed: Seed, product: string) => void;
  suppliers: QuickSupplier[];
  showCost: boolean;
  transportModes: string[];
  rates: Record<string, string | null>;
  customers: { id: string; name: string }[];
  products: string[];
  quotations: boolean;
  notice?: string;
  onSavedWithIssue: (id: string, text: string) => void;
  onDone: () => void;
  onPreview?: () => void;
}) {
  const today = todayTaipei();
  // 新增的列：先選好照片，按「儲存」後自動上傳
  const [files, setFiles] = useState<File[]>([]);
  const [upMsg, setUpMsg] = useState<string | null>(null);
  const [f, setF] = useState({
    customer_name: row?.customer_name ?? seed?.customer_name ?? '',
    product_name: row?.product_name ?? '',
    inquiry_date: row?.inquiry_date ?? seed?.inquiry_date ?? today,
    pickup_date: row?.pickup_date ?? '',
    eta_date: row?.eta_date ?? '',
    direction: row?.direction ?? seed?.direction ?? 'import',
    bulk_pieces: row?.bulk_pieces != null ? String(row.bulk_pieces) : '',
    bulk_weight_kg: row?.bulk_weight_kg != null ? trim(row.bulk_weight_kg, 3).replace(/,/g, '') : '',
    bulk_cbm: row?.bulk_cbm != null ? trim(row.bulk_cbm, 6).replace(/,/g, '') : '',
    sell_price: row?.sell_price != null ? String(Number(row.sell_price)) : '',
    sell_currency: row?.sell_currency ?? 'TWD',
    transport_mode: row?.transport_mode ?? seed?.transport_mode ?? transportModes[0] ?? '海運',
    source: row?.source ?? seed?.source ?? 'line',
    notes: row?.notes ?? '',
  });
  const [costs, setCosts] = useState<Record<string, CostForm>>(() => Object.fromEntries(suppliers.map((s) => {
    const c = row?.costs?.[s.id];
    return [s.id, c ? { amount: String(Number(c.total)), currency: c.currency, rate: c.currency === 'TWD' ? '' : String(Number(c.rate)) } : { amount: '', currency: 'TWD', rate: '' }];
  })));
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const setCost = (id: string, k: keyof CostForm, v: string) => setCosts((p) => ({ ...p, [id]: { ...p[id], [k]: v } }));
  const rateOf = (c: CostForm) => (c.currency === 'TWD' ? '1' : c.rate || rates[c.currency] || '');
  const { pending, error, run } = useAction();
  const hasItems = (row?.item_count ?? 0) > 0;
  const recentCustomers = customers.slice(0, 6).map((c) => c.name);
  const live = Object.fromEntries(suppliers.map((s) => [s.id, costs[s.id]?.amount.trim() ? { total: costs[s.id].amount.trim(), currency: costs[s.id].currency, rate: rateOf(costs[s.id]) } : null]));
  const best = showCost ? cheapestOf(live, suppliers.map((s) => s.id)) : null;
  // 新增時游標直接放在要填的欄位（手機不自動跳鍵盤）
  const customerRef = useRef<HTMLInputElement>(null);
  const productRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (row || window.matchMedia('(pointer: coarse)').matches) return;
    (seed ? productRef : customerRef).current?.focus();
  }, [row, seed]);

  const submit = (next = false) => {
    const match = customers.find((c) => c.name.trim().toLowerCase() === f.customer_name.trim().toLowerCase());
    const failed: string[] = [];
    run(async () => {
      const r = await saveQuickRow(row?.id ?? null, {
        ...f,
        customer_id: match?.id ?? null,
        customer_name: f.customer_name.trim(),
        costs: showCost ? suppliers.map((s) => ({ supplier_id: s.id, amount: costs[s.id].amount, currency: costs[s.id].currency, rate: rateOf(costs[s.id]) })) : [],
      });
      if (r.ok && r.data && files.length) {
        for (let i = 0; i < files.length; i += 1) {
          setUpMsg(`上傳照片 ${i + 1}/${files.length}…`);
          const err = await uploadFile(files[i], { inquiry_id: r.data.id, category: 'photo' });
          if (err) failed.push(`「${files[i].name}」${err}`);
        }
        setUpMsg(null);
      }
      return r;
    }, {
      onOk: (data) => {
        if (data && failed.length) onSavedWithIssue(data.id, `已儲存，但 ${failed.length} 張照片沒有上傳成功（${failed.join('；')}），請在下面再上傳一次`);
        else if (next) onNext({ customer_name: f.customer_name.trim(), inquiry_date: f.inquiry_date, direction: f.direction, transport_mode: f.transport_mode, source: f.source }, f.product_name.trim());
        else onDone();
      },
    });
  };

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {notice && <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="客戶" required>
          <Input ref={customerRef} list="quick-customers" value={f.customer_name} onChange={(e) => set('customer_name', e.target.value)} placeholder="輸入或點下面的客戶" />
          <datalist id="quick-customers">{customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
          <Chips items={recentCustomers} onPick={(v) => set('customer_name', v)} active={f.customer_name} />
        </Field>
        <Field label="品名" required>
          <Input ref={productRef} list="quick-products" value={f.product_name} onChange={(e) => set('product_name', e.target.value)} placeholder="例如：五金零件" />
          <datalist id="quick-products">{products.map((p) => <option key={p} value={p} />)}</datalist>
          <Chips items={products.slice(0, 5)} onPick={(v) => set('product_name', v)} active={f.product_name} />
        </Field>
        <Field label="詢價時間" required>
          <DateQuick ariaLabel="詢價時間" value={f.inquiry_date} onChange={(v) => set('inquiry_date', v)} quick={[['今天', 0], ['昨天', -1]]} />
        </Field>
        <Field label="提貨時間">
          <DateQuick ariaLabel="提貨時間" value={f.pickup_date} onChange={(v) => set('pickup_date', v)} quick={[['今天', 0], ['明天', 1], ['後天', 2], ['下週', 7]]} clear />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="貨重 / 材積" hint={hasItems ? '這筆有逐件尺寸明細，要改請到詳細頁' : '不用填尺寸，直接填整批'} className="lg:col-span-2">
          {hasItems ? (
            <div className="flex h-9 items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 text-sm text-slate-600">{row ? cargoText(row) || '—' : ''}{row?.pieces ? `（${row.pieces} 件）` : ''}</div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {([['bulk_weight_kg', '貨重 KG', 'KG', 'decimal'], ['bulk_cbm', '材積 CBM', 'CBM', 'decimal'], ['bulk_pieces', '件數', '件', 'numeric']] as const).map(([k, label, unit, mode]) => (
                <div key={k} className="relative">
                  <Input inputMode={mode} aria-label={label} className="pr-10" value={f[k]} onChange={(e) => set(k, e.target.value)} />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">{unit}</span>
                </div>
              ))}
            </div>
          )}
        </Field>
        <Field label="進口 / 出口" required>
          <Segmented name="進口／出口" value={f.direction} onChange={(v) => set('direction', v)} options={[['import', '進口'], ['export', '出口']]} />
        </Field>
        <Field label="ETA">
          <DateQuick ariaLabel="ETA" value={f.eta_date} onChange={(v) => set('eta_date', v)} base={f.pickup_date || today} quick={[['+3 天', 3], ['+5 天', 5], ['+7 天', 7]]} clear />
        </Field>
      </div>

      {showCost && (
        <div className="rounded-md border border-slate-200 bg-white p-3">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-slate-700">
            廠商價格<span className="text-xs font-normal text-slate-400">整筆金額；沒報價就空白。只有可看成本的人看得到，改金額會另存新版本</span>
          </div>
          <div className={cn('grid gap-3', suppliers.length > 1 && 'sm:grid-cols-2')}>
            {suppliers.map((s) => {
              const c = costs[s.id];
              const twd = toTwdAmount(live[s.id]);
              return (
                <div key={s.id} className={cn('rounded-md border p-2.5', best === s.id ? 'border-green-400 bg-green-50' : 'border-slate-200')}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-semibold">{s.name}</span>
                    {best === s.id && <span className="text-xs font-medium text-green-700">✓ 比較便宜</span>}
                  </div>
                  <Input inputMode="decimal" aria-label={`${s.name} 價格`} placeholder="例如 1500" value={c.amount} onChange={(e) => setCost(s.id, 'amount', e.target.value)} />
                  <div className="mt-1.5"><Segmented name={`${s.name} 幣別`} size="sm" value={c.currency} onChange={(v) => setCost(s.id, 'currency', v)} options={CURRENCIES} /></div>
                  {c.currency !== 'TWD' && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      匯率 1 {c.currency} =
                      <Input inputMode="decimal" aria-label={`${s.name} 匯率`} className="h-7 w-24" value={c.rate || rates[c.currency] || ''} onChange={(e) => setCost(s.id, 'rate', e.target.value)} /> TWD
                      {twd && <span>≈ TWD {fmtNum(twd, 0)}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {suppliers.length > 1 && <p className="mt-2 text-xs text-slate-400">兩家都填時，系統換算台幣後標出比較便宜的那家（只是標示，不會自動選廠商）。</p>}
        </div>
      )}

      <RowPhotos row={row} files={files} setFiles={setFiles} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="賣價" hint={row?.quote_total != null ? `已有正式報價單 ${row.quotation_no}，表上顯示報價單金額` : '給客戶的價格'}>
          <Input inputMode="decimal" aria-label="賣價" placeholder="例如 2500" value={f.sell_price} onChange={(e) => set('sell_price', e.target.value)} />
          <div className="mt-1.5"><Segmented name="賣價幣別" size="sm" value={f.sell_currency} onChange={(v) => set('sell_currency', v)} options={CURRENCIES} /></div>
        </Field>
        <details className="sm:col-span-2 lg:col-span-3" open={!!row?.notes}>
          <summary className="cursor-pointer text-sm text-slate-500">更多（運輸方式、來源、備註）</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="運輸方式"><Segmented name="運輸方式" value={f.transport_mode} onChange={(v) => set('transport_mode', v)} options={transportModes.map((m) => [m, m] as [string, string])} /></Field>
            <Field label="詢價來源"><Segmented name="詢價來源" value={f.source} onChange={(v) => set('source', v)} options={[['line', 'LINE'], ['teams', 'Teams'], ['phone', '電話'], ['other', '其他']]} /></Field>
            <Field label="備註" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        </details>
      </div>

      {!row && <p className="text-xs text-slate-400">只有客戶、品名必填，其他可以之後再補。</p>}
      {/* 儲存列固定在畫面下方（手機在快捷列上面），表單很長也不用捲到底 */}
      <div className="sticky bottom-[var(--tabbar-h)] z-10 -mx-3 -mb-3 flex flex-wrap items-center gap-2 rounded-b-lg border-t border-blue-100 bg-white/95 px-3 py-2 backdrop-blur">
        {error && <div className="w-full"><ErrorText error={error} /></div>}
        <Button type="submit" disabled={pending}>{pending ? (upMsg ?? '儲存中…') : '儲存'}</Button>
        {!row && <Button type="button" variant="secondary" disabled={pending} onClick={() => submit(true)}>儲存，再新增一筆</Button>}
        <Button type="button" variant="ghost" onClick={onDone}>取消</Button>
        {row && onPreview && <Button type="button" variant="secondary" onClick={onPreview}><Eye size={15} />預覽報價單</Button>}
        {row && quotations && canQuote(row) && <Link href={`/quotations/new?inquiry=${row.id}`} className="ml-auto text-sm font-medium text-blue-700 hover:underline">做正式報價單 →</Link>}
        {row && <Link href={`/inquiries/${row.id}`} className={cn('text-sm text-blue-700 hover:underline', !(quotations && canQuote(row)) && 'ml-auto')}>開啟詳細頁（價格紀錄、其他附件）→</Link>}
      </div>
    </form>
  );
}

const pickBtn = 'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-blue-300 bg-blue-50 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100';

/** 編輯列裡的「貨物照片」：已存的列直接上傳／刪除；新增的列先選照片，儲存後自動上傳 */
function RowPhotos({ row, files, setFiles }: { row: QuickRow | null; files: File[]; setFiles: (f: File[]) => void }) {
  const touch = useTouchDevice();
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  const add = (list: FileList | null) => setFiles([...files, ...Array.from(list ?? []).filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))]);
  const box = 'block h-20 w-20 overflow-hidden rounded-md border border-slate-200 bg-slate-50';
  return (
    <div className="rounded-md border border-slate-200 bg-white p-3">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-slate-700">
        貨物照片<span className="text-xs font-normal text-slate-400">手機可以直接拍照；照片會自動壓縮，永久保存在系統內</span>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {row?.photos.map((p) => (
          <div key={p.id} className="relative">
            <a href={`/api/files/${p.id}`} target="_blank" rel="noreferrer" title={p.file_name} className={cn(box, 'hover:border-blue-400')}>
              <img src={`/api/files/${p.id}?v=thumb`} alt={p.file_name} loading="lazy" className="h-full w-full object-cover" />
            </a>
            <DeletePhoto id={p.id} name={p.file_name} />
          </div>
        ))}
        {!row && files.map((f, i) => (
          <div key={previews[i]} className="relative">
            <span className={box}><img src={previews[i]} alt={f.name} className="h-full w-full object-cover" /></span>
            <button type="button" aria-label={`拿掉照片 ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
              className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-200 bg-white p-0.5 text-slate-500 shadow-sm hover:text-red-600"><X size={13} /></button>
          </div>
        ))}
        <div className="flex h-20 items-center">
          {row ? (
            <FileUploader refs={{ inquiry_id: row.id }} category="photo" label="上傳照片" accept="image/*" />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {touch && (
                <label className={pickBtn}>拍照<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>
              )}
              <label className={pickBtn} title="可一次選多張">＋ 選照片<input type="file" multiple accept="image/*" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>
            </div>
          )}
        </div>
      </div>
      {!row && files.length > 0 && <p className="mt-1.5 text-xs text-slate-500">按「儲存」後會自動上傳這 {files.length} 張照片。</p>}
    </div>
  );
}

function DeletePhoto({ id, name }: { id: string; name: string }) {
  const { pending, error, run } = useAction();
  return (
    <>
      <button type="button" aria-label={`刪除照片 ${name}`} disabled={pending} title="刪除（可在資源回收筒復原）"
        onClick={() => { if (window.confirm(`刪除這張照片？（可在系統設定的資源回收筒復原）`)) run(() => softDelete('attachment', id)); }}
        className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-200 bg-white p-0.5 text-slate-500 shadow-sm hover:text-red-600 disabled:opacity-50"><X size={13} /></button>
      {error && <span className="absolute left-0 top-full w-40 text-[11px] text-red-600">{error}</span>}
    </>
  );
}
