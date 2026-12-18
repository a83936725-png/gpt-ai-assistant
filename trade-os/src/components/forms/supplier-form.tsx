'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveSupplier } from '@/actions/master';
import { Button, Card, CardBody, Field, Input, Textarea } from '@/components/ui';
import { CURRENCY_OPTIONS, Chips, NumberQuick, Segmented } from '@/components/quick';
import { ErrorText, useAction } from '@/components/client';
import { PRICING_METHODS, DIRECTIONS, SETTLEMENT_BASIS } from '@/lib/constants';

export interface SupplierFormValue {
  name: string; is_core: boolean; sort_order: string; contact_name: string; contact_info: string; services: string[];
  trade_types: string[]; pricing_methods: string[]; pricing_note: string; volumetric_note: string; default_currency: string;
  min_charge_amount: string; billing_cycle: string; settlement_cutoff_day: string; settlement_basis: string; payment_terms_days: string; notes: string;
}

function Checks({ options, value, onChange }: { options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
      {options.map(([v, l]) => (
        <label key={v} className="inline-flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={value.includes(v)} onChange={(e) => onChange(e.target.checked ? [...value, v] : value.filter((x) => x !== v))} />
          {l}
        </label>
      ))}
    </div>
  );
}

export function SupplierForm({ id, initial, transportModes }: { id?: string; initial?: Partial<SupplierFormValue>; transportModes: string[] }) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const [f, setF] = useState<SupplierFormValue>({
    name: '', is_core: false, sort_order: '100', contact_name: '', contact_info: '', services: [], trade_types: [], pricing_methods: [],
    pricing_note: '', volumetric_note: '', default_currency: 'TWD', min_charge_amount: '', billing_cycle: 'monthly',
    settlement_cutoff_day: '', settlement_basis: '', payment_terms_days: '0', notes: '', ...initial,
  });
  const set = (k: keyof SupplierFormValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveSupplier(id ?? null, f), { onOk: (d: any) => router.push(`/suppliers/${d.id}`) }); }}>
      <Card>
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="廠商名稱" required><Input value={f.name} onChange={set('name')} /></Field>
          <Field label="聯絡人"><Input value={f.contact_name} onChange={set('contact_name')} /></Field>
          <Field label="固定廠商" hint="勾選後會出現在左側選單「廠商管理」下">
            <label className="inline-flex items-center gap-2 pt-2 text-sm"><input type="checkbox" checked={f.is_core} onChange={(e) => setF({ ...f, is_core: e.target.checked })} />固定合作廠商</label>
          </Field>
          <Field label="聯絡方式" className="sm:col-span-2 lg:col-span-3"><Textarea rows={2} value={f.contact_info} onChange={set('contact_info')} placeholder="電話、LINE、微信、Email…" /></Field>
          <Field label="可提供的運輸服務"><Checks options={transportModes.map((m) => [m, m])} value={f.services} onChange={(v) => setF({ ...f, services: v })} /></Field>
          <Field label="進出口類型"><Checks options={Object.entries(DIRECTIONS)} value={f.trade_types} onChange={(v) => setF({ ...f, trade_types: v })} /></Field>
          <Field label="計價方式"><Checks options={Object.entries(PRICING_METHODS)} value={f.pricing_methods} onChange={(v) => setF({ ...f, pricing_methods: v })} /></Field>
          <Field label="計價方式說明" className="sm:col-span-2 lg:col-span-3"><Textarea rows={2} value={f.pricing_note} onChange={set('pricing_note')} /></Field>
          <Field label="材積換算公式說明" className="sm:col-span-2 lg:col-span-3" hint="實際計算請到「系統設定 → 計費規則」為這家廠商新增規則"><Textarea rows={2} value={f.volumetric_note} onChange={set('volumetric_note')} /></Field>
          <Field label="預設幣別">
            <Segmented name="預設幣別" size="sm" options={CURRENCY_OPTIONS} value={f.default_currency} onChange={(v) => setF({ ...f, default_currency: v })} />
          </Field>
          <Field label="最低計費金額"><Input inputMode="decimal" value={f.min_charge_amount} onChange={set('min_charge_amount')} /></Field>
          <Field label="結帳週期"><Input value={f.billing_cycle} onChange={set('billing_cycle')} placeholder="例如：月結" /><Chips items={['月結', '半月結', '每筆結清']} active={f.billing_cycle} onPick={(v) => setF({ ...f, billing_cycle: v })} /></Field>
          <Field label="結帳截止日（每月幾號）" hint="空白＝使用系統設定"><NumberQuick ariaLabel="結帳截止日" value={f.settlement_cutoff_day} onChange={(v) => setF({ ...f, settlement_cutoff_day: v })} quick={[20, 25, 31]} suffix="日" /></Field>
          <Field label="結帳依據日期" hint="空白＝使用系統設定">
            <Segmented name="結帳依據日期" size="sm" options={[['', '使用系統設定'], ...Object.entries(SETTLEMENT_BASIS)]} value={f.settlement_basis} onChange={(v) => setF({ ...f, settlement_basis: v })} />
          </Field>
          <Field label="付款期限（結帳後幾天）"><NumberQuick ariaLabel="付款期限" value={f.payment_terms_days} onChange={(v) => setF({ ...f, payment_terms_days: v })} quick={[0, 7, 15, 30, 60]} suffix="天" /></Field>
          <Field label="選單排序"><Input type="number" value={f.sort_order} onChange={set('sort_order')} /></Field>
          <Field label="備註" className="sm:col-span-2 lg:col-span-3"><Textarea value={f.notes} onChange={set('notes')} /></Field>
        </CardBody>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3">
          <ErrorText error={error} />
          <Button variant="secondary" onClick={() => router.back()}>取消</Button>
          <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '儲存'}</Button>
        </div>
      </Card>
    </form>
  );
}
