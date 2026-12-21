'use client';

import { useMemo, useState } from 'react';
import { saveShipment } from '@/actions/orders';
import { profit, sum, D } from '@/lib/calc';
import { fmtMoney, fmtPct } from '@/lib/format';
import { Button, Card, CardHeader, Field, Input, Textarea, cn } from '@/components/ui';
import { CURRENCY_OPTIONS, Chips, DateQuick, Segmented } from '@/components/quick';

const CUSTOMS = ['準備文件', '已送件', '查驗中', '已放行'];
const IMPORT_CONFIRM = ['客戶已確認', '待客戶確認', '已收到進口文件'];
import { ErrorText, useAction } from '@/components/client';
import { CargoEditor } from './inquiry-form';
import { type CargoRow, emptyRow } from '@/lib/cargo-row';
import type { ChargeRule } from '@/lib/calc';

export interface ShipmentFormValue {
  expected_ship_date: string; actual_ship_date: string; expected_arrival_date: string; actual_arrival_date: string; pre_shipment_notes: string;
  import_confirmation: string; customs_status: string; tracking_no: string; cost_currency: string; cost_rate: string; actual_freight: string;
  extra_cost: string; extra_cost_note: string; sales_rate: string; actual_sales_amount: string; notes: string; items: CargoRow[];
}

export function ShipmentForm({ orderId, initial, salesCurrency, quotedSales, estCost, estCostCurrency, estCostRate, canCost, rule, locked, rates }: {
  orderId: string; initial: ShipmentFormValue; salesCurrency: string; quotedSales: string; estCost: string | null; estCostCurrency: string | null;
  estCostRate: string | null; canCost: boolean; rule: (ChargeRule & { name?: string }) | null; locked: boolean; rates: Record<string, string | null>;
}) {
  const { pending, error, run } = useAction();
  const [f, setF] = useState<ShipmentFormValue>(initial);
  const [saved, setSaved] = useState(false);
  const setV = (k: keyof ShipmentFormValue, v: string) => { setSaved(false); setF((p) => ({ ...p, [k]: v })); };
  const set = (k: keyof ShipmentFormValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => { setSaved(false); setF((p) => ({ ...p, [k]: e.target.value })); };

  const actual = useMemo(() => {
    const sales = f.actual_sales_amount || quotedSales;
    const freight = f.actual_freight || (estCostCurrency === f.cost_currency ? estCost : null) || '0';
    const cost = sum([freight, f.extra_cost]);
    const p = D(f.sales_rate).gt(0) && D(f.cost_rate).gt(0) ? profit(sales, f.sales_rate, cost, f.cost_rate) : null;
    return { sales, cost, p, freightEstimated: !f.actual_freight };
  }, [f, quotedSales, estCost, estCostCurrency]);

  const ro = locked;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (f.actual_ship_date && !initial.actual_ship_date && !window.confirm('填寫實際出貨日期後，系統會建立「待請款」的應收帳款與「待結帳」的應付帳款（不會自動標記已請款）。確定儲存？')) return;
        run(() => saveShipment(orderId, { ...f, items: f.items.filter((r) => r.name || r.length_cm) }), { onOk: () => setSaved(true) });
      }}
    >
      <Card>
        <CardHeader title="出貨日期與進度" />
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="預計出貨日期"><DateQuick ariaLabel="預計出貨日期" disabled={ro} value={f.expected_ship_date} onChange={(v) => setV('expected_ship_date', v)} quick={[['今天', 0], ['明天', 1], ['+3天', 3], ['+7天', 7]]} clear /></Field>
          <Field label="實際出貨日期" hint="填寫後狀態變為「已出貨」"><DateQuick ariaLabel="實際出貨日期" disabled={ro} value={f.actual_ship_date} onChange={(v) => setV('actual_ship_date', v)} quick={[['今天', 0], ['昨天', -1]]} clear /></Field>
          <Field label="預計到貨日期"><DateQuick ariaLabel="預計到貨日期" disabled={ro} value={f.expected_arrival_date} base={f.actual_ship_date || f.expected_ship_date || undefined} onChange={(v) => setV('expected_arrival_date', v)} quick={[['+3天', 3], ['+7天', 7], ['+14天', 14], ['+30天', 30]]} clear /></Field>
          <Field label="實際到貨日期"><DateQuick ariaLabel="實際到貨日期" disabled={ro} value={f.actual_arrival_date} onChange={(v) => setV('actual_arrival_date', v)} quick={[['今天', 0], ['昨天', -1]]} clear /></Field>
          <Field label="物流單號"><Input disabled={ro} value={f.tracking_no} onChange={set('tracking_no')} /></Field>
          <Field label="報關進度"><Input disabled={ro} value={f.customs_status} onChange={set('customs_status')} placeholder="例如：已送件、已放行" />{!ro && <Chips items={CUSTOMS} active={f.customs_status} onPick={(v) => setV('customs_status', v)} />}</Field>
          <Field label="進口確認" className="sm:col-span-2"><Input disabled={ro} value={f.import_confirmation} onChange={set('import_confirmation')} />{!ro && <Chips items={IMPORT_CONFIRM} active={f.import_confirmation} onPick={(v) => setV('import_confirmation', v)} />}</Field>
          <Field label="出貨前置作業" className="sm:col-span-2 lg:col-span-4"><Textarea rows={2} disabled={ro} value={f.pre_shipment_notes} onChange={set('pre_shipment_notes')} /></Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="實際尺寸及重量（選填）" sub="有出貨電子檔（貨物明細表）就不用打，傳在成交頁的「出貨文件與附件」；請款單會帶報價時填的貨重。這裡填了也不會覆蓋原始詢價" />
        <div className="p-4">
          {f.items.length ? (
            <CargoEditor rows={f.items} onChange={(items) => { setSaved(false); setF({ ...f, items }); }} rule={rule} />
          ) : (
            <Button variant="secondary" size="sm" disabled={ro} onClick={() => setF({ ...f, items: [emptyRow()] })}>＋ 輸入實際尺寸重量</Button>
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="實際費用" sub="預估成本與實際成本分開記錄" />
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {canCost && (
            <>
              <Field label="成本幣別">
                <Segmented name="成本幣別" size="sm" disabled={ro} options={CURRENCY_OPTIONS} value={f.cost_currency} onChange={(v) => { setSaved(false); setF({ ...f, cost_currency: v, cost_rate: v === 'TWD' ? '1' : (rates[v] ?? f.cost_rate) }); }} />
              </Field>
              <Field label="成本匯率（1 = ? TWD）"><Input inputMode="decimal" disabled={ro || f.cost_currency === 'TWD'} value={f.cost_rate} onChange={set('cost_rate')} /></Field>
              <Field label="實際運費" hint={estCost ? `預估成本 ${fmtMoney(estCost, estCostCurrency)}` : undefined}><Input inputMode="decimal" disabled={ro} value={f.actual_freight} onChange={set('actual_freight')} /></Field>
              <Field label="額外成本"><Input inputMode="decimal" disabled={ro} value={f.extra_cost} onChange={set('extra_cost')} /></Field>
              <Field label="額外成本說明"><Input disabled={ro} value={f.extra_cost_note} onChange={set('extra_cost_note')} /></Field>
            </>
          )}
          <Field label={`實際銷售金額（${salesCurrency}）`} hint={`報價金額 ${fmtMoney(quotedSales, salesCurrency)}；空白＝依報價`}><Input inputMode="decimal" disabled={ro} value={f.actual_sales_amount} onChange={set('actual_sales_amount')} /></Field>
          <Field label="銷售匯率"><Input inputMode="decimal" disabled={ro || salesCurrency === 'TWD'} value={f.sales_rate} onChange={set('sales_rate')} /></Field>
          {canCost && actual.p && (
            <div className="rounded-md bg-slate-50 p-3 text-sm sm:col-span-2">
              <div>實際成本：{fmtMoney(actual.cost, f.cost_currency)}{actual.freightEstimated && <span className="text-amber-700">（運費尚未填寫，暫用預估）</span>}</div>
              <div className="font-semibold">實際毛利：<span className={cn(D(actual.p.profit).lt(0) ? 'text-red-600' : 'text-teal-700')}>{fmtMoney(actual.p.profit, salesCurrency)}</span>（{fmtPct(actual.p.margin)}）</div>
            </div>
          )}
          <Field label="出貨備註" className="sm:col-span-2 lg:col-span-4"><Textarea rows={2} disabled={ro} value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </Card>
      {!ro && (
        <div className="flex items-center justify-end gap-2">
          <ErrorText error={error} />
          {saved && <span className="text-sm text-green-700">已儲存</span>}
          <Button type="submit" size="lg" disabled={pending}>{pending ? '儲存中…' : '儲存出貨資料'}</Button>
        </div>
      )}
    </form>
  );
}
