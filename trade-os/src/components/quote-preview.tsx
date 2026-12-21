'use client';

/**
 * 報價單預覽（填寫畫面、報價清單、快速報價表共用）：
 * 客戶版／內部版切換、樣式（標題、主色、顯示區塊）、整張縮放到畫面寬度、常用操作按鈕。
 */
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Download, ExternalLink, FileText, Palette, Pencil, Printer } from 'lucide-react';
import { saveDefaultQuoteStyle } from '@/actions/settings';
import { getQuotePreview, setQuotationStyle } from '@/actions/quotations';
import { quoteText } from '@/lib/quote-text';
import { QUOTE_COLORS, QUOTE_LAYOUTS, withLayout, QUOTE_SECTIONS, QUOTE_TITLES, type QuoteBrand, type QuoteStyle } from '@/lib/quote-style';
import { Button, btnClass, cn } from './ui';
import { CopyButton, ErrorText, Modal, useAction } from './client';
import { Segmented } from './quick';
import { QuoteDocument } from './quote-document';
import { ConvertButton, QuotationStatusControl } from './quotation-client';

/** 版面比 base 窄時（手機）把整張報價單等比例縮小，不用左右捲動 */
export function FitWidth({ base, children }: { base: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / base)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [base]);
  return <div ref={ref}><div style={scale < 1 ? { width: base, zoom: scale } : undefined}>{children}</div></div>;
}

export function QuoteStylePicker({ value, onChange, canSaveDefault }: { value: QuoteStyle; onChange: (s: QuoteStyle) => void; canSaveDefault?: boolean }) {
  const { pending, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <div className="space-y-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-10 shrink-0 text-slate-500">版型</span>
        <Segmented name="版型" size="sm" options={QUOTE_LAYOUTS} value={value.layout}
          onChange={(x) => onChange(withLayout(value, x as QuoteStyle['layout']))} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-10 shrink-0 text-slate-500">標題</span>
        <Segmented name="報價單標題" size="sm" options={Object.keys(QUOTE_TITLES).map((t) => [t, t] as [string, string])} value={value.title} onChange={(t) => onChange({ ...value, title: t })} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-10 shrink-0 text-slate-500">主色</span>
        <div role="radiogroup" aria-label="報價單主色" className="flex flex-wrap gap-1.5">
          {Object.entries(QUOTE_COLORS).map(([k, c]) => (
            <button key={k} type="button" role="radio" aria-checked={value.color === k} aria-label={c.label} title={c.label} onClick={() => onChange({ ...value, color: k })}
              className={cn('grid size-6 place-items-center rounded-full ring-offset-2 transition', value.color === k ? 'ring-2 ring-slate-500' : 'hover:ring-2 hover:ring-slate-300')}
              style={{ backgroundColor: c.hex }}>{value.color === k && <Check size={13} className="text-white" aria-hidden />}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-10 shrink-0 text-slate-500">顯示</span>
        <div className="flex flex-wrap gap-1">
          {QUOTE_SECTIONS.map(([k, label]) => {
            const on = !!value[k];
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => onChange({ ...value, [k]: !on })}
                className={cn('inline-flex h-7 items-center gap-1 rounded-full border px-2.5 transition-colors', on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-500 hover:border-blue-300')}>
                {on && <Check size={12} aria-hidden />}{label}
              </button>
            );
          })}
        </div>
      </div>
      {canSaveDefault && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2">
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => saveDefaultQuoteStyle(value), { refresh: false, onOk: () => setSaved(true) })}>
            {pending ? '儲存中…' : '設為預設樣式'}
          </Button>
          <span className="text-slate-400">{saved ? '✓ 之後新的報價單都用這個樣式' : '之後新的報價單都用這個樣式'}</span>
          <ErrorText error={error} />
        </div>
      )}
    </div>
  );
}

/** 預覽本體（樣式由外面控制） */
export function QuotePreviewCard({ q, v, company, brand, canCost, style, onStyleChange, canSaveDefault, hints, note, actions }: {
  q: any; v: any; company: string; brand: QuoteBrand; canCost: boolean;
  style: QuoteStyle; onStyleChange: (s: QuoteStyle) => void; canSaveDefault?: boolean; hints?: boolean; note?: ReactNode; actions?: ReactNode;
}) {
  const [mode, setMode] = useState<'customer' | 'internal'>('customer');
  const [showStyle, setShowStyle] = useState(false);
  const docMode = canCost ? mode : 'customer';
  return (
    <div>
      {actions && <div className="mb-2 flex flex-wrap items-center gap-1.5">{actions}</div>}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {canCost
          ? <Segmented name="預覽版本" size="sm" options={[['customer', '客戶版'], ['internal', '內部版（含成本）']]} value={mode} onChange={(x) => setMode(x as 'customer' | 'internal')} />
          : <span className="text-xs font-medium text-slate-600">客戶版</span>}
        <button type="button" aria-expanded={showStyle} onClick={() => setShowStyle((x) => !x)}
          className={cn('inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs', showStyle ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}>
          <Palette size={13} aria-hidden />樣式
        </button>
        <span className="ml-auto text-[11px] text-slate-400">{docMode === 'customer' ? '客戶收到的樣子（不含廠商、成本、毛利）' : '只有可看成本的人看得到'}</span>
      </div>
      {showStyle && <div className="mb-2"><QuoteStylePicker value={style} onChange={onStyleChange} canSaveDefault={canSaveDefault} /></div>}
      <div data-testid="quote-preview" className="rounded-md border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
        <FitWidth base={540}><QuoteDocument q={q} v={v} company={company} mode={docMode} style={style} brand={brand} hints={hints} /></FitWidth>
      </div>
      {note && <p className="mt-2 text-[11px] text-slate-400">{note}</p>}
    </div>
  );
}

/** 已建立的報價單：改樣式會直接存到這個版本；上方有列印、Excel、複製文字等操作 */
export function SavedQuotePreview({ quotationId, versionNo, q, v, company, brand, canCost, initialStyle, canSaveDefault, extraActions }: {
  quotationId: string; versionNo: number; q: any; v: any; company: string; brand: QuoteBrand; canCost: boolean;
  initialStyle: QuoteStyle; canSaveDefault?: boolean; extraActions?: ReactNode;
}) {
  const [style, setStyle] = useState(initialStyle);
  const { error, run } = useAction();
  const styleKey = JSON.stringify(initialStyle);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setStyle(initialStyle), [quotationId, versionNo, styleKey]);
  const change = (s: QuoteStyle) => { setStyle(s); run(() => setQuotationStyle(quotationId, versionNo, s), { refresh: false }); };
  const actions = (
    <>
      <a className={btnClass('primary', 'sm')} href={`/print/quotation/${quotationId}?v=${versionNo}&mode=customer`} target="_blank" rel="noreferrer"><Printer size={14} />列印 / PDF</a>
      <a className={btnClass('secondary', 'sm')} href={`/api/export/quotation/${quotationId}?v=${versionNo}`}><Download size={14} />Excel</a>
      <CopyButton text={quoteText(q, v, company, { style, brand })} />
      {canCost && <a className={btnClass('ghost', 'sm')} href={`/print/quotation/${quotationId}?v=${versionNo}&mode=internal`} target="_blank" rel="noreferrer"><Printer size={14} />列印內部版</a>}
      {extraActions}
    </>
  );
  return (
    <div>
      <QuotePreviewCard q={q} v={v} company={company} brand={brand} canCost={canCost} style={style} onStyleChange={change} canSaveDefault={canSaveDefault} actions={actions}
        note="改樣式只影響外觀，金額與內容不變；系統不會自動寄給客戶。" />
      <ErrorText error={error} />
    </div>
  );
}

/** 快速報價表：點「預覽」→ 讀這列的報價單（或用賣價排草稿）→ 彈出視窗，可以直接操作 */
export function QuickRowPreview({ inquiryId, open, onClose, title }: { inquiryId: string; open: boolean; onClose: () => void; title: string }) {
  const [data, setData] = useState<any>(null);
  const [draftStyle, setDraftStyle] = useState<QuoteStyle | null>(null);
  const { pending, error, run } = useAction();
  useEffect(() => {
    if (!open) return;
    setData(null);
    run(() => getQuotePreview(inquiryId), { refresh: false, onOk: (d: any) => { setData(d); setDraftStyle(d?.style ?? null); } });
  }, [open, inquiryId, run]);
  return (
    <Modal open={open} onClose={onClose} title={title} wide>
      {pending && !data && <p className="py-10 text-center text-sm text-slate-400">讀取中…</p>}
      <ErrorText error={error} />
      {data?.kind === 'saved' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-sm">
            <span className="font-semibold">{data.q.quotation_no}</span><span className="text-xs text-slate-500">v{data.versionNo}（最新）</span>
            {data.order
              ? <span className="text-xs text-green-700">已成交：<Link className="link" href={`/orders/${data.order.id}`}>{data.order.order_no}</Link></span>
              : data.editable && <QuotationStatusControl id={data.quotationId} status={data.status} onChanged={(st) => setData((d: any) => ({ ...d, status: st }))} />}
            {data.editable && (
              <span className="flex w-full flex-wrap gap-1.5">
                <ConvertButton size="sm" label="轉成交" quotationId={data.quotationId} versions={data.versions} current={data.current}
                  suppliers={data.suppliers} defaultSupplierId={data.defSupplier} defaultQuoteId={data.defQuote} today={data.today} showCost={data.cost !== false} />
                <Link className={btnClass('secondary', 'sm')} href={`/quotations/${data.quotationId}/revise`}><Pencil size={14} />修改（另存新版）</Link>
                <Link className={btnClass('ghost', 'sm')} href={`/quotations/${data.quotationId}`}><ExternalLink size={14} />開啟完整頁面</Link>
              </span>
            )}
          </div>
          <SavedQuotePreview quotationId={data.quotationId} versionNo={data.versionNo} q={data.q} v={data.v} company={data.company} brand={data.brand}
            canCost={data.canCost} initialStyle={data.style} canSaveDefault={data.canSaveDefault} />
        </div>
      )}
      {data?.kind === 'draft' && draftStyle && (
        <div className="space-y-3">
          <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-900">
            這列還沒有正式報價單，下面是用表上的賣價排出來的<b>草稿</b>（照表上的計價方式、預設條款）。{data.hasPrice ? '' : '還沒填賣價，所以金額是 0。'}
            {data.canQuote && (
              <div className="mt-2"><Link className={btnClass('primary', 'sm')} href={`/quotations/new?inquiry=${data.inquiryId}`}><FileText size={14} />做正式報價單 →</Link>
                <span className="ml-2 text-xs text-amber-800">做成正式報價單後才能列印、複製文字、標記已發送、轉成交</span></div>
            )}
          </div>
          <QuotePreviewCard q={data.q} v={data.v} company={data.company} brand={data.brand} canCost={false} style={draftStyle} onStyleChange={setDraftStyle}
            canSaveDefault={data.canSaveDefault} hints note="草稿不會存檔；換的樣式會在「做正式報價單」時用預設樣式重新開始。" />
        </div>
      )}
    </Modal>
  );
}
