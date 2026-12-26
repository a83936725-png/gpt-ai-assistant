'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, CopyPlus, Eye, ExternalLink, FileText, Handshake, ImageDown, MessageCircle, Paperclip, Pencil, Plus, Share2, X } from 'lucide-react';
import { customerLastPrices, dealFromQuick, markSentToCustomer, sameDayRows, saveQuickRow, type LastPrice, type SameDayRow } from '@/actions/quick';
import { softDelete } from '@/actions/master';
import { setInquiryStatus } from '@/actions/inquiries';
import { quoteImage } from '@/lib/quote-image';
import { INQUIRY_STATUS } from '@/lib/constants';
import { computeChargeable, D, type ChargeRule } from '@/lib/calc';
import {
  cheapestOf, dimsText, dimsTotals, lineQuoteText, lowGap, missingPrice, missingSell, money, num, perKg, priceGap, quickCounts, toTwdAmount, type CostLike, type MarginAlert,
} from '@/lib/quick-cost';
import { parseLineMessage } from '@/lib/line-parse';
import type { QuickCost, QuickFile, QuickPhoto, QuickRow } from '@/lib/queries/quick';
import { Badge, Button, Field, Input, Textarea, btnClass, cn } from './ui';
import { ErrorText, FileUploader, Modal, uploadFile, useAction, useTouchDevice } from './client';
import { Chips, DateQuick, Segmented, todayTaipei } from './quick';
import { QuickRowPreview } from './quote-preview';

/** 表上並排的廠商（范范、小小…） */
export interface QuickSupplier { id: string; name: string }

type Pricing = 'per_kg' | 'fixed';
type Rules = Record<string, ChargeRule | null>;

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
const CURRENCIES: [string, string][] = [['TWD', '台幣 TWD'], ['CNY', '人民幣 CNY'], ['USD', '美元 USD']];
const PRICINGS: [string, string][] = [['per_kg', '每公斤'], ['fixed', '整筆']];
const MODE_TONE: Record<string, 'teal' | 'purple' | 'slate'> = { 海運: 'teal', 海快: 'purple', 快遞: 'slate' };

/** 「貨重 / 材積」欄：350 KG / 2.3 CBM */
function cargoText(r: QuickRow) {
  const parts = [];
  if (r.weight_kg != null && Number(r.weight_kg) > 0) parts.push(`${num(r.weight_kg)} KG`);
  if (r.cbm != null && Number(r.cbm) > 0) parts.push(`${num(r.cbm, 4)} CBM`);
  return parts.join(' / ');
}

/** 每列的「更多」：點開一個小清單（修改、複製一列、預覽、詳細頁…）。用 fixed 定位，表格捲動區不會把清單切掉 */
function RowMore({ label, children }: { label: string; children: (close: () => void) => React.ReactNode }) {
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const open = !!pos;
  const close = () => setPos(null);
  // 依按鈕位置放清單：下面放不下（最後幾列）就往上開；按鈕捲出畫面就收起來
  const place = () => {
    const b = btnRef.current?.getBoundingClientRect();
    if (!b || b.bottom < 0 || b.top > window.innerHeight) return null;
    const right = Math.max(8, window.innerWidth - b.right);
    return window.innerHeight - b.bottom < 230 ? { bottom: window.innerHeight - b.top + 4, right } : { top: b.bottom + 4, right };
  };
  useEffect(() => {
    if (!open) return;
    // 不要捲動畫面
    boxRef.current?.querySelector<HTMLElement>('a,button')?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setPos(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPos(null); btnRef.current?.focus(); } };
    // 畫面捲動時清單跟著按鈕走（不是直接關掉，剛點開時的捲動才不會把它關掉）
    const onMove = (e: Event) => { if (!boxRef.current?.contains(e.target as Node)) setPos(place()); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);
  const toggle = () => setPos(pos ? null : place());
  return (
    <>
      <button ref={btnRef} type="button" aria-label={label} aria-expanded={!!pos} onClick={toggle}
        className={cn('inline-flex h-7 w-full items-center gap-1 whitespace-nowrap rounded px-1.5 text-xs text-slate-600 hover:bg-slate-100', pos && 'bg-slate-100')}>
        <ChevronDown size={13} aria-hidden className={cn('transition-transform', pos && 'rotate-180')} />更多
      </button>
      {pos && (
        <div ref={boxRef} role="group" aria-label={label} style={{ position: 'fixed', top: pos.top, bottom: pos.bottom, right: pos.right }}
          className="z-40 min-w-[12rem] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {children(close)}
        </div>
      )}
    </>
  );
}

/** 進口／出口、海運／海快／快遞 */
function DirMode({ r, stack }: { r: { direction: string; transport_mode: string }; stack?: boolean }) {
  return (
    <span className={cn('inline-flex gap-1', stack ? 'flex-col items-start' : 'flex-wrap items-center')}>
      <Badge tone={r.direction === 'import' ? 'blue' : 'amber'}>{r.direction === 'import' ? '進口' : '出口'}</Badge>
      <Badge tone={MODE_TONE[r.transport_mode] ?? 'gray'}>{r.transport_mode}</Badge>
    </span>
  );
}

/** 一家廠商的價格：每公斤的顯示「NT$55/kg」，下面小字是約合總金額；便宜的那家打勾 */
function PriceCell({ r, s, cheapest, showCost }: { r: QuickRow; s: QuickSupplier; cheapest: string | null; showCost: boolean }) {
  if (!showCost) return r.quoted.includes(s.id) ? <span className="text-teal-700">✓ 已報價</span> : <span className="text-slate-300">—</span>;
  const c = r.costs?.[s.id];
  if (!c) return <span className="text-slate-300">—</span>;
  const best = cheapest === s.id;
  const kg = c.method === 'per_kg';
  const twd = c.currency !== 'TWD' ? toTwdAmount(c) : null;
  const sub = [
    kg ? (D(c.total).gt(0) ? `≈ ${money(c.total, c.currency)}` : '還沒填貨重') : '整筆',
    twd && D(twd).gt(0) ? `≈ ${money(twd, 'TWD')}` : '',
  ].filter(Boolean);
  return (
    <span className={cn('inline-flex flex-col items-end', best && 'text-green-700')}>
      <span className="font-medium">{best && <span aria-label="比較便宜">✓ </span>}{kg ? perKg(c.unit, c.currency) : money(c.total, c.currency)}</span>
      {sub.map((x) => <span key={x} className="text-[11px] leading-tight text-slate-400">{x}</span>)}
      {c.files.length > 0 && <ReplyLink files={c.files} />}
    </span>
  );
}

/** 表上的「📎 截圖」：點開看廠商回覆（不會觸發編輯） */
function ReplyLink({ files }: { files: QuickFile[] }) {
  return (
    <a href={`/api/files/${files[0].id}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={files.map((f) => f.file_name).join('、')}
      className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] text-blue-700 hover:underline">
      <Paperclip size={11} aria-hidden />回覆截圖{files.length > 1 ? ` ${files.length}` : ''}
    </a>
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

/** 列上的明細表（出貨電子檔）：點開看檔案（不會觸發「編輯這一列」） */
function DocLinks({ docs }: { docs: QuickPhoto[] }) {
  if (!docs.length) return null;
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-2" onClick={(e) => e.stopPropagation()}>
      {docs.slice(0, 2).map((d) => (
        <a key={d.id} href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" title={d.file_name} aria-label={`看明細表 ${d.file_name}`}
          className="inline-flex items-center gap-0.5 text-[11px] text-blue-700 hover:underline">
          <FileText size={11} aria-hidden />明細表
        </a>
      ))}
      {docs.length > 2 && <span className="text-[11px] text-slate-500">+{docs.length - 2}</span>}
    </span>
  );
}

/** 還沒有正式報價單、也還沒成交／取消的列，可以直接做報價單 */
const canQuote = (r: QuickRow) => !r.quotation_id && ['pending_cost', 'costed', 'quoted', 'awaiting_customer'].includes(r.status);

/** 還沒成交、沒取消、客戶也沒說不要：可以按「客戶答應了」、也會記下報給客戶的時間 */
const isOpen = (r: QuickRow) => !r.order_id && ['pending_cost', 'costed', 'quoted', 'awaiting_customer'].includes(r.status);

/** 價差文字：比范范多 NT$15/kg（整筆約 NT$7,500，毛利率 27%） */
function gapText(g: NonNullable<ReturnType<typeof priceGap>>, name?: string) {
  const main = g.perKg !== null ? g.perKg : g.total!;
  const more = D(main).gte(0);
  const abs = D(main).abs().toFixed(g.perKg !== null ? 2 : 0);
  const head = `${name ? `比${name}` : ''}${more ? '多' : '少'} ${g.perKg !== null ? perKg(abs, 'TWD') : money(abs, 'TWD')}`;
  const tail = [g.perKg !== null && g.total !== null ? `整筆約 ${D(g.total).gte(0) ? '' : '−'}${money(D(g.total).abs().toFixed(2), 'TWD')}` : '', g.margin !== null ? `毛利率 ${g.margin}%` : '']
    .filter(Boolean).join('，');
  return { text: `${head}${tail ? `（${tail}）` : ''}`, loss: !more };
}

function sellOf(r: QuickRow, rates: Record<string, string | null>) {
  return { method: r.sell_pricing, unit: r.sell_unit_price, total: r.sell_price, currency: r.sell_currency, rate: r.sell_currency === 'TWD' ? '1' : rates[r.sell_currency] ?? null };
}

/** 賣價和比較便宜那家（或唯一報價那家）的價差 */
function rowGap(r: QuickRow, best: string | null, showCost: boolean, rates: Record<string, string | null>) {
  if (r.quote_total != null || !showCost || !r.costs) return null;
  const costs = Object.values(r.costs);
  const ref = best ? r.costs[best] : costs.length === 1 ? costs[0] : undefined;
  return ref ? priceGap(sellOf(r, rates), ref) : null;
}

function GapLine({ g, low }: { g: NonNullable<ReturnType<typeof priceGap>>; low?: string | null }) {
  const gt = gapText(g);
  return (
    <span className={cn('whitespace-normal text-right text-[11px]', gt.loss ? 'text-red-600' : low ? 'font-medium text-amber-700' : 'text-green-700')}
      title={low ? `價差偏低：${low}（只是提醒）` : `賣價比成本${gt.text}（成本用比較便宜的那家，換算台幣）`}>
      {/* 畫面窄時（％）換到下一行，表格才放得下 */}
      <span className="whitespace-nowrap">{low && !gt.loss ? '⚠ ' : ''}價差 {gt.loss ? '−' : '+'}{g.perKg !== null ? perKg(D(g.perKg).abs().toFixed(2), 'TWD') : money(D(g.total!).abs().toFixed(2), 'TWD')}</span>
      {g.margin !== null && <span className="whitespace-nowrap">（{g.margin}%）</span>}
    </span>
  );
}

function SellCell({ r, best, showCost, rates, gap = true, low }: { r: QuickRow; best: string | null; showCost: boolean; rates: Record<string, string | null>; gap?: boolean; low?: string | null }) {
  if (r.quote_total != null) {
    return <Link href={`/quotations/${r.quotation_id}`} className="font-medium text-blue-700 hover:underline" title={`正式報價單 ${r.quotation_no}`}>{money(r.quote_total, r.quote_currency ?? 'TWD')}</Link>;
  }
  const kg = r.sell_pricing === 'per_kg' && r.sell_unit_price != null;
  if (!kg && r.sell_price == null) return null;
  // 跟最便宜（或唯一報價）的那家比
  const g = gap ? rowGap(r, best, showCost, rates) : null;
  return (
    <span className="inline-flex flex-col items-end">
      <span className="font-medium">{kg ? perKg(r.sell_unit_price, r.sell_currency) : money(r.sell_price, r.sell_currency)}</span>
      <span className="text-[11px] text-slate-400">{kg ? (r.sell_price != null ? `≈ ${money(r.sell_price, r.sell_currency)}` : '還沒填貨重') : '整筆'}</span>
      {g && <GapLine g={g} low={low} />}
    </span>
  );
}

function EmptyRows({ text, onAll, bare }: { text: string; onAll?: () => void; bare?: boolean }) {
  return (
    <div className={cn('px-3 py-10 text-center text-sm text-slate-400', !bare && 'rounded-md border border-slate-200 bg-white')}>
      {text}
      {onAll && <div className="mt-2"><Button size="sm" variant="secondary" onClick={onAll}>看全部</Button></div>}
    </div>
  );
}

type DimForm = { l: string; w: string; h: string; qty: string };
const emptyDim = (): DimForm => ({ l: '', w: '', h: '', qty: '' });

/** 「儲存，再新增一筆」「複製成新的一列」帶到新一列的欄位 */
type Seed = {
  customer_name: string; inquiry_date: string; direction: 'import' | 'export'; transport_mode: string; source: string;
  product_name?: string; dims?: DimForm[]; bulk_weight_kg?: string; bulk_cbm?: string; bulk_pieces?: string;
  sell_pricing?: Pricing; sell_price?: string; sell_currency?: string;
  /** 各家廠商的計價方式、幣別（金額不複製） */
  cost_kinds?: Record<string, { pricing: Pricing; currency: string }>;
};

const plain = (v: string | number | null | undefined, dp = 6) => (v === null || v === undefined || v === '' ? '' : D(v).toDecimalPlaces(dp).toString());

export function QuickSheet({ title, rows, suppliers, showCost, transportModes, rates, customers, products, canAdd, quotations, rules, currentUserId, validityDays, marginAlert, followupDays, brand }: {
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
  /** 計費規則（即時試算計費重量用） */
  rules: Rules;
  currentUserId: string;
  /** 報價有效天數（複製給客戶的文字用） */
  validityDays: number;
  /** 價差提醒（只有可看成本的人才有） */
  marginAlert: MarginAlert | null;
  /** 報給客戶幾天沒回要提醒 */
  followupDays: number;
  /** 報價圖片上方的名稱 */
  brand: string;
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
  // 首頁「最近幾筆」、提醒信連到 /quick?edit=<id>：直接打開那一列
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
  // 只看我建立的（記在這台裝置上）
  const [mine, setMine] = useState(false);
  useEffect(() => { setMine(localStorage.getItem('quick-only-mine') === '1'); }, []);
  const toggleMine = () => setMine((m) => { localStorage.setItem('quick-only-mine', m ? '0' : '1'); return !m; });
  const [previewing, setPreviewing] = useState<QuickRow | null>(null);
  const [lineRow, setLineRow] = useState<QuickRow | null>(null);
  const [dealRow, setDealRow] = useState<QuickRow | null>(null);
  // 新增的列已經存好、但有照片沒傳成功時，改打開那一列並顯示提醒
  const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);
  const narrow = useNarrow();
  const ids = suppliers.map((s) => s.id);
  const cheapest = (r: QuickRow) => (showCost && r.costs ? cheapestOf(r.costs, ids) : null);
  // 價差太低（系統設定 → 一般設定 → 價差提醒）
  const lowOf = (r: QuickRow) => (marginAlert ? lowGap(rowGap(r, cheapest(r), showCost, rates), marginAlert) : null);
  const cols = 9 + suppliers.length;
  const base = mine ? rows.filter((r) => r.created_by === currentUserId) : rows;
  const counts = quickCounts(base, ids, showCost);
  const filters: { key: string; label: string; n: number; test: (r: QuickRow) => boolean }[] = [
    { key: 'all', label: '全部', n: counts.total, test: () => true },
    { key: 'missing', label: '還缺廠商價格', n: counts.missing, test: (r) => missingPrice(r, ids, showCost) },
    ...(showCost && suppliers.length > 1
      ? suppliers.map((s) => ({ key: `cheap-${s.id}`, label: `${s.name}比較便宜`, n: counts.cheaper[s.id] ?? 0, test: (r: QuickRow) => cheapest(r) === s.id }))
      : []),
    ...(showCost && marginAlert?.enabled ? [{ key: 'low', label: '價差太低', n: base.filter((r) => !!lowOf(r)).length, test: (r: QuickRow) => !!lowOf(r) }] : []),
    { key: 'nosell', label: '還沒填賣價', n: counts.noSell, test: missingSell },
  ];
  const active = filters.find((x) => x.key === filter) ?? filters[0];
  const shown = base.filter(active.test);
  // 複製成新的一列：客戶、品名、尺寸、重量、進出口、運輸、賣價都帶過去；廠商價格要重新問
  const duplicate = (r: QuickRow) => {
    setSeed({
      customer_name: r.customer_name, inquiry_date: todayTaipei(), direction: r.direction, transport_mode: r.transport_mode, source: r.source,
      product_name: r.product_name,
      dims: (r.bulk_dims ?? []).map((d) => ({ l: plain(d.l), w: plain(d.w), h: plain(d.h), qty: plain(d.qty) })),
      bulk_weight_kg: plain(r.item_count ? r.weight_kg : r.bulk_weight_kg, 3),
      bulk_cbm: r.bulk_dims?.length ? '' : plain(r.item_count ? r.cbm : r.bulk_cbm),
      bulk_pieces: r.bulk_dims?.length ? '' : plain(r.item_count ? r.pieces : r.bulk_pieces, 0),
      sell_pricing: r.sell_pricing,
      sell_price: r.sell_pricing === 'per_kg' ? plain(r.sell_unit_price, 4) : plain(r.sell_price, 2),
      sell_currency: r.sell_currency,
      cost_kinds: Object.fromEntries(Object.entries(r.costs ?? {}).map(([sid, c]) => [sid, { pricing: c.method === 'per_kg' ? 'per_kg' : 'fixed', currency: c.currency }])),
    });
    setSavedMsg(`已複製「${r.customer_name}｜${r.product_name}」，改一改再儲存（廠商價格要重新填）`);
    setNewKey((k) => k + 1);
    setEditingRaw('new');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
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
      rules={rules}
      customers={customers}
      products={products}
      quotations={quotations}
      notice={r && notice?.id === r.id ? notice.text : undefined}
      onSavedWithIssue={(id, text) => { setNotice({ id, text }); setEditing(id); }}
      onDone={() => setEditing(null)}
      onPreview={r && quotations ? () => setPreviewing(r) : undefined}
      onLine={r ? () => setLineRow(r) : undefined}
      onDuplicate={r && canAdd ? () => duplicate(r) : undefined}
      onDeal={r && isOpen(r) ? () => setDealRow(r) : undefined}
      marginAlert={marginAlert}
    />
  );
  const status = (r: QuickRow) => {
    // 可以斷成兩行：筆電（1280）上品名欄不會被「已成交 ORD-…」撐寬，表格才放得下
    if (r.order_id) return <Badge tone="teal" className="whitespace-normal!">已成交{r.order_no ? ` ${r.order_no}` : ''}</Badge>;
    if (r.status === 'awaiting_customer' && r.sent_date) return <Badge tone="amber">已報客戶 {md(r.sent_date)}</Badge>;
    return r.status !== 'pending_cost' && r.status !== 'costed' ? <Badge tone={INQUIRY_STATUS[r.status]?.tone}>{r.status === 'lost' ? '客戶不要了' : INQUIRY_STATUS[r.status]?.label}</Badge> : null;
  };
  const emptyText = base.length === 0 ? (mine && rows.length ? '這個月還沒有你建立的資料' : '這個月還沒有資料，按「新增一列」開始記') : `沒有「${active.label}」的資料`;
  const rowBtn = 'inline-flex h-7 w-full items-center gap-1 whitespace-nowrap rounded px-1.5 text-xs font-medium';
  const menuItem = 'flex w-full items-center gap-2 whitespace-nowrap px-3 py-2 text-left text-sm text-slate-700 hover:bg-blue-50 hover:text-blue-800';
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {canAdd && editing !== 'new' && <Button onClick={() => setEditing('new')}><Plus size={16} />新增一列</Button>}
        {rows.length > 0 && (
          <div role="group" aria-label="篩選" className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 py-0.5 sm:ml-auto sm:flex-wrap sm:overflow-visible">
            <button type="button" aria-pressed={mine} onClick={toggleMine} title="只看我建立的"
              className={cn('inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors',
                mine ? 'border-violet-600 bg-violet-600 text-white' : 'border-dashed border-slate-300 bg-white text-slate-600 hover:border-violet-400 hover:text-violet-700')}>
              {mine ? '✓ ' : ''}只看我的
            </button>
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
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-400"><DirMode r={r} />{r.inquiry_no}{r.created_by_name ? `・${r.created_by_name}` : ''}{status(r)}</div>
                  </div>
                  <div className="flex shrink-0 items-start gap-1 text-right">
                    <SellCell r={r} best={cheapest(r)} showCost={showCost} rates={rates} gap={false} />
                    {r.quote_total == null && r.sell_price == null && r.sell_unit_price == null && <span className="text-xs text-slate-400">未填賣價</span>}
                    <ChevronDown size={16} aria-hidden className={cn('mt-0.5 text-slate-400 transition-transform', editing === r.id && 'rotate-180')} />
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1 text-xs text-slate-600">
                  <span><span className="text-slate-400">詢價 </span>{md(r.inquiry_date)}</span>
                  <span><span className="text-slate-400">提貨 </span>{md(r.pickup_date) || '—'}</span>
                  <span><span className="text-slate-400">ETA </span>{md(r.eta_date) || '—'}</span>
                  <span className="col-span-3">{cargoText(r) || '—'}{r.pieces ? `（${r.pieces} 件）` : ''}</span>
                  {r.bulk_dims?.length ? <span className="col-span-3 text-slate-500">尺寸 {dimsText(r.bulk_dims)}</span> : null}
                </div>
                <div className={cn('mt-2 grid gap-1.5 text-xs', suppliers.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                  {suppliers.map((s) => (
                    <div key={s.id} className={cn('flex items-start justify-between gap-1 rounded-md border px-2 py-1.5', cheapest(r) === s.id ? 'border-green-300 bg-green-50' : 'border-slate-200 bg-slate-50')}>
                      <span className="font-medium text-slate-500">{s.name}</span>
                      <PriceCell r={r} s={s} cheapest={cheapest(r)} showCost={showCost} />
                    </div>
                  ))}
                </div>
                {(() => { const g = rowGap(r, cheapest(r), showCost, rates); return g ? <div className="mt-1 text-right"><GapLine g={g} low={lowOf(r)} /></div> : null; })()}
              </button>
              {editing !== r.id && (r.photos.length > 0 || r.docs.length > 0) && (
                <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5"><PhotoStrip photos={r.photos} max={5} size="h-12 w-12" /><DocLinks docs={r.docs} /></div>
              )}
              {editing !== r.id && (
                <div className="flex flex-wrap justify-end gap-1 border-t border-slate-100 px-2 py-1">
                  {isOpen(r) && (
                    <button type="button" onClick={() => setDealRow(r)} aria-label={`客戶答應了 ${r.customer_name} ${r.product_name}`}
                      className="mr-auto inline-flex h-8 items-center gap-1 rounded px-2 text-xs font-medium text-teal-700 hover:bg-teal-50"><Handshake size={14} aria-hidden />客戶答應了</button>
                  )}
                  {r.order_id && (
                    <Link href={`/orders/${r.order_id}`} className="mr-auto inline-flex h-8 items-center gap-1 rounded px-2 text-xs font-medium text-teal-700 hover:bg-teal-50"><Handshake size={14} aria-hidden />成交 {r.order_no}</Link>
                  )}
                  <button type="button" onClick={() => setLineRow(r)} aria-label={`複製給客戶 ${r.customer_name} ${r.product_name}`}
                    className="inline-flex h-8 items-center gap-1 rounded px-2 text-xs font-medium text-green-700 hover:bg-green-50"><MessageCircle size={14} aria-hidden />複製給客戶</button>
                  {canAdd && (
                    <button type="button" onClick={() => duplicate(r)} aria-label={`複製成新的一列 ${r.product_name}`}
                      className="inline-flex h-8 items-center gap-1 rounded px-2 text-xs text-slate-600 hover:bg-slate-100"><CopyPlus size={14} aria-hidden />複製一列</button>
                  )}
                  {quotations && (
                    <button type="button" onClick={() => setPreviewing(r)} aria-label={`預覽 ${r.customer_name} ${r.product_name}`}
                      className="inline-flex h-8 items-center gap-1 rounded px-2 text-xs text-blue-700 hover:bg-blue-50"><Eye size={14} aria-hidden />{r.quotation_id ? '預覽報價單' : '預覽'}</button>
                  )}
                </div>
              )}
              {editing === r.id && <div className="border-t border-blue-200 bg-blue-50/40 p-3">{editor(r)}</div>}
            </div>
          ))}
        </div>
      ) : (
      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white shadow-sm min-[1360px]:overflow-visible">
        {/* 寬螢幕放得下整張表時不用橫向捲動，編輯列下方的「儲存」才能固定在畫面底部 */}
        <table className="w-full min-w-[1000px] border-collapse text-sm">
          <thead>
            <tr><th colSpan={cols} className="rounded-t-lg border-b border-slate-300 bg-slate-50 py-2 text-center text-base font-semibold tracking-wide text-slate-800">{title}</th></tr>
            <tr className="bg-navy-900 text-left text-[13px] text-white">
              {['客戶', '品名', '詢價', '提貨', '貨重', '進出口 運輸'].map((h) => (
                <th key={h} className={cn('border-r border-white/10 px-2 py-2 min-[1440px]:px-3 font-medium', h === '品名' && 'min-w-[8rem]', h === '進出口 運輸' ? 'w-16 leading-tight' : 'whitespace-nowrap')}>{h}</th>
              ))}
              {suppliers.map((s) => <th key={s.id} className="whitespace-nowrap border-r border-white/10 bg-white/5 px-2 py-2 min-[1440px]:px-3 text-right font-semibold">{s.name}</th>)}
              <th className="whitespace-nowrap border-r border-white/10 px-2 py-2 min-[1440px]:px-3 font-medium">ETA</th>
              <th className="whitespace-nowrap border-r border-white/10 px-2 py-2 min-[1440px]:px-3 text-right font-medium">賣價</th>
              <th className="sticky right-0 bg-navy-900 px-2 py-2 min-[1440px]:px-3" aria-label="操作" />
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
                    <td className="min-w-[6.5rem] border-r border-slate-100 px-2 py-2 min-[1440px]:px-3 font-medium">{r.customer_name}</td>
                    <td className="border-r border-slate-100 px-2 py-2 min-[1440px]:px-3">
                      <div>{r.product_name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-400">
                        <span className="whitespace-nowrap">{r.inquiry_no}</span>
                        {r.created_by_name && <span className="whitespace-nowrap" title={`建立：${r.created_by_name}${r.updated_by_name ? `，最後修改：${r.updated_by_name} ${r.updated_at}` : ''}`}>・{r.created_by_name}</span>}
                        {status(r)}
                      </div>
                      {r.photos.length > 0 && <div className="mt-1.5"><PhotoStrip photos={r.photos} /></div>}
                    </td>
                    <td className="whitespace-nowrap border-r border-slate-100 px-2 py-2 min-[1440px]:px-3">{md(r.inquiry_date)}</td>
                    <td className="whitespace-nowrap border-r border-slate-100 px-2 py-2 min-[1440px]:px-3">{md(r.pickup_date)}</td>
                    <td className="border-r border-slate-100 px-2 py-2 min-[1440px]:px-3">
                      {/* KG 和 CBM 各自不斷行，但兩段之間可以換行：筆電（1280）上表格放得下 */}
                      <div>{cargoText(r).split(' / ').map((x, i) => <Fragment key={i}>{i > 0 && ' / '}<span className="whitespace-nowrap">{x}</span></Fragment>)}</div>
                      {r.bulk_dims?.length
                        ? <div className="mt-0.5 max-w-[13rem] text-[11px] text-slate-500">{dimsText(r.bulk_dims)}</div>
                        : r.pieces ? <div className="mt-0.5 text-[11px] text-slate-400">{r.pieces} 件</div> : null}
                      <DocLinks docs={r.docs} />
                    </td>
                    <td className="border-r border-slate-100 px-2 py-2 min-[1440px]:px-3"><DirMode r={r} stack /></td>
                    {suppliers.map((s) => (
                      <td key={s.id} className={cn('whitespace-nowrap border-r border-slate-100 px-2 py-2 min-[1440px]:px-3 text-right', best === s.id && 'bg-green-50')}>
                        <PriceCell r={r} s={s} cheapest={best} showCost={showCost} />
                      </td>
                    ))}
                    <td className="whitespace-nowrap border-r border-slate-100 px-2 py-2 min-[1440px]:px-3">{md(r.eta_date)}</td>
                    <td className={cn('whitespace-nowrap border-r border-slate-100 px-2 py-2 min-[1440px]:px-3 text-right', lowOf(r) && 'bg-amber-50')}><SellCell r={r} best={best} showCost={showCost} rates={rates} low={lowOf(r)} /></td>
                    {/* 操作欄固定在右邊：表格要橫向捲動（筆電畫面）時按鈕也一直看得到。常用的兩個寫字，其他放「更多」 */}
                    <td className={cn('sticky right-0 border-l border-slate-200 px-1 py-1.5', editing === r.id ? 'bg-blue-50' : 'bg-white')} onClick={(e) => e.stopPropagation()}>
                      <div className="flex w-[5.75rem] flex-col gap-0.5">
                        {isOpen(r) && (
                          <button type="button" aria-label={`客戶答應了 ${r.customer_name} ${r.product_name}`} title="客戶答應了 → 成交（自己選廠商）" onClick={() => setDealRow(r)}
                            className={cn(rowBtn, 'text-teal-700 hover:bg-teal-50')}><Handshake size={13} aria-hidden />客戶答應了</button>
                        )}
                        {r.order_id && (
                          <Link aria-label={`成交案件 ${r.order_no}`} title={`成交案件 ${r.order_no}（出貨、請款）`} href={`/orders/${r.order_id}`}
                            className={cn(rowBtn, 'text-teal-700 hover:bg-teal-50')}><Handshake size={13} aria-hidden />成交案件</Link>
                        )}
                        <button type="button" aria-label={`複製給客戶 ${r.customer_name} ${r.product_name}`} title="複製報價文字給客戶（LINE）" onClick={() => setLineRow(r)}
                          className={cn(rowBtn, 'text-green-700 hover:bg-green-50')}><MessageCircle size={13} aria-hidden />複製給客戶</button>
                        <RowMore label={`更多 ${r.customer_name} ${r.product_name}`}>
                          {(close) => (
                            <>
                              <button type="button" aria-label="編輯這一列" onClick={() => { close(); setEditing(editing === r.id ? null : r.id); }} className={menuItem}><Pencil size={14} aria-hidden />{editing === r.id ? '收起修改' : '修改'}</button>
                              {canAdd && <button type="button" aria-label={`複製成新的一列 ${r.product_name}`} onClick={() => { close(); duplicate(r); }} className={menuItem}><CopyPlus size={14} aria-hidden />複製一列（同客戶、同貨）</button>}
                              {quotations && <button type="button" aria-label={`預覽 ${r.customer_name} ${r.product_name}`} onClick={() => { close(); setPreviewing(r); }} className={menuItem}><Eye size={14} aria-hidden />{r.quotation_id ? `預覽報價單 ${r.quotation_no ?? ''}` : '預覽報價單（草稿）'}</button>}
                              {quotations && canQuote(r) && <Link aria-label="做報價單" href={`/quotations/new?inquiry=${r.id}`} className={menuItem}><FileText size={14} aria-hidden />做正式報價單</Link>}
                              <Link aria-label="開啟詳細頁" href={`/inquiries/${r.id}`} className={menuItem}><ExternalLink size={14} aria-hidden />詳細頁（照片、價格紀錄）</Link>
                            </>
                          )}
                        </RowMore>
                      </div>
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
      {lineRow && <LineCopy row={lineRow} validityDays={validityDays} warn={lowOf(lineRow)} brand={brand} followupDays={followupDays} onClose={() => setLineRow(null)} />}
      {dealRow && <DealDialog row={dealRow} suppliers={suppliers} showCost={showCost} rates={rates} marginAlert={marginAlert} onClose={() => setDealRow(null)} />}
    </div>
  );
}

/** 一鍵複製給客戶：只有賣價，沒有廠商、沒有成本；文字可以先改再複製，也可以存成圖片 */
function LineCopy({ row, validityDays, warn, brand, followupDays, onClose }: {
  row: QuickRow; validityDays: number; warn: string | null; brand: string; followupDays: number; onClose: () => void;
}) {
  const [text, setText] = useState(() => lineQuoteText({
    customer_name: row.customer_name, product_name: row.product_name, direction: row.direction, transport_mode: row.transport_mode,
    dims: row.bulk_dims, weight_kg: row.weight_kg, cbm: row.cbm, pieces: row.pieces, charge_kg: row.charge_kg, charge_by_volume: row.charge_by_volume,
    sell_pricing: row.sell_pricing, sell_unit_price: row.sell_unit_price, sell_price: row.quote_total ?? row.sell_price,
    sell_currency: row.quote_total != null ? row.quote_currency ?? 'TWD' : row.sell_currency,
    pickup_date: row.pickup_date, eta_date: row.eta_date, validity_days: validityDays,
  }));
  const [done, setDone] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  // 按了複製、用 LINE 傳、分享／下載圖片：記下今天報給客戶（幾天沒回會提醒）
  const { run: runMark } = useAction();
  const marked = useRef(false);
  const [markMsg, setMarkMsg] = useState<string | null>(null);
  const mark = () => {
    if (!isOpen(row) || marked.current) return;
    marked.current = true;
    runMark(() => markSentToCustomer(row.id), {
      onOk: () => setMarkMsg(`已記下今天報給客戶；${followupDays} 天後客戶還沒回，首頁「今日待辦」會提醒你追一下`),
    });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone('已複製，打開 LINE 貼上就可以了');
      mark();
    } catch {
      area.current?.select();
      const ok = document.execCommand('copy');
      setDone(ok ? '已複製，打開 LINE 貼上就可以了' : '這台裝置不能自動複製，請長按文字選「全選」→「複製」');
      if (ok) mark();
    }
  };
  // 存成圖片（在這台裝置上畫，不會上傳）
  const [img, setImg] = useState<{ url: string; file: File } | null>(null);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.url); }, [img]);
  const makeImage = async () => {
    setMaking(true);
    setImgErr(null);
    try {
      const blob = await quoteImage(text, { brand, date: todayTaipei() });
      // 檔名用英數字（有些瀏覽器遇到中文檔名會改成「download」）
      const name = `quote-${row.inquiry_no.replace(/[^A-Za-z0-9-]+/g, '')}-${todayTaipei().replace(/-/g, '')}.png`;
      setImg({ url: URL.createObjectURL(blob), file: new File([blob], name, { type: 'image/png' }) });
    } catch {
      setImgErr('這台裝置不能產生圖片，請改用「複製文字」');
    } finally {
      setMaking(false);
    }
  };
  const canShare = !!img && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [img.file] });
  const share = async () => {
    if (!img) return;
    try {
      await navigator.share({ files: [img.file] });
      mark();
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setImgErr('分享失敗，請改用「下載圖片」，或長按圖片儲存');
    }
  };
  const noPrice = row.quote_total == null && row.sell_price == null && row.sell_unit_price == null;
  return (
    <Modal open onClose={onClose} title={`複製給客戶：${row.customer_name}｜${row.product_name}`}>
      <div className="space-y-3">
        <p className="text-xs text-slate-500">只有給客戶看的內容（賣價、尺寸、重量、日期），<b>不會出現廠商名稱和成本</b>。可以先改字再複製，或存成圖片傳給客戶。</p>
        {warn && <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">⚠ 價差偏低：{warn}。確定用這個價格報給客戶嗎？（只是提醒）</div>}
        {noPrice && <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">這筆還沒填賣價，先在表上填好賣價再複製比較完整。</div>}
        <Textarea ref={area} aria-label="給客戶的報價文字" rows={10} value={text} onChange={(e) => { setText(e.target.value); setDone(null); setImg(null); }} className="font-[inherit] text-sm leading-relaxed" />
        {done && <div role="status" className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">✓ {done}</div>}
        {markMsg && <p role="status" className="text-xs text-slate-600">✓ {markMsg}</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={copy}>複製文字</Button>
          <a href={`https://line.me/R/share?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" onClick={mark}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-green-600 bg-white px-3 text-sm font-medium text-green-700 hover:bg-green-50">
            <MessageCircle size={15} aria-hidden />用 LINE 傳
          </a>
          <Button variant="secondary" onClick={makeImage} disabled={making}><ImageDown size={15} />{making ? '產生中…' : img ? '重新產生圖片' : '存成圖片'}</Button>
          <Button variant="ghost" onClick={onClose}>關閉</Button>
        </div>
        {imgErr && <ErrorText error={imgErr} />}
        {img && (
          <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-2">
            <img src={img.url} alt="報價圖片預覽" className="mx-auto max-h-80 w-auto rounded border border-slate-200 bg-white" />
            <div className="flex flex-wrap items-center gap-2">
              {canShare && <Button size="sm" onClick={share}><Share2 size={14} />分享圖片（選 LINE）</Button>}
              <a href={img.url} download={img.file.name} onClick={mark} className={btnClass('secondary', 'sm')}>下載圖片</a>
              <span className="text-xs text-slate-500">手機也可以長按圖片 → 儲存或分享</span>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** 客戶答應了：自己選合作廠商（系統不會幫你選），建立成交案件 */
function DealDialog({ row, suppliers, showCost, rates, marginAlert, onClose }: {
  row: QuickRow; suppliers: QuickSupplier[]; showCost: boolean; rates: Record<string, string | null>; marginAlert: MarginAlert | null; onClose: () => void;
}) {
  const [sid, setSid] = useState<string | null>(null);
  const [date, setDate] = useState(todayTaipei());
  const [notes, setNotes] = useState('');
  const [done, setDone] = useState<{ id: string; order_no: string } | null>(null);
  const { pending, error, run } = useAction();
  const best = showCost && row.costs ? cheapestOf(row.costs, suppliers.map((s) => s.id)) : null;
  const kg = row.sell_pricing === 'per_kg' && row.sell_unit_price != null;
  const hasSell = row.quote_total != null || row.sell_price != null;
  const sellText = row.quote_total != null
    ? `正式報價單 ${row.quotation_no}：${money(row.quote_total, row.quote_currency ?? 'TWD')}`
    : kg ? `${perKg(row.sell_unit_price, row.sell_currency)} × 計費 ${num(row.charge_kg)} kg ≈ ${money(row.sell_price, row.sell_currency)}`
      : row.sell_price != null ? `整筆 ${money(row.sell_price, row.sell_currency)}` : '';
  const chosen = sid && showCost ? row.costs?.[sid] ?? null : null;
  const g = chosen && row.quote_total == null ? priceGap(sellOf(row, rates), chosen) : null;
  const low = g ? lowGap(g, marginAlert) : null;
  const chosenName = suppliers.find((s) => s.id === sid)?.name;
  return (
    <Modal open onClose={onClose} title={`客戶答應了：${row.customer_name}｜${row.product_name}`}>
      {done ? (
        <div className="space-y-3">
          <div role="status" className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
            ✓ 已成交，成交案件 <b>{done.order_no}</b>（合作廠商 {chosenName}）。接著可以安排出貨、向客戶請款，月底跟廠商結帳。
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`/orders/${done.id}`} className={btnClass('primary', 'md')}>看成交案件（出貨、請款）</Link>
            <Button variant="ghost" onClick={onClose}>關閉</Button>
          </div>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          if (!sid) return;
          run(() => dealFromQuick(row.id, { supplier_id: sid, confirmed_date: date, notes }), { onOk: (d) => { if (d) setDone(d); } });
        }}>
          <div className="rounded-md bg-slate-50 px-3 py-2 text-sm">
            <span className="text-slate-500">給客戶的價格　</span>{hasSell ? <b>{sellText}</b> : <span className="text-amber-700">還沒填賣價</span>}
          </div>
          {!hasSell && <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">先在表上填好賣價{row.sell_unit_price != null ? '和貨重（或尺寸）' : ''}，才算得出成交金額。</div>}
          <Field label="合作廠商（請自己選）" required>
            <div role="radiogroup" aria-label="合作廠商" className="grid gap-2 sm:grid-cols-2">
              {suppliers.map((s) => {
                const c = showCost ? row.costs?.[s.id] : undefined;
                const on = sid === s.id;
                const sub = showCost
                  ? (c ? (c.method === 'per_kg' ? `${perKg(c.unit, c.currency)}${D(c.total).gt(0) ? `（≈ ${money(c.total, c.currency)}）` : ''}` : `整筆 ${money(c.total, c.currency)}`) : '還沒報價')
                  : (row.quoted.includes(s.id) ? '已報價' : '還沒報價');
                return (
                  <button key={s.id} type="button" role="radio" aria-checked={on} aria-label={s.name} onClick={() => setSid(s.id)}
                    className={cn('rounded-md border px-3 py-2 text-left text-sm transition-colors', on ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-300 bg-white hover:border-blue-400')}>
                    <span className="flex items-center justify-between gap-2"><b>{s.name}</b>{best === s.id && <span className="text-xs text-green-700">✓ 比較便宜</span>}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{sub}</span>
                  </button>
                );
              })}
            </div>
          </Field>
          {g && (
            <p className={cn('text-xs', gapText(g).loss ? 'text-red-600' : low ? 'font-medium text-amber-700' : 'text-green-700')}>
              賣價{gapText(g, chosenName).text}{low ? `　⚠ 價差偏低：${low}` : ''}
            </p>
          )}
          <Field label="成交日期" required><DateQuick ariaLabel="成交日期" value={date} onChange={setDate} quick={[['今天', 0], ['昨天', -1]]} /></Field>
          <Field label="備註"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="例如：客戶 LINE 說可以，下週一提貨" /></Field>
          <p className="text-xs text-slate-500">
            系統不會幫你選廠商。按「確認成交」會建立成交案件{row.quotation_id ? '（用正式報價單的金額）' : '（用這一列的賣價，系統自動附一張報價單）'}，之後出貨、客戶請款、廠商結帳都接得上。
          </p>
          <ErrorText error={error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending || !sid || !hasSell}>{pending ? '處理中…' : '確認成交'}</Button>
            <Button type="button" variant="ghost" onClick={onClose}>取消</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

const LOST_REASONS = ['價格太高', '客戶找別家', '貨不走了', '時間來不及'];

/** 編輯一列時：客戶回覆了嗎？答應了 → 成交；不要了 → 記下原因（也可以改回進行中） */
function CustomerAnswer({ row, onDeal }: { row: QuickRow; onDeal?: () => void }) {
  const { pending, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  if (row.order_id) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900">
        <Handshake size={16} aria-hidden />已成交 {row.order_no}
        <Link href={`/orders/${row.order_id}`} className="ml-auto font-medium text-teal-800 hover:underline">看成交案件（出貨、請款）→</Link>
      </div>
    );
  }
  if (row.status === 'lost') {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
        客戶不要了{row.lost_reason ? `（${row.lost_reason}）` : ''}
        <Button type="button" size="sm" variant="secondary" className="ml-auto" disabled={pending}
          onClick={() => run(() => setInquiryStatus(row.id, row.quoted.length ? 'costed' : 'pending_cost'))}>改回進行中</Button>
        <ErrorText error={error} />
      </div>
    );
  }
  if (!isOpen(row)) return null;
  return (
    <div className="rounded-md border border-teal-200 bg-teal-50/60 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-700">客戶回覆了嗎？</span>
        {row.sent_date && <span className="text-xs text-slate-500">{md(row.sent_date)} 報給客戶</span>}
        <span className="ml-auto flex flex-wrap gap-2">
          {onDeal && <Button type="button" size="sm" onClick={onDeal}><Handshake size={14} />客戶答應了</Button>}
          <Button type="button" size="sm" variant="secondary" onClick={() => setAsking((v) => !v)} aria-expanded={asking}>客戶不要了</Button>
        </span>
      </div>
      {asking && (
        <div className="mt-2 space-y-2 border-t border-teal-100 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500">原因（可不填）</span>
            {LOST_REASONS.map((x) => (
              <button key={x} type="button" aria-pressed={reason === x} onClick={() => setReason(reason === x ? '' : x)}
                className={cn('h-7 rounded-full border px-2.5 text-xs', reason === x ? 'border-slate-700 bg-slate-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-slate-500')}>{x}</button>
            ))}
          </div>
          <Input aria-label="客戶不要的原因" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="或自己寫，例如：客戶說太貴" />
          <ErrorText error={error} />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => run(() => setInquiryStatus(row.id, 'lost', reason.trim() || undefined), { onOk: () => setAsking(false) })}>
              {pending ? '處理中…' : '確定：客戶不要了'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>先不要</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 填客戶時：這位客戶之前賣多少（同品名排前面），一按帶入 */
function LastPrices({ list, onApply }: { list: LastPrice[]; onApply: (p: LastPrice) => void }) {
  if (!list.length) return null;
  return (
    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs" role="group" aria-label="這位客戶之前的價格">
      <div className="mb-1 text-slate-500">這位客戶之前的價格</div>
      <ul className="space-y-1">
        {list.map((p) => {
          const price = p.pricing === 'per_kg' ? perKg(p.unit, p.currency) : `整筆 ${money(p.total, p.currency)}`;
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-slate-400">{md(p.date)}</span>
              <span>{p.product_name}{p.same_product && <span className="ml-1 text-[11px] text-blue-700">同品名</span>}</span>
              <span className="text-slate-400">{p.transport_mode}</span>
              <b>{price}</b>
              {p.won && <Badge tone="teal">成交過</Badge>}
              <button type="button" onClick={() => onApply(p)} aria-label={`帶入 ${md(p.date)} ${p.product_name} ${price}`}
                className="ml-auto h-7 rounded border border-blue-300 bg-white px-2 text-blue-700 hover:bg-blue-50">帶入</button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type CostForm = { pricing: Pricing; amount: string; currency: string; rate: string };

function RowEditor({ row, seed, onNext, suppliers, showCost, transportModes, rates, rules, customers, products, quotations, notice, onSavedWithIssue, onDone, onPreview, onLine, onDuplicate, onDeal, marginAlert }: {
  row: QuickRow | null;
  seed?: Seed;
  onNext: (seed: Seed, product: string) => void;
  suppliers: QuickSupplier[];
  showCost: boolean;
  transportModes: string[];
  rates: Record<string, string | null>;
  rules: Rules;
  customers: { id: string; name: string }[];
  products: string[];
  quotations: boolean;
  notice?: string;
  onSavedWithIssue: (id: string, text: string) => void;
  onDone: () => void;
  onPreview?: () => void;
  onLine?: () => void;
  onDuplicate?: () => void;
  onDeal?: () => void;
  marginAlert: MarginAlert | null;
}) {
  const today = todayTaipei();
  // 新增的列：先選好照片，按「儲存」後自動上傳
  const [files, setFiles] = useState<File[]>([]);
  // 還沒有價格的廠商：先選好回覆截圖，存好價格後自動上傳
  const [replyFiles, setReplyFiles] = useState<Record<string, File[]>>({});
  const [upMsg, setUpMsg] = useState<string | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const sellKg = row ? row.sell_pricing === 'per_kg' : (seed?.sell_pricing ?? 'per_kg') === 'per_kg';
  const [f, setF] = useState({
    customer_name: row?.customer_name ?? seed?.customer_name ?? '',
    product_name: row?.product_name ?? seed?.product_name ?? '',
    inquiry_date: row?.inquiry_date ?? seed?.inquiry_date ?? today,
    pickup_date: row?.pickup_date ?? '',
    eta_date: row?.eta_date ?? '',
    direction: row?.direction ?? seed?.direction ?? 'import',
    bulk_pieces: row ? plain(row.bulk_pieces, 0) : seed?.bulk_pieces ?? '',
    bulk_weight_kg: row ? plain(row.bulk_weight_kg, 3) : seed?.bulk_weight_kg ?? '',
    bulk_cbm: row ? plain(row.bulk_cbm) : seed?.bulk_cbm ?? '',
    sell_pricing: (row?.sell_pricing ?? seed?.sell_pricing ?? 'per_kg') as Pricing,
    sell_price: row ? (sellKg ? plain(row.sell_unit_price, 4) : plain(row.sell_price, 2)) : seed?.sell_price ?? '',
    sell_currency: row?.sell_currency ?? seed?.sell_currency ?? 'TWD',
    transport_mode: row?.transport_mode ?? seed?.transport_mode ?? transportModes[0] ?? '海運',
    source: row?.source ?? seed?.source ?? 'line',
    notes: row?.notes ?? '',
  });
  const [dims, setDims] = useState<DimForm[]>(() => {
    const list = row ? (row.bulk_dims ?? []).map((d) => ({ l: plain(d.l), w: plain(d.w), h: plain(d.h), qty: plain(d.qty) })) : seed?.dims ?? [];
    return list.length ? list : [emptyDim()];
  });
  const [costs, setCosts] = useState<Record<string, CostForm>>(() => Object.fromEntries(suppliers.map((s) => {
    const c = row?.costs?.[s.id];
    if (c) {
      const kg = c.method === 'per_kg';
      return [s.id, { pricing: kg ? 'per_kg' : 'fixed', amount: kg ? plain(c.unit, 4) : plain(c.total, 2), currency: c.currency, rate: c.currency === 'TWD' ? '' : plain(c.rate) }];
    }
    const k = seed?.cost_kinds?.[s.id];
    return [s.id, { pricing: k?.pricing ?? 'per_kg', amount: '', currency: k?.currency ?? 'TWD', rate: '' }];
  })));
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const setCost = (id: string, k: keyof CostForm, v: string) => setCosts((p) => ({ ...p, [id]: { ...p[id], [k]: v } }));
  const rateOf = (cur: string, typed?: string) => (cur === 'TWD' ? '1' : typed || rates[cur] || '');
  const { pending, error, run } = useAction();
  const hasItems = (row?.item_count ?? 0) > 0;
  const recentCustomers = customers.slice(0, 6).map((c) => c.name);

  // 傳明細表 → 讀出總重（順便材積、件數）：還空著就填進去；已經填了就不蓋掉，只給「改成 …」按鈕
  const [docRead, setDocRead] = useState<DocRead | null>(null);
  const curRef = useRef({ kg: f.bulk_weight_kg, cbm: f.bulk_cbm, pieces: f.bulk_pieces, dims: false, charge: (kg: string, _cbm: string) => kg });
  const readSeq = useRef(0);
  const readDoc = async (src: { file: File } | { id: string; name: string }) => {
    const name = 'file' in src ? src.file.name : src.name;
    const seq = ++readSeq.current;
    setDocRead({ name, state: 'reading' });
    const fd = new FormData();
    if ('file' in src) fd.append('file', src.file); else fd.append('attachment_id', src.id);
    let j: { best?: CargoWeight | null; others?: CargoWeight[]; cbm?: DocMeasure | null; pieces?: DocMeasure | null; error?: string } = {};
    try {
      const res = await fetch('/api/cargo-list', { method: 'POST', body: fd });
      j = await res.json().catch(() => ({ error: '讀取失敗' }));
    } catch {
      j = { error: '連線失敗，請檢查網路' };
    }
    if (seq !== readSeq.current) return;
    const cur = curRef.current;
    const best = j.best ?? null;
    const cbm = j.cbm ?? null;
    const pieces = j.pieces ?? null;
    const filled = !!best && !cur.kg.trim();
    // 有填尺寸的話材積、件數是用尺寸算的，不另外填
    let cbmFilled = !!cbm && !cur.dims && !cur.cbm.trim();
    const piecesFilled = !!pieces && !cur.dims && !cur.pieces.trim();
    // 填了材積會讓計費重量變大（材積重比貨重大）→ 運費會跟著變，不自動填，讓業務自己決定
    let cbmHeld: { from: string; to: string } | undefined;
    if (cbmFilled) {
      const kgAfter = filled ? best!.kg : cur.kg;
      const from = cur.charge(kgAfter, '0');
      const to = cur.charge(kgAfter, cbm!.v);
      if (D(to).gt(D(from))) { cbmFilled = false; cbmHeld = { from, to }; }
    }
    if (filled || cbmFilled || piecesFilled) {
      setF((p) => ({ ...p, ...(filled ? { bulk_weight_kg: best!.kg } : {}), ...(cbmFilled ? { bulk_cbm: cbm!.v } : {}), ...(piecesFilled ? { bulk_pieces: pieces!.v } : {}) }));
    }
    setDocRead({ name, state: 'done', best, others: j.others ?? [], cbm, pieces, error: best ? undefined : j.error, filled, cbmFilled, piecesFilled, cbmHeld });
  };
  const applyDocWeight = (kg: string) => { setF((p) => ({ ...p, bulk_weight_kg: kg })); setDocRead((d) => (d && d.state === 'done' ? { ...d, filled: true, picked: kg } : d)); };
  const applyDocExtra = (k: 'bulk_cbm' | 'bulk_pieces', v: string) => setF((p) => ({ ...p, [k]: v }));

  // 即時試算：尺寸 → 材積、件數；計費重量（依計費規則）
  const dt = hasItems ? null : dimsTotals(dims);
  const cbmLive = hasItems ? row?.cbm ?? '' : dt ? dt.cbm : f.bulk_cbm;
  const piecesLive = hasItems ? row?.pieces ?? 0 : dt ? dt.pieces : Number(f.bulk_pieces || 0);
  const weightLive = hasItems ? row?.weight_kg ?? '' : f.bulk_weight_kg;
  const totals = { pieces: piecesLive, total_weight_kg: D(weightLive).toFixed(3), total_cbm: D(cbmLive).toFixed(6), volume_cm3: D(cbmLive).mul(1_000_000).toFixed(2) };
  const ruleFor = (sid: string | null) => rules[`${sid ?? '-'}|${f.transport_mode}`] ?? null;
  const chFor = (sid: string | null) => computeChargeable(totals, ruleFor(sid));
  const sellCh = chFor(null);
  const minKg = ruleFor(null)?.min_chargeable_weight != null ? String(ruleFor(null)?.min_chargeable_weight) : null;
  const hasCargo = D(weightLive).gt(0) || D(cbmLive).gt(0);
  // 尺寸、材積、件數是選填：只填貨重就能算運費（每公斤價格 × 貨重）；有填過的才自動打開
  const hasExtra = dims.some((d) => d.l.trim() || d.w.trim() || d.h.trim() || d.qty.trim()) || !!f.bulk_cbm?.trim() || !!f.bulk_pieces?.trim();
  const [moreOpen, setMoreOpen] = useState(false);
  const showMore = hasExtra || moreOpen;
  curRef.current = {
    kg: f.bulk_weight_kg, cbm: f.bulk_cbm, pieces: f.bulk_pieces, dims: !!dt,
    // 照賣價的計費規則算計費重量（看填了材積會不會變）
    charge: (kg: string, cbm: string) => computeChargeable({ pieces: 0, total_weight_kg: D(kg).toFixed(3), total_cbm: D(cbm).toFixed(6), volume_cm3: D(cbm).mul(1_000_000).toFixed(2) }, ruleFor(null)).chargeable_weight_kg,
  };
  const liveCost = (sid: string): (CostLike & { kg: string }) | null => {
    const c = costs[sid];
    if (!c?.amount.trim()) return null;
    const kg = chFor(sid).chargeable_weight_kg;
    const total = c.pricing === 'per_kg' ? D(c.amount).mul(D(kg)).toFixed(2) : c.amount.trim();
    return { total, currency: c.currency, rate: rateOf(c.currency, c.rate), method: c.pricing, unit: c.pricing === 'per_kg' ? c.amount.trim() : null, kg };
  };
  const live = Object.fromEntries(suppliers.map((s) => [s.id, liveCost(s.id)]));
  const best = showCost ? cheapestOf(live, suppliers.map((s) => s.id)) : null;
  const sellTotal = f.sell_price.trim()
    ? f.sell_pricing === 'per_kg' ? (D(sellCh.chargeable_weight_kg).gt(0) ? D(f.sell_price).mul(D(sellCh.chargeable_weight_kg)).toFixed(2) : null) : f.sell_price.trim()
    : null;
  const sellLive = { method: f.sell_pricing, unit: f.sell_pricing === 'per_kg' ? f.sell_price.trim() || null : null, total: sellTotal, currency: f.sell_currency, rate: rateOf(f.sell_currency) };
  // 價差太低：跟比較便宜的那家比（只提醒，照樣可以儲存）
  const priced = suppliers.map((s) => live[s.id]).filter((c): c is NonNullable<typeof c> => !!c);
  const refCost = best ? live[best] : priced.length === 1 ? priced[0] : null;
  const bestGap = showCost && refCost && f.sell_price.trim() ? priceGap(sellLive, refCost) : null;
  const lowNote = bestGap ? lowGap(bestGap, marginAlert) : null;

  // 這位客戶之前賣多少（客戶名稱要跟客戶名單一樣才查）
  const [lastPrices, setLastPrices] = useState<LastPrice[]>([]);
  const knownCustomer = customers.find((c) => c.name.trim().toLowerCase() === f.customer_name.trim().toLowerCase())?.name ?? null;
  const productKey = f.product_name.trim();
  useEffect(() => {
    if (!knownCustomer) { setLastPrices([]); return; }
    let alive = true;
    const t = setTimeout(() => {
      customerLastPrices(knownCustomer, productKey, row?.id ?? null).then((r) => { if (alive && r.ok) setLastPrices(r.data ?? []); }).catch(() => {});
    }, 350);
    return () => { alive = false; clearTimeout(t); };
  }, [knownCustomer, productKey, row?.id]);
  // 重複提醒：同一位客戶、同一個品名、同一天已經有一筆（只提醒，照樣可以儲存）
  const [sameDay, setSameDay] = useState<SameDayRow[]>([]);
  useEffect(() => {
    if (!knownCustomer || !productKey || !f.inquiry_date) { setSameDay([]); return; }
    let alive = true;
    const t = setTimeout(() => {
      sameDayRows(knownCustomer, productKey, f.inquiry_date, row?.id ?? null).then((r) => { if (alive && r.ok) setSameDay(r.data ?? []); }).catch(() => {});
    }, 400);
    return () => { alive = false; clearTimeout(t); };
  }, [knownCustomer, productKey, f.inquiry_date, row?.id]);
  const applyLast = (p: LastPrice) => setF((x) => ({
    ...x,
    sell_pricing: p.pricing,
    sell_price: p.pricing === 'per_kg' ? plain(p.unit, 4) : plain(p.total, 2),
    sell_currency: p.currency,
  }));

  // 新增時游標直接放在要填的欄位（手機不自動跳鍵盤）
  const customerRef = useRef<HTMLInputElement>(null);
  const productRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (row || window.matchMedia('(pointer: coarse)').matches) return;
    (seed ? productRef : customerRef).current?.focus();
  }, [row, seed]);

  // 從 LINE 貼上
  const applyLine = (text: string, keepNote: boolean) => {
    const r = parseLineMessage(text, { today, customers: customers.map((c) => c.name), products, transportModes });
    setF((p) => ({
      ...p,
      ...(r.customer_name ? { customer_name: r.customer_name } : {}),
      ...(r.product_name ? { product_name: r.product_name } : {}),
      ...(r.direction ? { direction: r.direction } : {}),
      ...(r.transport_mode ? { transport_mode: r.transport_mode } : {}),
      ...(r.bulk_weight_kg ? { bulk_weight_kg: r.bulk_weight_kg } : {}),
      ...(r.bulk_cbm ? { bulk_cbm: r.bulk_cbm } : {}),
      ...(r.bulk_pieces ? { bulk_pieces: r.bulk_pieces } : {}),
      ...(r.pickup_date ? { pickup_date: r.pickup_date } : {}),
      ...(r.eta_date ? { eta_date: r.eta_date } : {}),
      ...(keepNote ? { notes: p.notes.trim() ? `${p.notes.trim()}\n${text.trim()}` : text.trim() } : {}),
    }));
    if (r.dims?.length) setDims(r.dims);
    if (r.dims?.length || r.bulk_cbm || r.bulk_pieces) setMoreOpen(true);
    return r.found;
  };

  const submit = (next = false) => {
    setLocalErr(null);
    const filled = dims.filter((d) => d.l.trim() || d.w.trim() || d.h.trim() || d.qty.trim());
    if (filled.some((d) => !(d.l.trim() && d.w.trim() && d.h.trim() && d.qty.trim()))) {
      setLocalErr('尺寸要填完整：長、寬、高（公分）和件數；不用的那行按 ✕ 拿掉');
      return;
    }
    const match = customers.find((c) => c.name.trim().toLowerCase() === f.customer_name.trim().toLowerCase());
    const failed: string[] = [];
    run(async () => {
      const r = await saveQuickRow(row?.id ?? null, {
        ...f,
        bulk_cbm: dt ? null : f.bulk_cbm,
        bulk_pieces: dt ? null : f.bulk_pieces,
        bulk_dims: hasItems ? [] : filled,
        customer_id: match?.id ?? null,
        customer_name: f.customer_name.trim(),
        costs: showCost ? suppliers.map((s) => ({ supplier_id: s.id, pricing: costs[s.id].pricing, amount: costs[s.id].amount, currency: costs[s.id].currency, rate: rateOf(costs[s.id].currency, costs[s.id].rate) })) : [],
      });
      if (r.ok && r.data) {
        const jobs: { file: File; fields: Record<string, string> }[] = files.map((file) => ({ file, fields: { inquiry_id: r.data!.id, category: isImageFile(file) ? 'photo' : 'document' } }));
        for (const [sid, list] of Object.entries(replyFiles)) {
          const qid = r.data.quotes?.[sid];
          if (qid) list.forEach((file) => jobs.push({ file, fields: { supplier_quote_id: qid, category: 'supplier_reply' } }));
        }
        for (let i = 0; i < jobs.length; i += 1) {
          setUpMsg(`上傳 ${i + 1}/${jobs.length}…`);
          const err = await uploadFile(jobs[i].file, jobs[i].fields);
          if (err) failed.push(`「${jobs[i].file.name}」${err}`);
        }
        setUpMsg(null);
      }
      return r;
    }, {
      onOk: (data) => {
        if (data && failed.length) onSavedWithIssue(data.id, `已儲存，但 ${failed.length} 個檔案沒有上傳成功（${failed.join('；')}），請在下面再上傳一次`);
        else if (next) onNext({ customer_name: f.customer_name.trim(), inquiry_date: f.inquiry_date, direction: f.direction, transport_mode: f.transport_mode, source: f.source }, f.product_name.trim());
        else onDone();
      },
    });
  };

  const gapLines = showCost ? suppliers.flatMap((s) => {
    const c = live[s.id];
    const g = c ? priceGap(sellLive, c) : null;
    return g ? [{ id: s.id, ...gapText(g, s.name) }] : [];
  }) : [];

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {notice && <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</div>}
      {row && <CustomerAnswer row={row} onDeal={onDeal} />}
      {!row && <PasteFromLine onApply={applyLine} />}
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
      {sameDay.length > 0 && (
        <p role="note" aria-label="可能重複" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          ⚠ <b>是不是重複了？</b>{knownCustomer} 在 {md(f.inquiry_date)} 已經有{sameDay.length > 1 ? ` ${sameDay.length} 筆` : '一筆'}「{productKey}」：
          {sameDay.map((x, i) => (
            <span key={x.id}>{i > 0 && '、'}{x.inquiry_no}（{[x.created_by_name && `${x.created_by_name}建立`, x.weight_kg && Number(x.weight_kg) > 0 && `${num(x.weight_kg)} kg`, x.won && '已成交'].filter(Boolean).join('，') || '已存'}）</span>
          ))}
          。如果是另一批貨，照樣儲存就好。
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="進口 / 出口" required>
          <Segmented name="進口／出口" value={f.direction} onChange={(v) => set('direction', v)} options={[['import', '進口'], ['export', '出口']]} />
        </Field>
        <Field label="海運 / 海快" required>
          <Segmented name="運輸方式" value={f.transport_mode} onChange={(v) => set('transport_mode', v)} options={transportModes.map((m) => [m, m] as [string, string])} />
        </Field>
        <Field label="ETA" className="lg:col-span-2">
          <DateQuick ariaLabel="ETA" value={f.eta_date} onChange={(v) => set('eta_date', v)} base={f.pickup_date || today} quick={[['+3 天', 3], ['+5 天', 5], ['+7 天', 7]]} clear />
        </Field>
      </div>

      <div className="rounded-md border border-slate-200 bg-white p-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-slate-700">
          貨重
          <span className="text-xs font-normal text-slate-400">{hasItems ? '這筆有逐件尺寸明細，要改請到詳細頁' : '只要填總重量；運費＝每公斤價格 × 貨重'}</span>
        </div>
        {hasItems ? (
          <div className="flex h-9 items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 text-sm text-slate-600">{row ? cargoText(row) || '—' : ''}{row?.pieces ? `（${row.pieces} 件）` : ''}</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="w-44"><UnitInput label="貨重 KG" unit="KG" mode="decimal" big placeholder="例如 266.8" value={f.bulk_weight_kg} onChange={(v) => set('bulk_weight_kg', v)} /></div>
              <span className="text-xs text-slate-500">貨物明細（尺寸、照片）不用打，有出貨電子檔就傳在下面「貨物照片／明細表」，系統會讀出總重、材積、件數。</span>
            </div>
            {docRead && <DocWeightNote d={docRead} current={f.bulk_weight_kg} onUse={applyDocWeight} onClose={() => { readSeq.current++; setDocRead(null); }}
              extra={{ cbm: f.bulk_cbm, pieces: f.bulk_pieces, dims: dt ? { cbm: String(dt.cbm), pieces: dt.pieces } : null }} onUseExtra={applyDocExtra} />}
            {showMore ? (
              <div className="mt-3 rounded-md border border-dashed border-slate-300 bg-slate-50/60 p-2.5">
                <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 text-xs font-medium text-slate-600">
                  尺寸 / 材積 / 件數（選填）
                  <span className="font-normal text-slate-400">填長寬高（公分）會自動算材積；{ruleFor(null)?.chargeable_basis === 'actual' ? `「${f.transport_mode}」只照實重算，材積只是記錄、寫在報價上` : '材積重比貨重大時，依計費規則用材積重'}</span>
                  {!hasExtra && <button type="button" onClick={() => setMoreOpen(false)} className="ml-auto font-normal text-slate-500 hover:underline">收起</button>}
                </div>
                <DimsEditor dims={dims} setDims={setDims} />
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:max-w-xs">
                  <UnitInput label="材積 CBM" unit="CBM" mode="decimal" placeholder="總材積" value={dt ? D(dt.cbm).toDecimalPlaces(4).toString() : f.bulk_cbm} onChange={(v) => set('bulk_cbm', v)} auto={!!dt} />
                  <UnitInput label="件數" unit="件" mode="numeric" placeholder="總件數" value={dt ? String(dt.pieces) : f.bulk_pieces} onChange={(v) => set('bulk_pieces', v)} auto={!!dt} />
                </div>
                {dt && <p className="mt-1 text-xs text-slate-500">材積、件數由上面的尺寸自動算。</p>}
              </div>
            ) : (
              <button type="button" onClick={() => setMoreOpen(true)} className="mt-2 text-xs font-medium text-blue-700 hover:underline">＋ 加尺寸 / 材積 / 件數（選填）</button>
            )}
          </>
        )}
        {hasCargo && (
          <p className="mt-2 text-xs text-slate-600">
            計費重量 <b className="text-slate-800">{num(sellCh.chargeable_weight_kg)} kg</b>
            <span className="text-slate-400">
              （{!ruleFor(null)
                ? `「${f.transport_mode}」沒有計費規則，用實重`
                : D(sellCh.volumetric_weight_kg).gt(D(weightLive || 0)) && D(sellCh.chargeable_weight_kg).gt(D(weightLive || 0))
                  ? `依「${sellCh.rule_name}」，材積重 ${num(sellCh.volumetric_weight_kg)} kg 比實重大`
                  : D(sellCh.chargeable_weight_kg).eq(D(weightLive || 0))
                    ? `＝貨重，依「${sellCh.rule_name}」${ruleFor(null)?.chargeable_basis === 'actual' ? '只照實重，不算材積' : ''}`
                    : minKg && D(weightLive || 0).lt(D(minKg)) && D(sellCh.chargeable_weight_kg).eq(D(minKg))
                      ? `貨重 ${num(weightLive || 0)} kg 不到「${sellCh.rule_name}」的最低計費 ${num(minKg)} kg`
                      : `貨重 ${num(weightLive || 0)} kg，依「${sellCh.rule_name}」進位`}
              ；規則在系統設定 → 計費規則）
            </span>
          </p>
        )}
      </div>

      {showCost && (
        <div className="rounded-md border border-slate-200 bg-white p-3">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-slate-700">
            廠商價格<span className="text-xs font-normal text-slate-400">填一公斤多少錢（也可以選整筆）；沒報價就空白。只有可看成本的人看得到，改價格會另存新版本</span>
          </div>
          <div className={cn('grid gap-3', suppliers.length > 1 && 'sm:grid-cols-2')}>
            {suppliers.map((s) => {
              const c = costs[s.id];
              const lc = live[s.id];
              const twd = lc && c.currency !== 'TWD' ? toTwdAmount(lc) : null;
              return (
                <div key={s.id} className={cn('rounded-md border p-2.5', best === s.id ? 'border-green-400 bg-green-50' : 'border-slate-200')}>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                    <span className="font-semibold">{s.name}</span>
                    {best === s.id && <span className="text-xs font-medium text-green-700">✓ 比較便宜</span>}
                    <span className="ml-auto"><Segmented name={`${s.name} 計價`} size="sm" value={c.pricing} onChange={(v) => setCost(s.id, 'pricing', v)} options={PRICINGS} /></span>
                  </div>
                  <div className="relative">
                    <Input inputMode="decimal" aria-label={`${s.name} 價格`} className="pr-14" placeholder={c.pricing === 'per_kg' ? '例如 55' : '例如 1500'} value={c.amount} onChange={(e) => setCost(s.id, 'amount', e.target.value)} />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">{c.pricing === 'per_kg' ? `${c.currency}/kg` : `${c.currency} 整筆`}</span>
                  </div>
                  <div className="mt-1.5"><Segmented name={`${s.name} 幣別`} size="sm" value={c.currency} onChange={(v) => setCost(s.id, 'currency', v)} options={CURRENCIES} /></div>
                  {c.currency !== 'TWD' && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      匯率 1 {c.currency} =
                      <Input inputMode="decimal" aria-label={`${s.name} 匯率`} className="h-7 w-24" value={c.rate || rates[c.currency] || ''} onChange={(e) => setCost(s.id, 'rate', e.target.value)} /> TWD
                    </div>
                  )}
                  {lc && (
                    <div className="mt-1.5 text-xs text-slate-600">
                      {c.pricing === 'per_kg'
                        ? (D(lc.kg).gt(0) ? <>× 計費 {num(lc.kg)} kg ≈ <b>{money(lc.total, c.currency)}</b></> : <span className="text-amber-700">填了貨重才算得出總金額</span>)
                        : <>整筆 {money(lc.total, c.currency)}</>}
                      {twd && D(twd).gt(0) && <span className="text-slate-400">（≈ {money(twd, 'TWD')}）</span>}
                    </div>
                  )}
                  <ReplyShots name={s.name} cost={row?.costs?.[s.id]} files={replyFiles[s.id] ?? []} hasAmount={!!c.amount.trim()}
                    setFiles={(list) => setReplyFiles((p) => ({ ...p, [s.id]: list }))} />
                </div>
              );
            })}
          </div>
          {suppliers.length > 1 && <p className="mt-2 text-xs text-slate-400">兩家都填時，系統換算台幣後標出比較便宜的那家（只是標示，不會自動選廠商）。</p>}
        </div>
      )}

      <div className="rounded-md border border-slate-200 bg-white p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700">
          賣價<span className="text-xs font-normal text-slate-400">{row?.quote_total != null ? `已有正式報價單 ${row.quotation_no}，表上顯示報價單金額` : '給客戶的價格'}</span>
          <span className="ml-auto"><Segmented name="賣價計價" size="sm" value={f.sell_pricing} onChange={(v) => set('sell_pricing', v)} options={PRICINGS} /></span>
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,16rem)_1fr] sm:items-start">
          <div className="relative">
            <Input inputMode="decimal" aria-label="賣價" className="pr-14" placeholder={f.sell_pricing === 'per_kg' ? '例如 70' : '例如 2500'} value={f.sell_price} onChange={(e) => set('sell_price', e.target.value)} />
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">{f.sell_pricing === 'per_kg' ? `${f.sell_currency}/kg` : `${f.sell_currency} 整筆`}</span>
          </div>
          <Segmented name="賣價幣別" size="sm" value={f.sell_currency} onChange={(v) => set('sell_currency', v)} options={CURRENCIES} />
        </div>
        {f.sell_price.trim() && f.sell_pricing === 'per_kg' && (
          <p className="mt-1.5 text-xs text-slate-600">
            {sellTotal ? <>× 計費 {num(sellCh.chargeable_weight_kg)} kg ≈ <b>{money(sellTotal, f.sell_currency)}</b></> : <span className="text-amber-700">填了貨重才算得出總金額</span>}
          </p>
        )}
        {gapLines.length > 0 && (
          <ul className="mt-1.5 space-y-0.5 text-xs" aria-label="價差">
            {gapLines.map((g) => <li key={g.id} className={g.loss ? 'text-red-600' : 'text-green-700'}>{g.text}{g.loss ? '　⚠ 賣價比成本低' : ''}</li>)}
          </ul>
        )}
        {lowNote && (
          <p role="note" className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            ⚠ 價差偏低：{lowNote}。只是提醒，可以照樣儲存（設定在 系統設定 → 一般設定 → 價差提醒）。
          </p>
        )}
        <LastPrices list={lastPrices} onApply={applyLast} />
      </div>

      <RowPhotos row={row} files={files} setFiles={setFiles} onDoc={hasItems ? undefined : readDoc} />

      <details className="rounded-md border border-slate-200 bg-white px-3 py-2" open={!!row?.notes || (!row && !!f.notes)}>
        <summary className="cursor-pointer text-sm text-slate-500">更多（詢價來源、備註）</summary>
        <div className="mt-2 grid gap-3 pb-1 sm:grid-cols-2">
          <Field label="詢價來源"><Segmented name="詢價來源" value={f.source} onChange={(v) => set('source', v)} options={[['line', 'LINE'], ['teams', 'Teams'], ['phone', '電話'], ['other', '其他']]} /></Field>
          <Field label="備註" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        </div>
      </details>

      {row && (row.created_by_name || row.updated_by_name) && (
        <p className="text-xs text-slate-400">建立：{row.created_by_name ?? '—'}　最後修改：{row.updated_by_name ?? '—'}（{row.updated_at}）</p>
      )}
      {!row && <p className="text-xs text-slate-400">只有客戶、品名必填，其他可以之後再補。</p>}
      {/* 儲存列固定在畫面下方（手機在快捷列上面），表單很長也不用捲到底 */}
      <div className="sticky bottom-[var(--tabbar-h)] z-10 -mx-3 -mb-3 flex flex-wrap items-center gap-2 rounded-b-lg border-t border-blue-100 bg-white/95 px-3 py-2 backdrop-blur">
        {(localErr || error) && <div className="w-full"><ErrorText error={localErr ?? error} /></div>}
        <Button type="submit" disabled={pending}>{pending ? (upMsg ?? '儲存中…') : '儲存'}</Button>
        {!row && <Button type="button" variant="secondary" disabled={pending} onClick={() => submit(true)}>儲存，再新增一筆</Button>}
        <Button type="button" variant="ghost" onClick={onDone}>取消</Button>
        {sameDay.length > 0 && <span className="text-xs font-medium text-amber-700">⚠ 同一天已經有一樣的客戶＋品名</span>}
        {row && onLine && <Button type="button" variant="secondary" onClick={onLine}><MessageCircle size={15} />複製給客戶</Button>}
        {row && onDuplicate && <Button type="button" variant="secondary" onClick={onDuplicate}><CopyPlus size={15} />複製成新的一列</Button>}
        {row && onPreview && <Button type="button" variant="secondary" onClick={onPreview}><Eye size={15} />預覽報價單</Button>}
        {row && quotations && canQuote(row) && <Link href={`/quotations/new?inquiry=${row.id}`} className="ml-auto text-sm font-medium text-blue-700 hover:underline">做正式報價單 →</Link>}
        {row && <Link href={`/inquiries/${row.id}`} className={cn('text-sm text-blue-700 hover:underline', !(quotations && canQuote(row)) && 'ml-auto')}>開啟詳細頁（價格紀錄、其他附件）→</Link>}
      </div>
    </form>
  );
}

function UnitInput({ label, unit, mode, value, onChange, auto, big, placeholder }: {
  label: string; unit: string; mode: 'decimal' | 'numeric'; value: string; onChange: (v: string) => void; auto?: boolean; big?: boolean; placeholder?: string;
}) {
  return (
    <div className="relative">
      <Input inputMode={mode} aria-label={label} placeholder={placeholder} value={value} readOnly={auto} title={auto ? '由尺寸自動算' : undefined}
        className={cn(big ? 'h-11! pr-11 text-lg! font-semibold' : 'pr-10', auto && 'bg-slate-50 text-slate-600')}
        onChange={(e) => onChange(e.target.value)} />
      <span className={cn('pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400', big ? 'text-sm font-medium' : 'text-xs')}>{unit}</span>
    </div>
  );
}

/** 長 × 寬 × 高（公分）× 件數，可以好幾種尺寸 */
function DimsEditor({ dims, setDims }: { dims: DimForm[]; setDims: (d: DimForm[]) => void }) {
  const upd = (i: number, k: keyof DimForm, v: string) => setDims(dims.map((d, j) => (j === i ? { ...d, [k]: v } : d)));
  const cell = (i: number, k: keyof DimForm, label: string, hint: string, mode: 'decimal' | 'numeric' = 'decimal') => (
    <span className="w-[4.25rem] shrink-0">
      <Input inputMode={mode} aria-label={`${label}${dims.length > 1 ? ` 第 ${i + 1} 種` : ''}`} placeholder={hint} className="px-1.5 text-center" value={dims[i][k]} onChange={(e) => upd(i, k, e.target.value)} />
    </span>
  );
  return (
    <div className="space-y-1.5">
      {dims.map((d, i) => {
        const n = dims.length > 1 ? ` 第 ${i + 1} 種` : '';
        return (
          <div key={i} className="flex flex-wrap items-center gap-1 text-sm text-slate-500">
            {cell(i, 'l', '長', '長')}×{cell(i, 'w', '寬', '寬')}×{cell(i, 'h', '高', '高')}
            <span className="text-xs">cm ×</span>
            {cell(i, 'qty', '件數', '件數', 'numeric')}
            <span className="text-xs">件</span>
            {(dims.length > 1 || d.l || d.w || d.h || d.qty) && (
              <button type="button" aria-label={`拿掉尺寸${n}`} onClick={() => setDims(dims.length > 1 ? dims.filter((_, j) => j !== i) : [emptyDim()])}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"><X size={14} /></button>
            )}
          </div>
        );
      })}
      {dims.length < 20 && (
        <button type="button" onClick={() => setDims([...dims, emptyDim()])} className="text-xs font-medium text-blue-700 hover:underline">＋ 再加一種尺寸</button>
      )}
    </div>
  );
}

/** 新增一列時：把客戶的 LINE 訊息貼上，自動填欄位（不會自動儲存） */
function PasteFromLine({ onApply }: { onApply: (text: string, keepNote: boolean) => string[] }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [keep, setKeep] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-dashed border-green-500 bg-green-50 px-3 text-xs font-medium text-green-800 hover:bg-green-100">
        <MessageCircle size={14} aria-hidden />從 LINE 貼上，自動填
      </button>
    );
  }
  return (
    <div className="rounded-md border border-green-200 bg-green-50/60 p-3">
      <div className="mb-1.5 text-sm font-medium text-green-900">從 LINE 貼上</div>
      <Textarea aria-label="貼上 LINE 訊息" rows={3} value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }}
        placeholder={'把客戶傳的訊息整段貼在這裡，例如：\n新光貿易 布料 出口 海運 60*40*50 12箱 350公斤 明天提貨'} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={!text.trim()} onClick={() => {
          const found = onApply(text, keep);
          setMsg(found.length ? { ok: true, text: `已填入：${found.join('、')}。請檢查一下再儲存。` } : { ok: false, text: '看不出客戶、尺寸或重量，請自己填。' });
        }}>自動填入</Button>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />原文放進備註
        </label>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); setText(''); setMsg(null); }}>收起</Button>
      </div>
      {msg && <p role="status" className={cn('mt-2 text-xs', msg.ok ? 'text-green-800' : 'text-amber-800')}>{msg.text}</p>}
    </div>
  );
}

// relative：裡面藏著的選檔欄位（sr-only＝absolute）以按鈕為準，不然在可左右捲動的表格裡會跑到表格外、把手機整頁撐寬
const pickBtn = 'relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-blue-300 bg-blue-50 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100';

/** 廠商回覆截圖：放在價格旁邊，對價格有疑問時點開就看得到 */
function ReplyShots({ name, cost, files, setFiles, hasAmount }: {
  name: string; cost?: QuickCost; files: File[]; setFiles: (f: File[]) => void; hasAmount: boolean;
}) {
  const previews = useMemo(() => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : '')), [files]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);
  const box = 'block h-14 w-14 overflow-hidden rounded border border-slate-200 bg-slate-50';
  const saved = cost?.files ?? [];
  return (
    <div className="mt-2 border-t border-slate-100 pt-2">
      <div className="mb-1 text-[11px] text-slate-500">回覆截圖（LINE 截圖、報價單）</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {saved.map((x) => (
          <div key={x.id} className="relative">
            <a href={`/api/files/${x.id}`} target="_blank" rel="noreferrer" title={x.file_name} className={cn(box, 'hover:border-blue-400')}>
              {x.mime.startsWith('image/')
                ? <img src={`/api/files/${x.id}?v=thumb`} alt={x.file_name} loading="lazy" className="h-full w-full object-cover" />
                : <span className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] text-slate-600">{x.file_name.slice(-12)}</span>}
            </a>
            <DeletePhoto id={x.id} name={x.file_name} what="截圖" />
          </div>
        ))}
        {files.map((f, i) => (
          <div key={`${f.name}-${i}`} className="relative">
            <span className={box}>{previews[i] ? <img src={previews[i]} alt={f.name} className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center p-1 text-[10px]">{f.name.slice(-12)}</span>}</span>
            <button type="button" aria-label={`拿掉截圖 ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
              className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-200 bg-white p-0.5 text-slate-500 shadow-sm hover:text-red-600"><X size={13} /></button>
          </div>
        ))}
        {cost ? (
          <FileUploader refs={{ supplier_quote_id: cost.id }} category="supplier_reply" label={`${name} 截圖`} accept="image/*,application/pdf" />
        ) : hasAmount ? (
          <label className={pickBtn} title="存好價格後自動上傳">＋ {name} 截圖
            <input type="file" multiple accept="image/*,application/pdf" className="sr-only" aria-label={`選 ${name} 回覆截圖`}
              onChange={(e) => { setFiles([...files, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
          </label>
        ) : (
          <span className="text-[11px] text-slate-400">先填價格，再放截圖</span>
        )}
      </div>
      {!cost && files.length > 0 && <p className="mt-1 text-[11px] text-slate-500">按「儲存」後會自動上傳這 {files.length} 個檔案。</p>}
    </div>
  );
}

/** 編輯列裡的「貨物照片／明細表」：已存的列直接上傳／刪除；新增的列先選檔案，儲存後自動上傳。
 *  明細表（出貨電子檔 PDF／Excel）傳上來就好，不用一件件打尺寸。 */
const DOC_ACCEPT = 'application/pdf,.pdf,.xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';
const isImageFile = (f: File) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name);
const isDocFile = (f: File) => /\.(pdf|xlsx|xls|csv)$/i.test(f.name) || f.type === 'application/pdf' || f.type.includes('spreadsheet') || f.type === 'application/vnd.ms-excel' || f.type === 'text/csv';

interface CargoWeight { kg: string; how: string }
interface DocMeasure { v: string; how: string }
type DocRead = { name: string; state: 'reading' }
  | {
    name: string; state: 'done'; best: CargoWeight | null; others: CargoWeight[]; error?: string; filled?: boolean; picked?: string;
    cbm?: DocMeasure | null; pieces?: DocMeasure | null; cbmFilled?: boolean; piecesFilled?: boolean;
    /** 材積沒自動填：填了計費重量會從 from 變 to */
    cbmHeld?: { from: string; to: string };
  };
const sameNum = (a: string, b: string) => /^\d+(\.\d+)?$/.test(a.trim()) && /^\d+(\.\d+)?$/.test(b.trim()) && D(a.trim()).eq(D(b.trim()));

/** 明細表讀到的總重：填進去了／跟貨重不一樣（給「改成」按鈕）／讀不到 */
function DocWeightNote({ d, current, onUse, onClose, extra, onUseExtra }: {
  d: DocRead; current: string; onUse: (kg: string) => void; onClose: () => void;
  /** 目前填的材積、件數；有填尺寸的話是尺寸算出來的（dims） */
  extra: { cbm: string; pieces: string; dims: { cbm: string; pieces: number } | null };
  onUseExtra: (k: 'bulk_cbm' | 'bulk_pieces', v: string) => void;
}) {
  const box = 'mt-2 flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs';
  const chip = 'inline-flex h-9 items-center rounded-full border border-current/30 bg-white px-3 font-medium hover:bg-white/70 sm:h-7 sm:px-2.5';
  const x = <button type="button" aria-label="關掉明細表提示" onClick={onClose} className="-m-1 ml-auto shrink-0 rounded p-2 text-slate-400 hover:text-slate-700 sm:m-0 sm:p-0.5"><X size={14} /></button>;
  if (d.state === 'reading') return <div role="status" className={cn(box, 'border-slate-200 bg-slate-50 text-slate-600')}>正在讀「{d.name}」的總重、材積、件數…{x}</div>;

  // 材積、件數（有讀到才講）
  type ExLine = { key: 'cbm' | 'pieces'; label: string; shown: string; state: 'filled' | 'same' | 'differs' | 'dims' | 'held'; how: string; field: 'bulk_cbm' | 'bulk_pieces'; v: string; now?: string; fromDims?: string };
  const ex = ([['cbm', '材積', 'CBM', 'bulk_cbm'], ['pieces', '件數', '件', 'bulk_pieces']] as const).flatMap<ExLine>(([key, label, unit, field]) => {
    const m = d[key];
    if (!m) return [];
    const now = key === 'cbm' ? extra.cbm : extra.pieces;
    const fromDims = extra.dims ? String(key === 'cbm' ? extra.dims.cbm : extra.dims.pieces) : null;
    const filled = key === 'cbm' ? d.cbmFilled : d.piecesFilled;
    const shown = `${num(m.v, 4)} ${unit}`;
    if (fromDims != null) return [{ key, label, shown, state: sameNum(fromDims, m.v) ? 'same' : 'dims', how: m.how, fromDims, field, v: m.v }];
    if (sameNum(now, m.v)) return [{ key, label, shown, state: filled ? 'filled' : 'same', how: m.how, field, v: m.v }];
    if (key === 'cbm' && d.cbmHeld && !now.trim()) return [{ key, label, shown, state: 'held', how: m.how, field, v: m.v }];
    return [{ key, label, shown, state: 'differs', how: m.how, now, field, v: m.v }];
  });
  const exFilled = ex.filter((e) => e.state === 'filled');
  const exSame = ex.filter((e) => e.state === 'same');
  const exDiff = ex.filter((e) => e.state === 'differs');
  const exDims = ex.filter((e) => e.state === 'dims');
  const exHeld = ex.filter((e) => e.state === 'held');
  const extraLines = ex.length > 0 && (
    <div className="space-y-1">
      {exFilled.length > 0 && <div>也讀到{exFilled.map((e) => `${e.label} ${e.shown}（${e.how}）`).join('、')}，已經填進「尺寸／材積／件數」，請核對。</div>}
      {exSame.length > 0 && <div>✓ {exSame.map((e) => `${e.label} ${e.shown}`).join('、')}跟填的一樣。</div>}
      {exHeld.map((e) => (
        <div key={e.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>明細表{e.label} {e.shown}（{e.how}）<b>沒有自動填</b>：照現在的計費規則，填了材積，計費重量會從 {num(d.cbmHeld!.from)} kg 變 {num(d.cbmHeld!.to)} kg（材積重比貨重大），運費會跟著變。</span>
          <button type="button" className={chip} onClick={() => onUseExtra(e.field, e.v)}>填材積 {e.shown}</button>
        </div>
      ))}
      {exDims.map((e) => <div key={e.key}>明細表寫{e.label} {e.shown}（{e.how}），現在是用你填的尺寸算 {num(e.fromDims!, 4)}，沒有改。</div>)}
      {exDiff.map((e) => (
        <div key={e.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>⚠ 明細表{e.label} {e.shown}（{e.how}），跟你填的 {e.now?.trim() ? e.now.trim() : '（空白）'} 不一樣。</span>
          <button type="button" className={chip} onClick={() => onUseExtra(e.field, e.v)}>{e.label}改成 {e.shown}</button>
        </div>
      ))}
    </div>
  );
  const extraWarn = exDiff.length > 0 || exHeld.length > 0;

  if (!d.best) {
    return (
      <div role="note" aria-label="明細表總重" className={cn(box, extraWarn ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-600')}>
        <div className="min-w-0 space-y-1">
          <div>「{d.name}」讀不到總重：{d.error ?? '找不到「合計」列或重量欄'}{d.error ? '' : '，請看檔案手動填貨重'}。</div>
          {extraLines}
        </div>
        {x}
      </div>
    );
  }
  const same = sameNum(current, d.best.kg);
  const opts = [d.best, ...d.others].filter((o) => !sameNum(current, o.kg));
  return (
    <div role="note" aria-label="明細表總重" className={cn(box, same && !extraWarn ? 'border-green-200 bg-green-50 text-green-900' : 'border-amber-300 bg-amber-50 text-amber-900')}>
      <div className="min-w-0 space-y-1">
        <div>
          {same
            ? <>✓ 從「{d.name}」讀到總重 <b>{num(d.best.kg)} kg</b>{d.filled && !d.picked ? '，已經填進貨重' : '，跟貨重一樣'}（{d.best.how}）。{d.filled && !d.picked ? '請核對一下。' : ''}</>
            : <>⚠ 「{d.name}」讀到總重 <b>{num(d.best.kg)} kg</b>（{d.best.how}），跟你填的 {current.trim() ? `${num(current.trim())} kg` : '（空白）'} 不一樣。</>}
        </div>
        {opts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {opts.map((o) => (
              <button key={o.kg} type="button" onClick={() => onUse(o.kg)} title={o.how} className={chip}>
                {o === d.best ? `改成 ${num(o.kg)} kg` : `改用 ${num(o.kg)} kg（${o.how}）`}
              </button>
            ))}
          </div>
        )}
        {extraLines}
      </div>
      {x}
    </div>
  );
}

function RowPhotos({ row, files, setFiles, onDoc }: {
  row: QuickRow | null; files: File[]; setFiles: (f: File[]) => void;
  /** 選了明細表檔案（或按「讀總重」）→ 讀出總重 */
  onDoc?: (src: { file: File } | { id: string; name: string }) => void;
}) {
  const touch = useTouchDevice();
  const previews = useMemo(() => files.map((f) => (isImageFile(f) ? URL.createObjectURL(f) : '')), [files]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);
  const readFirstDoc = (list: File[]) => { const d = list.find((f) => !isImageFile(f)); if (d && onDoc) onDoc({ file: d }); };
  const add = (list: FileList | null, docs = false) => {
    const picked = Array.from(list ?? []).filter((f) => (docs ? isDocFile(f) || isImageFile(f) : isImageFile(f)));
    setFiles([...files, ...picked]);
    if (docs) readFirstDoc(picked);
  };
  const box = 'block h-20 w-20 overflow-hidden rounded-md border border-slate-200 bg-slate-50';
  const chip = 'inline-flex h-8 max-w-[14rem] items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 pl-2 pr-7 text-xs text-slate-700';
  const nImg = files.filter(isImageFile).length;
  return (
    <div className="rounded-md border border-slate-200 bg-white p-3">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-medium text-slate-700">
        貨物照片／明細表<span className="text-xs font-normal text-slate-400">出貨電子檔（PDF、Excel）直接傳上來，不用打細項；手機可以直接拍照，照片會自動壓縮，永久保存在系統內</span>
      </div>
      {(row?.docs.length || files.some((f) => !isImageFile(f))) ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {row?.docs.map((d) => (
            <span key={d.id} className="relative">
              <a href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" title={d.file_name} className={cn(chip, 'hover:border-blue-400 hover:text-blue-700')}>
                <FileText size={14} aria-hidden className="shrink-0 text-red-600" /><span className="truncate">{d.file_name}</span>
              </a>
              <DeletePhoto id={d.id} name={d.file_name} what="檔案" />
              {onDoc && <button type="button" onClick={() => onDoc({ id: d.id, name: d.file_name })} aria-label={`讀總重 ${d.file_name}`}
                className="ml-1 h-8 rounded-md px-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50">讀總重</button>}
            </span>
          ))}
          {!row && files.map((f, i) => (isImageFile(f) ? null : (
            <span key={`${f.name}-${i}`} className="relative">
              <span className={chip}><FileText size={14} aria-hidden className="shrink-0 text-red-600" /><span className="truncate">{f.name}</span></span>
              <button type="button" aria-label={`拿掉檔案 ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
                className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-200 bg-white p-0.5 text-slate-500 shadow-sm hover:text-red-600"><X size={13} /></button>
            </span>
          )))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-start gap-2">
        {row?.photos.map((p) => (
          <div key={p.id} className="relative">
            <a href={`/api/files/${p.id}`} target="_blank" rel="noreferrer" title={p.file_name} className={cn(box, 'hover:border-blue-400')}>
              <img src={`/api/files/${p.id}?v=thumb`} alt={p.file_name} loading="lazy" className="h-full w-full object-cover" />
            </a>
            <DeletePhoto id={p.id} name={p.file_name} />
          </div>
        ))}
        {!row && files.map((f, i) => (isImageFile(f) ? (
          <div key={previews[i]} className="relative">
            <span className={box}><img src={previews[i]} alt={f.name} className="h-full w-full object-cover" /></span>
            <button type="button" aria-label={`拿掉照片 ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
              className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-200 bg-white p-0.5 text-slate-500 shadow-sm hover:text-red-600"><X size={13} /></button>
          </div>
        ) : null))}
        <div className={cn('flex items-center', (row?.photos.length || nImg) ? 'h-20' : '')}>
          {row ? (
            <div className="flex flex-wrap gap-1.5">
              <FileUploader refs={{ inquiry_id: row.id }} category="photo" label="上傳照片" accept="image/*" />
              <FileUploader refs={{ inquiry_id: row.id }} category="document" label="上傳明細表（PDF／Excel）" accept={DOC_ACCEPT} onPicked={readFirstDoc} />
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {touch && (
                <label className={pickBtn}>拍照<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>
              )}
              <label className={pickBtn} title="可一次選多張">＋ 選照片<input type="file" multiple accept="image/*" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>
              <label className={pickBtn} title="出貨電子檔、貨物明細表">＋ 選明細表（PDF／Excel）<input type="file" multiple accept={DOC_ACCEPT} className="sr-only" aria-label="選明細表檔案" onChange={(e) => { add(e.target.files, true); e.target.value = ''; }} /></label>
            </div>
          )}
        </div>
      </div>
      {!row && files.length > 0 && <p className="mt-1.5 text-xs text-slate-500">按「儲存」後會自動上傳這 {files.length === nImg ? `${nImg} 張照片` : `${files.length} 個檔案`}。</p>}
    </div>
  );
}

function DeletePhoto({ id, name, what = '照片' }: { id: string; name: string; what?: string }) {
  const { pending, error, run } = useAction();
  return (
    <>
      <button type="button" aria-label={`刪除${what} ${name}`} disabled={pending} title="刪除（可在資源回收筒復原）"
        onClick={() => { if (window.confirm(`刪除這個${what}？（可在系統設定的資源回收筒復原）`)) run(() => softDelete('attachment', id)); }}
        className="absolute -right-1.5 -top-1.5 rounded-full border border-slate-200 bg-white p-0.5 text-slate-500 shadow-sm hover:text-red-600 disabled:opacity-50"><X size={13} /></button>
      {error && <span className="absolute left-0 top-full w-40 text-[11px] text-red-600">{error}</span>}
    </>
  );
}
