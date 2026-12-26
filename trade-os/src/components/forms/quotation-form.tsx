'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Bookmark, Check, Eye, History, Plus, Trash2, X, Zap } from 'lucide-react';
import { deleteQuotePreset, saveQuotation, saveQuotePreset } from '@/actions/quotations';
import { saveKindTemplate } from '@/actions/settings';
import { convert, profit, quoteTotal, toTwd, D } from '@/lib/calc';
import { PRICING_METHODS, PRICING_UNITS } from '@/lib/constants';
import { addDays, daysBetween } from '@/lib/dates';
import { fmtMoney, fmtPct } from '@/lib/format';
import {
  PAYMENT_OPTIONS, TAX_OPTIONS, getTermLine, markupUnitPrice, percentDiscount, roundOffDiscount, setTermLine, type QuotePresetData,
} from '@/lib/quote-helpers';
import { Button, Card, CardHeader, Field, Input, Textarea, cn } from '@/components/ui';
import { ErrorText, Modal, useAction } from '@/components/client';
import { CURRENCY_OPTIONS, DateQuick, Segmented } from '@/components/quick';
import { QuotePreviewCard } from '@/components/quote-preview';
import { QUOTE_LAYOUTS, withLayout, type QuoteBrand, type QuoteStyle } from '@/lib/quote-style';
import {
  QUOTE_KINDS, cbmReminder, defaultContainers, fclFreight, isKind, normalizeFreightDetail, normalizeRateLines, sameLines,
  type FreightDetail, type KindTemplate, type QuoteKind, type RateLine,
} from '@/lib/quote-kind';
import { ContainerRates, RateCard, SeaDetailFields, TermChips, cleanLines, withKeys, type RateLineForm } from '@/components/forms/quote-kind-fields';

const EXTRA_NAMES = ['報關費', '提貨費', '派送費', '倉儲費', '包裝費', '保險費', '文件費'];
const MARKUPS = [10, 15, 20, 30];

export interface CostChoice {
  id: string; supplier_name: string; currency: string; exchange_rate: string; estimated_total: string; total_twd: string;
  pricing_method: string; unit_price: string; charge_qty: string;
}
export interface QuotationFormValue {
  quote_date: string; valid_until: string; customer_contact: string; pricing_method: string; charge_qty: string; unit_price: string;
  extra_charges: { name: string; amount: string }[]; discount: string; currency: string; exchange_rate: string; terms: string;
  customer_notes: string; internal_notes: string; selected_supplier_quote_id: string; change_note: string;
  style: QuoteStyle;
  origin: string; destination: string;
  /** 報價類型：小三通／散貨／整櫃 */
  quote_kind: QuoteKind;
  freight_detail: FreightDetail;
  rate_lines: RateLineForm[];
}
/** 頁面傳進來的初始值：費率表是純資料（畫面用的 key 在這裡加） */
export type QuotationFormInitial = Omit<QuotationFormValue, 'rate_lines'> & { rate_lines: RateLine[] };
export interface QuotePreset { id: string; name: string; data: QuotePresetData }
export interface LastQuote {
  id: string; quotation_no: string; version_no: number; quote_date: string; valid_until: string | null; product_name: string;
  pricing_method: string; unit_price: string; currency: string; exchange_rate: string; extra_charges: { name: string; amount: string }[];
  terms: string | null; customer_notes: string | null; total_amount: string;
  quote_kind?: string; freight_detail?: unknown; rate_lines?: unknown;
  origin?: string | null; destination?: string | null; customer_contact?: string | null;
}
/** 預覽用的詢價快照（客戶、品名、貨物、合計），跟存檔時寫進報價版本的一樣 */
export type PreviewBase = Record<string, any>;

const num = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? '' : D(v).toString());
const shortDate = (s: string) => (s ? s.slice(5).replace('-', '/') : '');

export function QuotationForm({
  quotationId, quotationNo, nextVersion, inquiryId, initial, suggest, costs, canCost, rates, isRevision,
  company, brand, canSaveDefaultStyle, previewBase, presets: initialPresets, lastQuotes, feeNames, feeLast, customerPayment, places = [],
  kindTemplates: initialTemplates, rateLast = {},
}: {
  quotationId?: string;
  quotationNo?: string;
  nextVersion?: number;
  inquiryId: string;
  initial: QuotationFormInitial;
  suggest: Record<string, string>;
  costs: CostChoice[];
  canCost: boolean;
  rates: Record<string, string | null>;
  isRevision?: boolean;
  company: string;
  brand: QuoteBrand;
  canSaveDefaultStyle?: boolean;
  previewBase: PreviewBase;
  presets: QuotePreset[];
  lastQuotes: LastQuote[];
  feeNames: string[];
  feeLast: Record<string, { amount: string; currency: string }>;
  customerPayment: string | null;
  /** 最近用過的起運地、目的地 */
  places?: string[];
  /** 散貨、整櫃的預設費率表 */
  kindTemplates: Record<'lcl' | 'fcl', KindTemplate>;
  /** 費率表每個名稱上次的價格 */
  rateLast?: Record<string, RateLine>;
}) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const presetAction = useAction();
  const [f, setF] = useState<QuotationFormValue>(() => ({ ...initial, rate_lines: withKeys(initial.rate_lines) }));
  const [presets, setPresets] = useState(initialPresets);
  const [applied, setApplied] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [kindTemplates, setKindTemplates] = useState(initialTemplates);
  const tplAction = useAction();
  const [tplSaved, setTplSaved] = useState<string | null>(null);
  // 小三通的 LOCAL CHARGE 費率表平常收起來（少一排按鈕）；有內容或按「列費率表」才展開
  const [rateOpen, setRateOpen] = useState(false);
  // 幣別提醒：換幣別時數字不會自動換算（台幣 500 不會變成美金 16）
  const [curNote, setCurNote] = useState<string | null>(null);
  const set = (k: keyof QuotationFormValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const kind = f.quote_kind;
  const fd = f.freight_detail;
  // 整櫃：運費＝各櫃型 單價 × 櫃數（沒填櫃數＝只報費率，運費 0）
  const eff = useMemo(() => (kind === 'fcl'
    ? { ...f, pricing_method: 'fixed', unit_price: fclFreight(normalizeFreightDetail(fd).containers), charge_qty: '1' }
    : f), [f, kind, fd]);
  const priced = useMemo(() => quoteTotal({ ...eff, pricing_method: eff.pricing_method as any }), [eff]);
  const selected = costs.find((c) => c.id === f.selected_supplier_quote_id);
  // 只標出哪家比較便宜，不幫使用者選（採用哪家由業務自己決定）
  const cheapestId = costs.length > 1 ? [...costs].sort((a, b) => Number(a.total_twd) - Number(b.total_twd))[0]?.id : undefined;
  const rateOk = D(f.exchange_rate).gt(0);
  const est = selected && rateOk ? profit(priced.total, f.exchange_rate, selected.estimated_total, selected.exchange_rate) : null;
  const costInSales = selected && rateOk ? convert(selected.estimated_total, selected.exchange_rate, f.exchange_rate) : null;
  const subtotal = D(priced.freight).add(D(priced.extra_total)).toFixed(2);
  const unitLabel = PRICING_UNITS[f.pricing_method];
  // 散貨／整櫃缺材積提醒（只提醒，不擋存檔）
  const cbmNote = cbmReminder(kind, f.pricing_method, f.charge_qty, previewBase.total_cbm);
  const suggestCbm = suggest.per_cbm && D(suggest.per_cbm).gt(0) ? D(suggest.per_cbm).toString() : null;

  /* ── 一鍵套用 ── */
  const rateFor = (cur: string, fallback?: string) => (cur === 'TWD' ? '1' : (rates[cur] ?? fallback ?? ''));
  const fill = (key: string, d: {
    pricing_method: string; unit_price: string; currency: string; exchange_rate?: string; extra_charges: { name: string; amount: string }[];
    terms?: string | null; customer_notes?: string | null; valid_days?: number | null;
    quote_kind?: string; freight_detail?: unknown; rate_lines?: unknown;
    origin?: string | null; destination?: string | null; customer_contact?: string | null;
  }) => {
    // 有存報價類型的（新的組合、上次的報價）：類型、船公司、櫃型價格、費率表一起帶入；櫃數用這次的
    const kindPart = isKind(d.quote_kind) ? (() => {
      const nfd = normalizeFreightDetail(d.freight_detail);
      return {
        quote_kind: d.quote_kind,
        freight_detail: { ...nfd, containers: nfd.containers.length ? nfd.containers.map((c) => ({ ...c, qty: '' })) : defaultContainers() },
        rate_lines: withKeys(normalizeRateLines(d.rate_lines)),
      };
    })() : {};
    setF((p) => ({
      ...p,
      ...kindPart,
      pricing_method: d.pricing_method,
      charge_qty: suggest[d.pricing_method] ?? p.charge_qty,
      unit_price: num(d.unit_price),
      currency: d.currency,
      exchange_rate: rateFor(d.currency, d.exchange_rate ? num(d.exchange_rate) : undefined),
      extra_charges: (d.extra_charges ?? []).map((x) => ({ name: x.name, amount: num(x.amount) })),
      terms: d.terms || p.terms,
      customer_notes: d.customer_notes || p.customer_notes,
      // 沿用上次報價：起運地、目的地、ATTN 這次還沒填才帶入（不蓋掉這次的資料）
      origin: p.origin || d.origin || '',
      destination: p.destination || d.destination || '',
      customer_contact: p.customer_contact || d.customer_contact || '',
      valid_until: d.valid_days !== null && d.valid_days !== undefined ? addDays(p.quote_date, d.valid_days) : p.valid_until,
    }));
    setApplied(key);
  };
  const validDays = f.valid_until && f.quote_date ? daysBetween(f.quote_date, f.valid_until) : null;
  const savePreset = (name: string) => {
    presetAction.run(() => saveQuotePreset({
      name, pricing_method: f.pricing_method, unit_price: f.unit_price, currency: f.currency,
      quote_kind: f.quote_kind, freight_detail: f.freight_detail, rate_lines: cleanLines(f.rate_lines),
      extra_charges: f.extra_charges.filter((x) => x.name.trim()), terms: f.terms, customer_notes: f.customer_notes,
      valid_days: validDays !== null && validDays >= 0 ? validDays : null,
    }), {
      refresh: false,
      onOk: (p: any) => {
        setPresets((list) => [...list.filter((x) => x.id !== p.id && x.name.toLowerCase() !== p.name.toLowerCase()), p].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')));
        setNaming(null);
        setApplied(`preset:${p.id}`);
      },
    });
  };
  const removePreset = (p: QuotePreset) => {
    if (!window.confirm(`刪除常用組合「${p.name}」？（已建立的報價單不受影響）`)) return;
    presetAction.run(() => deleteQuotePreset(p.id), { refresh: false, onOk: () => setPresets((list) => list.filter((x) => x.id !== p.id)) });
  };

  /* ── 報價類型：小三通／散貨／整櫃 ── */
  const hasFeeAmounts = (p: QuotationFormValue) => p.extra_charges.some((x) => Number(x.amount) > 0);
  const pickKind = (k: QuoteKind) => {
    if (k === 'mini') setRateOpen(false);
    setCurNote(k !== 'mini' && kind === 'mini' && f.currency === 'TWD' && hasFeeAmounts(f)
      ? '海運費通常報美金，但這張的加收費用是台幣，所以幣別先維持 TWD。要改報美金：按下面「幣別」的 USD，再把加收費用改成美金金額（系統不會自動換算）。'
      : null);
    switchKind(k);
  };
  const pickCurrency = (x: string) => {
    if (x === f.currency) return;
    const amounts = Number(f.unit_price) > 0 || hasFeeAmounts(f) || (kind === 'fcl' && f.freight_detail.containers.some((c) => Number(c.price) > 0));
    setCurNote(amounts ? `幣別從 ${f.currency} 換成 ${x}：單價、櫃價、加收費用的數字都沒有換算，請一個一個確認金額。` : null);
    setF({ ...f, currency: x, exchange_rate: rateFor(x) });
  };
  const switchKind = (k: QuoteKind) => setF((p) => {
    if (p.quote_kind === k) return p;
    const prev = p.quote_kind === 'mini' ? null : kindTemplates[p.quote_kind];
    // 費率表還沒改過（空的、或還是上一個類型的範本）才換成這個類型的範本；改過的保留
    const untouched = !cleanLines(p.rate_lines).length || (prev && sameLines(cleanLines(p.rate_lines), prev.lines));
    const tpl = k === 'mini' ? null : kindTemplates[k];
    const next: QuotationFormValue = { ...p, quote_kind: k, freight_detail: { ...p.freight_detail } };
    if (untouched) {
      next.rate_lines = tpl ? withKeys(tpl.lines) : [];
      next.freight_detail.charge_title = tpl?.title ?? '';
    }
    if (k === 'fcl' && !next.freight_detail.containers.length) next.freight_detail.containers = defaultContainers();
    // 計費基礎換了（小三通每公斤 ↔ 散貨每 CBM）單價就清掉，免得帶錯
    if (k === 'lcl' && (p.quote_kind === 'mini' || p.pricing_method !== 'per_cbm')) {
      next.pricing_method = 'per_cbm'; next.charge_qty = suggest.per_cbm ?? p.charge_qty; next.unit_price = '';
    }
    if (k === 'mini' && (p.quote_kind === 'lcl' || p.pricing_method === 'per_cbm')) {
      next.pricing_method = 'per_kg'; next.charge_qty = suggest.per_kg ?? p.charge_qty; next.unit_price = '';
    }
    // 海運費習慣報美金；回到小三通換回台幣（之後都可以再改）
    if (k !== 'mini' && p.quote_kind === 'mini' && p.currency === 'TWD' && !hasFeeAmounts(p)) { next.currency = 'USD'; next.exchange_rate = rateFor('USD'); }
    if (k === 'mini' && p.quote_kind !== 'mini' && p.currency === 'USD') { next.currency = 'TWD'; next.exchange_rate = '1'; }
    return next;
  });
  const setFd = (patch: Partial<FreightDetail>) => setF((p) => ({ ...p, freight_detail: { ...p.freight_detail, ...patch } }));
  const saveTemplate = (k: 'lcl' | 'fcl') => {
    tplAction.run(() => saveKindTemplate({ kind: k, title: f.freight_detail.charge_title, lines: cleanLines(f.rate_lines) }), {
      refresh: false, onOk: (tpl?: KindTemplate) => { if (tpl) { setKindTemplates((t) => ({ ...t, [k]: tpl })); setTplSaved(k); } },
    });
  };
  const sea = kind !== 'mini';

  /* ── 額外收費 ── */
  const feeChips = [...new Set([...feeNames, ...EXTRA_NAMES])];
  const hasFee = (name: string) => f.extra_charges.some((x) => x.name.trim() === name);
  const toggleFee = (name: string) => setF((p) => {
    if (p.extra_charges.some((x) => x.name.trim() === name)) return { ...p, extra_charges: p.extra_charges.filter((x) => x.name.trim() !== name) };
    const last = feeLast[name];
    return { ...p, extra_charges: [...p.extra_charges, { name, amount: last && last.currency === p.currency ? num(last.amount) : '' }] };
  });

  /* ── 付款方式、稅別（寫在條款裡的一行） ── */
  const payment = getTermLine(f.terms, '付款方式') ?? '';
  const tax = getTermLine(f.terms, '稅別') ?? '';
  const paymentOptions: [string, string][] = [
    ...(customerPayment ? [[customerPayment, `${customerPayment}（客戶設定）`] as [string, string]] : []),
    ...PAYMENT_OPTIONS.filter((x) => x !== customerPayment).map((x) => [x, x] as [string, string]),
  ];
  const discountChips: [string, string][] = [['5', '打 95 折'], ['10', '打 9 折']];
  const roundOff = f.currency === 'TWD' ? roundOffDiscount(D(subtotal).toFixed(2)) : null;

  /* ── 預覽 ── */
  const q = { quotation_no: quotationNo ?? '（存檔後自動編號）' };
  const v = {
    ...previewBase,
    origin: f.origin.trim() || null,
    destination: f.destination.trim() || null,
    version_no: nextVersion ?? 1,
    quote_date: f.quote_date,
    valid_until: f.valid_until || null,
    customer_contact: f.customer_contact.trim() || null,
    pricing_method: eff.pricing_method,
    charge_qty: eff.pricing_method === 'fixed' ? '1' : (eff.charge_qty || '0'),
    unit_price: eff.unit_price || '0',
    quote_kind: kind,
    freight_detail: normalizeFreightDetail(kind === 'fcl' ? fd : { ...fd, containers: [] }),
    rate_lines: normalizeRateLines(cleanLines(f.rate_lines)),
    extra_charges: f.extra_charges.filter((x) => x.name.trim() || D(x.amount).gt(0)).map((x) => ({ name: x.name.trim() || '（未命名費用）', amount: D(x.amount).toFixed(2) })),
    discount: priced.discount,
    currency: f.currency,
    total_amount: priced.total,
    terms: f.terms.trim(),
    customer_notes: f.customer_notes.trim(),
    cost_snapshot: costs,
    selected_supplier_quote_id: f.selected_supplier_quote_id || null,
    est_cost: est?.cost_in_sales ?? null,
    est_profit: est?.profit ?? null,
    est_margin: est?.margin ?? null,
    internal_notes: f.internal_notes,
  };
  const preview = (
    <QuotePreviewCard q={q} v={v} company={company} brand={brand} canCost={canCost} style={f.style} onStyleChange={(st) => setF((p) => ({ ...p, style: st }))}
      canSaveDefault={canSaveDefaultStyle} hints note="按「樣式」可以換標題、顏色、要不要顯示簽章欄或匯款資訊。存檔後可以列印、存成 PDF、下載 Excel 或複製文字傳給客戶；系統不會自動寄出。" />
  );

  const rateCard = (no: string, optional = false) => optional && !rateOpen && !f.rate_lines.length ? (
    <Card>
      <CardHeader className="border-b-0" title={`${no} LOCAL CHARGE 費率表（選填）`} sub="小三通通常不用；要列併櫃費、換單費、報關費這類費率再打開"
        actions={<Button size="sm" variant="secondary" onClick={() => setRateOpen(true)}><Plus size={14} />列費率表</Button>} />
    </Card>
  ) : (
    <Card>
      <CardHeader title={`${no} ${fd.charge_title || 'LOCAL CHARGE'} 費率${optional ? '（選填）' : ''}`}
        sub={optional ? '小三通通常不用；要列 LOCAL CHARGE 就點下面的名稱或範本' : '依實際數量收，列在報價單「備註說明」，不算進總金額'} />
      <div className="p-4">
        <RateCard kind={kind} title={fd.charge_title} lines={f.rate_lines} templates={kindTemplates} rateLast={rateLast}
          onTitle={(t) => setFd({ charge_title: t })} onLines={(l) => setF((p) => ({ ...p, rate_lines: l }))}
          canSaveTemplate={canSaveDefaultStyle} onSaveTemplate={saveTemplate} saving={tplAction.pending} saved={tplSaved === kind} />
        <ErrorText error={tplAction.error} />
      </div>
    </Card>
  );

  const chip = (active: boolean) => cn('inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors',
    active ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50');

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); run(() => saveQuotation(quotationId ?? null, inquiryId, { ...f, rate_lines: cleanLines(f.rate_lines) }), { refresh: false, onOk: (d: any) => { router.push(`/quotations/${d.id}`); router.refresh(); } }); }}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="min-w-0 space-y-4">
          {/* 報價類型（小三通／散貨／整櫃）與版型（運費報價單／一般） */}
          <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-16 shrink-0 text-sm font-medium text-slate-700">報價類型</span>
              <Segmented name="報價類型" options={QUOTE_KINDS} value={kind} onChange={(x) => pickKind(x as QuoteKind)} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-16 shrink-0 text-sm font-medium text-slate-700">版型</span>
              <Segmented name="報價單版型" size="sm" options={QUOTE_LAYOUTS} value={f.style.layout}
                onChange={(x) => setF((p) => ({ ...p, style: withLayout(p.style, x as QuoteStyle['layout']) }))} />
            </div>
            <p className="text-[11px] text-slate-400">
              {kind === 'fcl' ? '整櫃：海運費依櫃型（20\'、40\'、40\'HQ）報價，LOCAL CHARGE 帶入整櫃範本，數字都可以改。'
                : kind === 'lcl' ? '散貨：海運費每 CBM 報價，LOCAL CHARGE 帶入散貨範本（併櫃費、換單費、LSS…），數字都可以改。'
                  : '小三通：依公斤／材積／件數報價。'}右邊即時預覽；顏色、標題按預覽上方的「樣式」。
            </p>
            {cbmNote && (
              <div role="note" aria-label="材積提醒"
                className={cn('flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md px-2.5 py-2 text-xs', cbmNote.level === 'warn' ? 'border border-amber-300 bg-amber-50 text-amber-900' : 'bg-slate-50 text-slate-600')}>
                <span className="min-w-0">{cbmNote.level === 'warn' ? '⚠ ' : ''}{cbmNote.text}</span>
                {cbmNote.level === 'warn' && kind === 'lcl' && (suggestCbm
                  ? <button type="button" className={chip(false)} onClick={() => setF((p) => ({ ...p, charge_qty: suggestCbm }))}>計費數量填 {suggestCbm} CBM</button>
                  : <button type="button" className={chip(false)} onClick={() => { const el = document.getElementById('quote-charge-qty'); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); }}>去填計費數量</button>)}
              </div>
            )}
          </div>
          {/* ⚡ 一鍵套用 */}
          <Card>
            <CardHeader title={<span className="inline-flex items-center gap-1"><Zap size={15} className="text-amber-500" />一鍵套用</span>} sub="點一下就把計費方式、單價、費用、條款填好，套用後還可以再改" />
            <div className="space-y-3 p-4">
              <div>
                <div className="mb-1.5 text-xs font-medium text-slate-600">常用組合</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {presets.map((p) => (
                    <span key={p.id} className="inline-flex items-center">
                      <button type="button" onClick={() => fill(`preset:${p.id}`, p.data)} aria-pressed={applied === `preset:${p.id}`}
                        title={`${PRICING_METHODS[p.data.pricing_method] ?? ''} ${p.data.unit_price ? fmtMoney(p.data.unit_price, p.data.currency, 2) : ''}${p.data.extra_charges?.length ? `＋${p.data.extra_charges.map((x) => x.name).join('、')}` : ''}`}
                        className={cn(chip(applied === `preset:${p.id}`), 'rounded-r-none pr-2')}>
                        {applied === `preset:${p.id}` ? <Check size={13} aria-hidden /> : <Bookmark size={13} aria-hidden />}{p.name}
                      </button>
                      <button type="button" aria-label={`刪除常用組合 ${p.name}`} title="刪除" onClick={() => removePreset(p)}
                        className="inline-flex h-7 items-center rounded-r-full border border-l-0 border-slate-200 bg-slate-50 px-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"><X size={12} /></button>
                    </span>
                  ))}
                  {naming === null
                    ? <button type="button" onClick={() => setNaming('')} className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-slate-300 px-2.5 text-xs text-slate-600 hover:border-blue-400 hover:text-blue-700"><Plus size={13} />把目前內容存成常用組合</button>
                    : (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <Input aria-label="組合名稱" autoFocus value={naming} maxLength={40} placeholder="取個名字，例如：范范空運一般件" className="h-8 w-60"
                          onChange={(e) => setNaming(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (naming.trim()) savePreset(naming.trim()); } if (e.key === 'Escape') setNaming(null); }} />
                        <Button size="sm" disabled={!naming.trim() || presetAction.pending} onClick={() => savePreset(naming.trim())}>{presetAction.pending ? '儲存中…' : '存成組合'}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setNaming(null)}>取消</Button>
                      </span>
                    )}
                </div>
                {!presets.length && naming === null && <p className="mt-1.5 text-[11px] text-slate-400">還沒有常用組合。這次填好後按上面的按鈕存起來，下次點一下就能套用（只存給客戶看的內容，不存廠商與成本）。</p>}
                <ErrorText error={presetAction.error} />
              </div>
              {lastQuotes.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-medium text-slate-600">沿用這位客戶上次的報價</div>
                  <div className="flex flex-wrap gap-1.5">
                    {lastQuotes.map((lq) => (
                      <button key={lq.id} type="button" aria-pressed={applied === `last:${lq.id}`} onClick={() => fill(`last:${lq.id}`, {
                        ...lq, valid_days: lq.valid_until ? daysBetween(lq.quote_date, lq.valid_until) : null,
                      })} className={chip(applied === `last:${lq.id}`)}>
                        {applied === `last:${lq.id}` ? <Check size={13} aria-hidden /> : <History size={13} aria-hidden />}
                        {shortDate(lq.quote_date)}・{lq.product_name}・{fmtMoney(lq.total_amount, lq.currency)}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">帶入單價、費用、條款（起運地、目的地、ATTN 沒填的話也帶入）；件數、重量、材積用這次的資料。</p>
                </div>
              )}
              {applied && <p role="status" className="text-xs text-teal-700">已套用，右邊預覽已更新；有需要再改下面的數字。</p>}
            </div>
          </Card>

          {/* ① 報價對象與日期 */}
          <Card>
            <CardHeader title="① 客戶、路線與日期" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="客戶"><div className="flex h-9 items-center rounded-md bg-slate-50 px-3 text-sm font-medium text-slate-700">{previewBase.customer_name}</div></Field>
              <Field label="客戶聯絡人（ATTN）"><Input value={f.customer_contact} onChange={set('customer_contact')} /></Field>
              <Field label="起運地">
                <Input aria-label="起運地" value={f.origin} maxLength={100} onChange={set('origin')} placeholder="例如：台中港" />
                <PlaceChips places={places} value={f.origin} onPick={(x) => setF((p) => ({ ...p, origin: x }))} />
              </Field>
              <Field label="目的地">
                <Input aria-label="目的地" value={f.destination} maxLength={100} onChange={set('destination')} placeholder="例如：廈門" />
                <PlaceChips places={places} value={f.destination} onPick={(x) => setF((p) => ({ ...p, destination: x }))} />
              </Field>
              <Field label="報價日期" required><DateQuick ariaLabel="報價日期" value={f.quote_date} onChange={(x) => setF({ ...f, quote_date: x })} /></Field>
              <Field label="報價有效期限"><DateQuick ariaLabel="報價有效期限" value={f.valid_until} base={f.quote_date} onChange={(x) => setF({ ...f, valid_until: x })} quick={[['3 天', 3], ['7 天', 7], ['14 天', 14], ['30 天', 30]]} clear /></Field>
            </div>
          </Card>

          {/* ② 運費（整櫃：各櫃型的價格；散貨：每 CBM；小三通：公斤／材積／件數） */}
          <Card>
            <CardHeader title={sea ? '② 海運費' : '② 運費'} sub={kind === 'fcl' ? '每種櫃型填一個價格，不報的空白' : undefined} />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              {kind === 'fcl' ? (
                <ContainerRates containers={fd.containers} currency={f.currency} onChange={(c) => setFd({ containers: c })} />
              ) : (<>
              <Field label="計費方式" required className="sm:col-span-2">
                <Segmented name="計費方式" options={Object.entries(PRICING_METHODS)} value={f.pricing_method} onChange={(x) => setF({ ...f, pricing_method: x, charge_qty: suggest[x] ?? f.charge_qty })} />
              </Field>
              <Field label={`計費數量（${unitLabel}）`} required hint={`系統建議：${suggest[f.pricing_method] ?? '—'}`}>
                <Input id="quote-charge-qty" inputMode="decimal" value={f.charge_qty} disabled={f.pricing_method === 'fixed'} onChange={set('charge_qty')} />
              </Field>
              <Field label={f.pricing_method === 'fixed' ? '固定價格' : `銷售單價（每 ${unitLabel}）`} required>
                <Input inputMode="decimal" value={f.unit_price} onChange={set('unit_price')} />
                {canCost && costInSales && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <span className="text-[11px] text-slate-400">成本加成：</span>
                    {MARKUPS.map((m) => {
                      const price = markupUnitPrice(costInSales, m, f.charge_qty, f.pricing_method, f.currency);
                      if (!price) return null;
                      return <button key={m} type="button" onClick={() => setF({ ...f, unit_price: price })} title={`單價 ${price}`} className={chip(num(f.unit_price) === price)}>+{m}%</button>;
                    })}
                  </div>
                )}
              </Field>
              </>)}
              <Field label="幣別" required>
                <Segmented name="幣別" size="sm" options={CURRENCY_OPTIONS} value={f.currency} onChange={pickCurrency} />
                {curNote && (
                  <p role="status" className="mt-1.5 flex items-start justify-between gap-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                    <span>{curNote}</span>
                    <button type="button" className="shrink-0 underline" onClick={() => setCurNote(null)}>知道了</button>
                  </p>
                )}
              </Field>
              <Field label="匯率（1 = ? TWD）" required><Input inputMode="decimal" value={f.exchange_rate} disabled={f.currency === 'TWD'} onChange={set('exchange_rate')} /></Field>
              {sea && <SeaDetailFields value={fd} onChange={(v) => setFd(v)} />}
            </div>
          </Card>

          {/* 費率表（LOCAL CHARGE）：散貨、整櫃放前面；小三通放在加收費用後面 */}
          {sea && rateCard('③')}

          {/* 加收費用（算進總金額） */}
          <Card>
            <CardHeader title={sea ? '④ 加收費用（算進總金額，選填）' : '③ 額外收費'} sub="點一下加入、再點一次取消；會自動帶入上次的金額" />
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap gap-1.5">
                {feeChips.map((name) => (
                  <button key={name} type="button" aria-pressed={hasFee(name)} onClick={() => toggleFee(name)}
                    title={feeLast[name] ? `上次 ${fmtMoney(feeLast[name].amount, feeLast[name].currency)}` : undefined} className={chip(hasFee(name))}>
                    {hasFee(name) ? <Check size={13} aria-hidden /> : <Plus size={13} aria-hidden />}{name}
                  </button>
                ))}
              </div>
              {f.extra_charges.length > 0 && (
                <div className="space-y-2">
                  {f.extra_charges.map((x, i) => (
                    <div key={i} className="flex gap-2">
                      <Input aria-label="收費名稱" placeholder="名稱（例如：報關費）" value={x.name} onChange={(e) => setF({ ...f, extra_charges: f.extra_charges.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
                      <Input aria-label="金額" inputMode="decimal" placeholder="金額" className="w-36 text-right" value={x.amount} onChange={(e) => setF({ ...f, extra_charges: f.extra_charges.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)) })} />
                      <button type="button" aria-label="刪除" className="rounded px-2 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => setF({ ...f, extra_charges: f.extra_charges.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
                    </div>
                  ))}
                </div>
              )}
              {(() => {
                const dup = [...new Set(f.extra_charges.map((x) => x.name.trim()).filter((n) => n && f.rate_lines.some((l) => l.name.trim() === n)))];
                return dup.length > 0 && (
                  <p role="status" className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                    {dup.join('、')} 同時列在 LOCAL CHARGE 費率表和這裡，客戶會看到兩次；只要留一個就好。
                  </p>
                );
              })()}
              <Button size="sm" variant="secondary" onClick={() => setF({ ...f, extra_charges: [...f.extra_charges, { name: '', amount: '' }] })}><Plus size={14} />其他費用</Button>
            </div>
          </Card>

          {!sea && rateCard('④', true)}

          {/* 付款與條件 */}
          <Card>
            <CardHeader title="⑤ 付款與條件" sub="付款方式、稅別會寫進報價條款的第一行；下面的常用條款點一下加入" />
            <div className="grid gap-4 p-4">
              <Field label="付款方式">
                <Segmented name="付款方式" size="sm" allowEmpty options={paymentOptions} value={payment} onChange={(x) => setF({ ...f, terms: setTermLine(f.terms, '付款方式', x || null) })} />
              </Field>
              <Field label="稅別">
                <Segmented name="稅別" size="sm" allowEmpty options={TAX_OPTIONS.map((x) => [x, x] as [string, string])} value={tax} onChange={(x) => setF({ ...f, terms: setTermLine(f.terms, '稅別', x || null) })} />
              </Field>
              <Field label="優惠折扣（金額）" hint="折扣是固定金額，之後改單價不會自動重算">
                <div className="flex flex-wrap items-center gap-2">
                  <Input inputMode="decimal" className="w-36" value={f.discount} onChange={set('discount')} />
                  <button type="button" onClick={() => setF({ ...f, discount: '' })} className={chip(!D(f.discount).gt(0))}>不打折</button>
                  {discountChips.map(([pct, label]) => {
                    const amt = percentDiscount(subtotal, Number(pct), f.currency);
                    return amt ? <button key={pct} type="button" onClick={() => setF({ ...f, discount: amt })} className={chip(D(f.discount).gt(0) && D(f.discount).eq(D(amt)))}>{label}</button> : null;
                  })}
                  {roundOff && <button type="button" onClick={() => setF({ ...f, discount: roundOff })} className={chip(D(f.discount).gt(0) && D(f.discount).eq(D(roundOff)))}>抹零（整百）</button>}
                </div>
              </Field>
              <Field label="報價條款" hint="每行一項，報價單上每行前面加 ★">
                <Textarea rows={5} value={f.terms} onChange={set('terms')} />
                <TermChips terms={f.terms} onChange={(t) => setF((p) => ({ ...p, terms: t }))} />
              </Field>
              <Field label="給客戶的備註"><Textarea rows={2} value={f.customer_notes} onChange={set('customer_notes')} /></Field>
            </div>
          </Card>

          {/* ⑤ 內部 */}
          {canCost && (
            <Card>
              <CardHeader title="⑥ 內部：採用廠商、成本與毛利" sub="客戶版本不會顯示" />
              <div className="space-y-2 p-4 text-sm">
                {costs.length ? costs.map((c) => (
                  <label key={c.id} className={cn('flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2', f.selected_supplier_quote_id === c.id ? 'border-teal-500 bg-teal-50' : 'border-slate-200')}>
                    <span className="flex items-center gap-2">
                      <input type="radio" name="sel" checked={f.selected_supplier_quote_id === c.id} onChange={() => setF({ ...f, selected_supplier_quote_id: c.id })} />
                      {c.supplier_name}
                      {c.id === cheapestId && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">比較便宜</span>}
                    </span>
                    <span className="text-right tabular-nums">{fmtMoney(c.estimated_total, c.currency)}{c.currency !== 'TWD' && <div className="text-xs text-slate-500">TWD {fmtMoney(c.total_twd)}</div>}</span>
                  </label>
                )) : <p className="text-slate-500">尚未記錄廠商成本，仍可先報價。</p>}
                {f.selected_supplier_quote_id
                  ? <button type="button" className="text-xs text-slate-500 underline" onClick={() => setF({ ...f, selected_supplier_quote_id: '' })}>不指定採用廠商</button>
                  : costs.length > 0 && <p className="text-xs text-slate-500">點一家就會算預估成本與毛利；系統不會幫你選，轉成交時再決定也可以。</p>}
                {est && (
                  <div className="mt-2 space-y-1 rounded-md bg-slate-50 p-3">
                    <div className="flex justify-between"><span>預估總成本（{f.currency}）</span><span className="tabular-nums">{fmtMoney(est.cost_in_sales, f.currency)}</span></div>
                    <div className="flex justify-between"><span>客戶銷售金額</span><span className="tabular-nums">{fmtMoney(priced.total, f.currency)}</span></div>
                    <div className="flex justify-between font-semibold"><span>預估毛利</span><span className={cn('tabular-nums', D(est.profit).lt(0) ? 'text-red-600' : 'text-teal-700')}>{fmtMoney(est.profit, f.currency)}</span></div>
                    <div className="flex justify-between font-semibold"><span>預估毛利率</span><span className="tabular-nums">{fmtPct(est.margin)}</span></div>
                  </div>
                )}
                <Field label="內部備註"><Textarea rows={2} value={f.internal_notes} onChange={set('internal_notes')} /></Field>
              </div>
            </Card>
          )}
          {isRevision && (
            <Card>
              <div className="p-4"><Field label="這次修改的原因" hint="會記在版本紀錄中"><Input value={f.change_note} onChange={set('change_note')} placeholder="例如：客戶議價、廠商漲價" /></Field></div>
            </Card>
          )}
        </div>

        {/* 右邊：即時預覽 */}
        <aside className="hidden min-w-0 lg:block">
          <div className="sticky top-16 max-h-[calc(100vh-10rem)] overflow-y-auto pb-2">{preview}</div>
        </aside>
      </div>

      {/* 底部固定列：總金額＋存檔 */}
      <div className="sticky bottom-0 z-10 mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white/95 px-1 py-3 backdrop-blur">
        <div className="mr-auto">
          <div className="text-[11px] text-slate-500">報價總金額{kind === 'fcl' && !D(priced.total).gt(0) ? '（只報每櫃價格；填櫃數才會算總金額）' : ''}</div>
          {cbmNote?.level === 'warn' && <div className="text-[11px] font-medium text-amber-700">{kind === 'lcl' ? '⚠ 還沒有材積，海運費算成 0' : '⚠ 還沒有材積，請確認要幾個櫃'}</div>}
          <div className="text-lg font-bold tabular-nums text-blue-700">{fmtMoney(priced.total, f.currency)}
            {f.currency !== 'TWD' && rateOk && <span className="ml-2 text-xs font-normal text-slate-500">約 TWD {fmtMoney(toTwd(priced.total, f.exchange_rate))}</span>}
          </div>
        </div>
        {error && <div className="order-first w-full"><ErrorText error={error} /></div>}
        <Button variant="secondary" aria-label="預覽報價單" className="lg:hidden" onClick={() => setShowPreview(true)}><Eye size={15} />預覽</Button>
        <span className="hidden sm:inline"><Button variant="secondary" onClick={() => router.back()}>取消</Button></span>
        <Button type="submit" disabled={pending}>{pending ? '儲存中…' : isRevision ? '另存新版本' : '建立報價單'}</Button>
      </div>
      <Modal open={showPreview} onClose={() => setShowPreview(false)} title="報價單預覽" wide>{preview}</Modal>
    </form>
  );
}

/** 最近用過的地點，點一下就填 */
function PlaceChips({ places, value, onPick }: { places: string[]; value: string; onPick: (v: string) => void }) {
  if (!places.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {places.map((p) => (
        <button key={p} type="button" aria-pressed={value === p} onClick={() => onPick(value === p ? '' : p)}
          className={cn('h-6 rounded-full border px-2 text-xs', value === p ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-blue-50')}>{p}</button>
      ))}
    </div>
  );
}
