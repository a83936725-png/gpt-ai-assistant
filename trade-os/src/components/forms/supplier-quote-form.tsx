'use client';

import { useMemo, useState } from 'react';
import { saveSupplierQuote } from '@/actions/inquiries';
import { supplierCost, toTwd, D } from '@/lib/calc';
import { PRICING_METHODS, PRICING_UNITS } from '@/lib/constants';
import { fmtMoney } from '@/lib/format';
import { Button, Field, Input, Textarea } from '@/components/ui';
import { ErrorText, useAction } from '@/components/client';
import { CURRENCY_OPTIONS, DateQuick, Segmented } from '@/components/quick';

export interface SupplierOption {
  id: string;
  name: string;
  default_currency: string;
  min_charge_amount: string | null;
  rule_name: string | null;
  rule_confirmed: boolean;
  suggest: Record<string, string>; // 依計價方式建議的計費數量
  chargeable_weight_kg: string;
  chargeable_cbm: string;
}

export interface SupplierQuoteValue {
  supplier_id: string; quote_date: string; pricing_method: string; unit_price: string; charge_qty: string; currency: string;
  exchange_rate: string; base_fee: string; extra_fees: string; extra_fee_note: string; min_charge_amount: string; actual_total: string; notes: string;
}

export function SupplierQuoteForm({ inquiryId, suppliers, rates, initial, reviseOf, onDone }: {
  inquiryId: string;
  suppliers: SupplierOption[];
  rates: Record<string, string | null>;
  initial: SupplierQuoteValue;
  reviseOf?: string;
  onDone: () => void;
}) {
  const { pending, error, run } = useAction();
  const [f, setF] = useState<SupplierQuoteValue>(initial);
  const [qtyTouched, setQtyTouched] = useState(!!reviseOf);
  const sup = suppliers.find((s) => s.id === f.supplier_id);
  const set = (k: keyof SupplierQuoteValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  const pick = (patch: Partial<SupplierQuoteValue>) => setF((p) => {
    const n = { ...p, ...patch };
    const s = suppliers.find((x) => x.id === n.supplier_id);
    if (s && !qtyTouched) n.charge_qty = s.suggest[n.pricing_method] ?? n.charge_qty;
    if (patch.currency) n.exchange_rate = patch.currency === 'TWD' ? '1' : (rates[patch.currency] ?? '');
    if (patch.supplier_id && s && !reviseOf) {
      n.currency = s.default_currency;
      n.exchange_rate = s.default_currency === 'TWD' ? '1' : (rates[s.default_currency] ?? '');
    }
    return n;
  });

  const calc = useMemo(() => supplierCost({
    pricing_method: f.pricing_method as any, unit_price: f.unit_price, charge_qty: f.charge_qty, base_fee: f.base_fee, extra_fees: f.extra_fees,
    min_charge_amount: f.min_charge_amount || sup?.min_charge_amount,
  }), [f, sup]);

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => { e.preventDefault(); run(() => saveSupplierQuote(inquiryId, reviseOf ?? null, f), { onOk: onDone }); }}
    >
      {reviseOf && <p className="rounded bg-blue-50 px-3 py-2 text-xs text-blue-800">修改會另存成新版本，原本的成本紀錄會保留在歷史中。</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="廠商" required className="sm:col-span-2">
          <Segmented name="廠商" disabled={!!reviseOf} options={suppliers.map((x) => [x.id, x.name])} value={f.supplier_id} onChange={(v) => pick({ supplier_id: v })} />
        </Field>
        <Field label="詢價日期" required><DateQuick ariaLabel="詢價日期" value={f.quote_date} onChange={(v) => setF({ ...f, quote_date: v })} quick={[['今天', 0], ['昨天', -1]]} /></Field>
        <Field label="計價方式" required>
          <Segmented name="計價方式" size="sm" options={Object.entries(PRICING_METHODS)} value={f.pricing_method} onChange={(v) => pick({ pricing_method: v })} />
        </Field>
        <Field label={f.pricing_method === 'fixed' ? '固定價格' : `成本單價（每 ${PRICING_UNITS[f.pricing_method]}）`} required>
          <Input inputMode="decimal" value={f.unit_price} onChange={set('unit_price')} />
        </Field>
        <Field
          label="計費數量"
          required
          hint={sup ? `依「${sup.rule_name ?? '實際重量'}」：計費重量 ${D(sup.chargeable_weight_kg).toString()} KG、材積 ${D(sup.chargeable_cbm).toString()} CBM${sup.rule_confirmed ? '' : '（規則待確認）'}` : undefined}
        >
          <Input inputMode="decimal" value={f.charge_qty} disabled={f.pricing_method === 'fixed'} onChange={(e) => { setQtyTouched(true); set('charge_qty')(e); }} />
        </Field>
        <Field label="幣別" required>
          <Segmented name="幣別" size="sm" options={CURRENCY_OPTIONS} value={f.currency} onChange={(v) => pick({ currency: v })} />
        </Field>
        <Field label="匯率（1 = ? TWD）" required><Input inputMode="decimal" value={f.exchange_rate} disabled={f.currency === 'TWD'} onChange={set('exchange_rate')} /></Field>
        <Field label="基本運費"><Input inputMode="decimal" value={f.base_fee} onChange={set('base_fee')} /></Field>
        <Field label="額外費用"><Input inputMode="decimal" value={f.extra_fees} onChange={set('extra_fees')} /></Field>
        <Field label="額外費用說明" className="sm:col-span-2"><Input value={f.extra_fee_note} onChange={set('extra_fee_note')} placeholder="例如：報關費、提貨費" /></Field>
        <Field label="最低計費金額" hint={sup?.min_charge_amount ? `廠商預設 ${sup.min_charge_amount}` : '空白＝依廠商／規則設定'}><Input inputMode="decimal" value={f.min_charge_amount} onChange={set('min_charge_amount')} /></Field>
        <Field label="實際總成本" hint="出貨後實際費用也可在出貨管理填寫"><Input inputMode="decimal" value={f.actual_total} onChange={set('actual_total')} /></Field>
        <Field label="備註" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      </div>
      <div className="rounded-md bg-slate-50 p-3 text-sm">
        運費 {fmtMoney(calc.freight, f.currency)}{calc.minApplied && <span className="text-amber-700">（已套用最低計費）</span>}
        ＋ 基本運費 ＋ 額外費用 ＝ <b className="text-blue-700">預估總成本 {fmtMoney(calc.total, f.currency)}</b>
        {f.currency !== 'TWD' && D(f.exchange_rate).gt(0) && <span className="text-slate-500">（約 TWD {fmtMoney(toTwd(calc.total, f.exchange_rate))}）</span>}
      </div>
      <ErrorText error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>取消</Button>
        <Button type="submit" disabled={pending}>{pending ? '儲存中…' : reviseOf ? '另存新版本' : '儲存成本'}</Button>
      </div>
    </form>
  );
}
