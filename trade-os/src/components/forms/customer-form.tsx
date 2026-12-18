'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveCustomer } from '@/actions/master';
import { Button, Card, CardBody, Field, Input, Textarea } from '@/components/ui';
import { ErrorText, useAction } from '@/components/client';
import { NumberQuick, Segmented } from '@/components/quick';

export type CustomerFormValue = Record<string, string>;

export function CustomerForm({ id, initial, transportModes }: { id?: string; initial?: Partial<CustomerFormValue>; transportModes: string[] }) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const [f, setF] = useState<CustomerFormValue>({
    name: '', contact_name: '', phone: '', email: '', line_id: '', address: '', tax_id: '', billing_cycle: 'per_shipment',
    billing_day: '', payment_terms_days: '0', preferred_transport: '', preferred_routes: '', notes: '', ...(initial as any),
  });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveCustomer(id ?? null, f), { onOk: (d: any) => router.push(`/customers/${d.id}`) }); }}>
      <Card>
        <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="公司名稱" required><Input value={f.name} onChange={set('name')} autoFocus={!id} /></Field>
          <Field label="聯絡人"><Input value={f.contact_name} onChange={set('contact_name')} /></Field>
          <Field label="電話"><Input value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="LINE 聯絡資訊"><Input value={f.line_id} onChange={set('line_id')} /></Field>
          <Field label="統一編號"><Input value={f.tax_id} onChange={set('tax_id')} inputMode="numeric" /></Field>
          <Field label="地址" className="sm:col-span-2 lg:col-span-3"><Input value={f.address} onChange={set('address')} /></Field>
          <Field label="請款週期" hint="出貨後系統依此建議請款日">
            <Segmented name="請款週期" options={[['per_shipment', '每筆出貨後'], ['monthly', '月結']]} value={f.billing_cycle} onChange={(v) => setF((p) => ({ ...p, billing_cycle: v }))} />
          </Field>
          {f.billing_cycle === 'monthly' && (
            <Field label="月結請款日（每月幾號）" hint="空白＝月底"><NumberQuick ariaLabel="月結請款日" value={f.billing_day} onChange={(v) => setF((p) => ({ ...p, billing_day: v }))} quick={[5, 10, 15, 20, 25]} suffix="日" /></Field>
          )}
          <Field label="付款期限（請款後幾天）"><NumberQuick ariaLabel="付款期限" value={f.payment_terms_days} onChange={(v) => setF((p) => ({ ...p, payment_terms_days: v }))} quick={[0, 7, 15, 30, 45, 60]} suffix="天" /></Field>
          <Field label="常用運輸方式">
            <Segmented name="常用運輸方式" allowEmpty options={transportModes.map((m) => [m, m])} value={f.preferred_transport} onChange={(v) => setF((p) => ({ ...p, preferred_transport: v }))} />
          </Field>
          <Field label="常用運輸路線" className="sm:col-span-2"><Input value={f.preferred_routes} onChange={set('preferred_routes')} placeholder="例如：廈門 → 金門" /></Field>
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
