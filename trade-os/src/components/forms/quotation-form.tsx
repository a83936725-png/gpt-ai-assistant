'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { saveQuotation } from '@/actions/quotations';
import { profit, quoteTotal, toTwd, D } from '@/lib/calc';
import { PRICING_METHODS, PRICING_UNITS } from '@/lib/constants';
import { fmtMoney, fmtPct } from '@/lib/format';
import { Button, Card, CardHeader, Field, Input, Textarea, cn } from '@/components/ui';
import { ErrorText, useAction } from '@/components/client';
import { CURRENCY_OPTIONS, Chips, DateQuick, Segmented } from '@/components/quick';

const EXTRA_NAMES = ['報關費', '提貨費', '派送費', '倉儲費', '包裝費', '保險費', '文件費'];

export interface CostChoice { id: string; supplier_name: string; currency: string; exchange_rate: string; estimated_total: string; total_twd: string }
export interface QuotationFormValue {
  quote_date: string; valid_until: string; customer_contact: string; pricing_method: string; charge_qty: string; unit_price: string;
  extra_charges: { name: string; amount: string }[]; discount: string; currency: string; exchange_rate: string; terms: string;
  customer_notes: string; internal_notes: string; selected_supplier_quote_id: string; change_note: string;
}

export function QuotationForm({ quotationId, inquiryId, initial, suggest, costs, canCost, rates, isRevision }: {
  quotationId?: string;
  inquiryId: string;
  initial: QuotationFormValue;
  suggest: Record<string, string>;
  costs: CostChoice[];
  canCost: boolean;
  rates: Record<string, string | null>;
  isRevision?: boolean;
}) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const [f, setF] = useState<QuotationFormValue>(initial);
  const set = (k: keyof QuotationFormValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const priced = useMemo(() => quoteTotal({ ...f, pricing_method: f.pricing_method as any }), [f]);
  const selected = costs.find((c) => c.id === f.selected_supplier_quote_id);
  const est = selected && D(f.exchange_rate).gt(0) ? profit(priced.total, f.exchange_rate, selected.estimated_total, selected.exchange_rate) : null;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => { e.preventDefault(); run(() => saveQuotation(quotationId ?? null, inquiryId, f), { refresh: false, onOk: (d: any) => { router.push(`/quotations/${d.id}`); router.refresh(); } }); }}
    >
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="報價內容" sub="客戶看得到的欄位" />
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="報價日期" required><DateQuick ariaLabel="報價日期" value={f.quote_date} onChange={(v) => setF({ ...f, quote_date: v })} /></Field>
            <Field label="報價有效期限"><DateQuick ariaLabel="報價有效期限" value={f.valid_until} base={f.quote_date} onChange={(v) => setF({ ...f, valid_until: v })} quick={[['+3天', 3], ['+7天', 7], ['+14天', 14], ['+30天', 30]]} clear /></Field>
            <Field label="客戶聯絡人"><Input value={f.customer_contact} onChange={set('customer_contact')} /></Field>
            <Field label="計費方式" required className="sm:col-span-2 lg:col-span-3">
              <Segmented name="計費方式" options={Object.entries(PRICING_METHODS)} value={f.pricing_method} onChange={(v) => setF({ ...f, pricing_method: v, charge_qty: suggest[v] ?? f.charge_qty })} />
            </Field>
            <Field label={`計費數量（${PRICING_UNITS[f.pricing_method]}）`} required hint={`系統建議：${suggest[f.pricing_method] ?? '—'}`}>
              <Input inputMode="decimal" value={f.charge_qty} disabled={f.pricing_method === 'fixed'} onChange={set('charge_qty')} />
            </Field>
            <Field label={f.pricing_method === 'fixed' ? '固定價格' : `銷售單價（每 ${PRICING_UNITS[f.pricing_method]}）`} required>
              <Input inputMode="decimal" value={f.unit_price} onChange={set('unit_price')} autoFocus />
            </Field>
            <Field label="幣別" required>
              <Segmented name="幣別" size="sm" options={CURRENCY_OPTIONS} value={f.currency} onChange={(v) => setF({ ...f, currency: v, exchange_rate: v === 'TWD' ? '1' : (rates[v] ?? '') })} />
            </Field>
            <Field label="匯率（1 = ? TWD）" required><Input inputMode="decimal" value={f.exchange_rate} disabled={f.currency === 'TWD'} onChange={set('exchange_rate')} /></Field>
            <Field label="優惠折扣（金額）"><Input inputMode="decimal" value={f.discount} onChange={set('discount')} /></Field>
            <div className="sm:col-span-2 lg:col-span-3">
              <div className="mb-1 text-xs font-medium text-slate-600">額外收費</div>
              <div className="space-y-2">
                {f.extra_charges.map((x, i) => (
                  <div key={i} className="flex gap-2">
                    <Input aria-label="收費名稱" placeholder="名稱（例如：報關費）" value={x.name} onChange={(e) => setF({ ...f, extra_charges: f.extra_charges.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} />
                    <Input aria-label="金額" inputMode="decimal" placeholder="金額" className="w-36 text-right" value={x.amount} onChange={(e) => setF({ ...f, extra_charges: f.extra_charges.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)) })} />
                    <button type="button" aria-label="刪除" className="rounded px-2 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => setF({ ...f, extra_charges: f.extra_charges.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setF({ ...f, extra_charges: [...f.extra_charges, { name: '', amount: '' }] })}><Plus size={14} />新增額外收費</Button>
                <Chips label="快速加入" items={EXTRA_NAMES} onPick={(name) => setF({ ...f, extra_charges: [...f.extra_charges, { name, amount: '' }] })} />
              </div>
            </div>
            <Field label="報價條款" className="sm:col-span-2 lg:col-span-3"><Textarea rows={4} value={f.terms} onChange={set('terms')} /></Field>
            <Field label="給客戶的備註" className="sm:col-span-2 lg:col-span-3"><Textarea rows={2} value={f.customer_notes} onChange={set('customer_notes')} /></Field>
          </div>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="金額試算" />
            <div className="space-y-1.5 p-4 text-sm">
              <div className="flex justify-between"><span>運費</span><span className="tabular-nums">{fmtMoney(priced.freight, f.currency)}</span></div>
              <div className="flex justify-between"><span>額外收費</span><span className="tabular-nums">{fmtMoney(priced.extra_total, f.currency)}</span></div>
              <div className="flex justify-between"><span>優惠折扣</span><span className="tabular-nums">−{fmtMoney(priced.discount, f.currency)}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold"><span>報價總金額</span><span className="tabular-nums text-blue-700">{fmtMoney(priced.total, f.currency)}</span></div>
              {f.currency !== 'TWD' && D(f.exchange_rate).gt(0) && <div className="text-right text-xs text-slate-500">約 TWD {fmtMoney(toTwd(priced.total, f.exchange_rate))}</div>}
            </div>
          </Card>
          {canCost && (
            <Card>
              <CardHeader title="內部：成本與毛利" sub="客戶版本不會顯示" />
              <div className="space-y-2 p-4 text-sm">
                {costs.length ? costs.map((c) => (
                  <label key={c.id} className={cn('flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2', f.selected_supplier_quote_id === c.id ? 'border-teal-500 bg-teal-50' : 'border-slate-200')}>
                    <span className="flex items-center gap-2">
                      <input type="radio" name="sel" checked={f.selected_supplier_quote_id === c.id} onChange={() => setF({ ...f, selected_supplier_quote_id: c.id })} />
                      {c.supplier_name}
                    </span>
                    <span className="text-right tabular-nums">{fmtMoney(c.estimated_total, c.currency)}{c.currency !== 'TWD' && <div className="text-xs text-slate-500">TWD {fmtMoney(c.total_twd)}</div>}</span>
                  </label>
                )) : <p className="text-slate-500">尚未記錄廠商成本，仍可先報價。</p>}
                {f.selected_supplier_quote_id && <button type="button" className="text-xs text-slate-500 underline" onClick={() => setF({ ...f, selected_supplier_quote_id: '' })}>不指定採用廠商</button>}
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
      </div>
      <div className="flex items-center justify-end gap-2">
        <ErrorText error={error} />
        <Button variant="secondary" onClick={() => router.back()}>取消</Button>
        <Button type="submit" size="lg" disabled={pending}>{pending ? '儲存中…' : isRevision ? '另存新版本' : '建立報價單'}</Button>
      </div>
    </form>
  );
}
