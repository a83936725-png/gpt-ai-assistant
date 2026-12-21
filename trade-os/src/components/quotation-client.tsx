'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { convertToOrder, setQuotationStatus } from '@/actions/quotations';
import { QUOTATION_STATUS } from '@/lib/constants';
import { Button, Field, Textarea, cn } from './ui';
import { DateQuick, Segmented } from './quick';
import { ErrorText, Modal, useAction } from './client';

export interface ConvertSupplier { id: string; name: string; quotes: { id: string; label: string }[] }

export function ConvertButton({ quotationId, versions, current, suppliers, defaultSupplierId, defaultQuoteId, today, label = '一鍵轉為成交案件', size = 'md', showCost = true }: {
  quotationId: string; versions: number[]; current: number; suppliers: ConvertSupplier[]; defaultSupplierId: string; defaultQuoteId: string; today: string;
  /** 沒有成本權限：只選廠商，不顯示「採用的廠商成本」 */
  showCost?: boolean;
  label?: string; size?: 'sm' | 'md';
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ version_no: String(current), supplier_id: defaultSupplierId, supplier_quote_id: defaultQuoteId, confirmed_date: today, notes: '' });
  const sup = suppliers.find((s) => s.id === f.supplier_id);
  return (
    <>
      <Button variant="teal" size={size} onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="轉為成交案件">
        <form
          className="space-y-3"
          onSubmit={(e) => { e.preventDefault(); run(() => convertToOrder(quotationId, { ...f, version_no: Number(f.version_no) }), { refresh: false, onOk: (d: any) => { router.push(`/orders/${d.id}`); router.refresh(); } }); }}
        >
          <p className="text-sm text-slate-600">成交後會保留採用的報價版本與合作廠商；之後出貨時再依實際費用進入請款與結帳。</p>
          <Field label="採用的報價版本" required>
            <Segmented name="採用的報價版本" options={versions.map((v) => [String(v), `v${v}${v === current ? '（最新）' : ''}`])} value={f.version_no} onChange={(v) => setF({ ...f, version_no: v })} />
          </Field>
          <Field label="合作廠商（由您決定）" required>
            <Segmented name="合作廠商" options={suppliers.map((s) => [s.id, s.name])} value={f.supplier_id} onChange={(v) => { const s = suppliers.find((x) => x.id === v); setF({ ...f, supplier_id: v, supplier_quote_id: s?.quotes[0]?.id ?? '' }); }} />
          </Field>
          {sup && showCost && (
            <Field label="採用的廠商成本" hint={sup.quotes.length ? undefined : '這家廠商沒有成本紀錄，成交後可在出貨時填寫實際運費'}>
              <div className="space-y-1">
                {[{ id: '', label: '（不指定）' }, ...sup.quotes].map((q) => (
                  <label key={q.id || 'none'} className={cn('flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm', f.supplier_quote_id === q.id ? 'border-blue-600 bg-blue-50' : 'border-slate-200 hover:bg-slate-50')}>
                    <input type="radio" name="supplier_quote_id" checked={f.supplier_quote_id === q.id} onChange={() => setF({ ...f, supplier_quote_id: q.id })} />
                    {q.label}
                  </label>
                ))}
              </div>
            </Field>
          )}
          <Field label="成交日期" required><DateQuick ariaLabel="成交日期" value={f.confirmed_date} onChange={(v) => setF({ ...f, confirmed_date: v })} quick={[['今天', 0], ['昨天', -1]]} /></Field>
          <Field label="備註"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" variant="teal" disabled={pending}>{pending ? '處理中…' : '確認成交'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function QuotationStatusControl({ id, status, onChanged }: { id: string; status: string; onChanged?: (s: string) => void }) {
  const { pending, error, run } = useAction();
  const opts = ['draft', 'sent', 'rejected', 'expired', 'cancelled'];
  return (
    <span className="inline-flex flex-col">
      <span role="radiogroup" aria-label="報價狀態" className="inline-flex flex-wrap gap-1">
        {opts.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={s === status} disabled={pending || s === status}
            onClick={() => { if (s === 'cancelled' && !window.confirm('確定將此報價標記為「已取消」？')) return; run(() => setQuotationStatus(id, s), { onOk: () => onChanged?.(s) }); }}
            className={cn('h-7 rounded-md border px-2 text-xs transition-colors',
              s === status ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50 disabled:opacity-50')}
          >{QUOTATION_STATUS[s].label}</button>
        ))}
      </span>
      {error && <span className="mt-1 text-xs text-red-600">{error}</span>}
    </span>
  );
}
