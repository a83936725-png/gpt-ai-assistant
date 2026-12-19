'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { Trash2, Plus, Camera } from 'lucide-react';
import { saveInquiry } from '@/actions/inquiries';
import { cargoLine, cargoTotals, computeChargeable, type ChargeRule } from '@/lib/calc';
import { type CargoRow, emptyRow } from '@/lib/cargo-row';
import { fmtCbm, fmtKg, fmtNum } from '@/lib/format';
import { SOURCES, DIRECTIONS } from '@/lib/constants';
import { Alert, Button, Card, CardHeader, Field, Input, Textarea, cn } from '@/components/ui';
import { ErrorText, uploadFile, useAction } from '@/components/client';
import { Chips, DateQuick, Segmented } from '@/components/quick';

export type { CargoRow };

export { Segmented };
const PACKAGING = ['紙箱', '棧板', '木箱', '麻袋', '編織袋', '散裝'];

export interface InquiryFormValue {
  inquiry_date: string; customer_id: string; customer_name: string; customer_contact: string; product_name: string; source: string;
  direction: string; transport_mode: string; origin: string; destination: string; notes: string; items: CargoRow[];
}
export interface CustomerOption { id: string; name: string; contact_name: string | null; preferred_transport: string | null }


/** 貨物明細編輯器（多筆不同尺寸、即時試算材積與重量） */
export function CargoEditor({ rows, onChange, rule }: { rows: CargoRow[]; onChange: (r: CargoRow[]) => void; rule: (ChargeRule & { name?: string }) | null }) {
  const totals = useMemo(() => cargoTotals(rows.filter((r) => Number(r.quantity) > 0)), [rows]);
  const chargeable = useMemo(() => computeChargeable(totals, rule), [totals, rule]);
  const upd = (i: number, k: keyof CargoRow, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const num = (i: number, k: keyof CargoRow, ph: string, cls = '') => (
    <Input inputMode="decimal" aria-label={ph} placeholder={ph} value={rows[i][k]} onChange={(e) => upd(i, k, e.target.value)} className={cn('px-2 text-right', cls)} />
  );
  return (
    <div>
      <div className="hidden grid-cols-[minmax(8rem,2fr)_minmax(5rem,1fr)_repeat(4,minmax(4rem,1fr))_minmax(3.5rem,0.8fr)_minmax(5rem,1fr)_minmax(5rem,1fr)_minmax(5rem,1fr)_2rem] gap-2 px-1 pb-1 text-xs font-medium text-slate-500 md:grid">
        <span>貨物品名</span><span>包裝方式</span><span className="text-right">長 cm</span><span className="text-right">寬 cm</span><span className="text-right">高 cm</span><span className="text-right">單件重 KG</span><span className="text-right">件數</span>
        <span className="text-right">單件材積</span><span className="text-right">總材積 CBM</span><span className="text-right">總重量 KG</span><span />
      </div>
      <div className="space-y-2">
        {rows.map((r, i) => {
          const line = cargoLine(r);
          return (
            <div key={i} className="grid grid-cols-6 gap-2 rounded-md border border-slate-200 p-2 md:grid-cols-[minmax(8rem,2fr)_minmax(5rem,1fr)_repeat(4,minmax(4rem,1fr))_minmax(3.5rem,0.8fr)_minmax(5rem,1fr)_minmax(5rem,1fr)_minmax(5rem,1fr)_2rem] md:border-0 md:p-0">
              <Input className="col-span-4 md:col-span-1" aria-label="貨物品名" placeholder="貨物品名" value={r.name} onChange={(e) => upd(i, 'name', e.target.value)} />
              <Input className="col-span-2 md:col-span-1" list="packaging-list" aria-label="包裝方式" placeholder="包裝（紙箱…）" value={r.packaging} onChange={(e) => upd(i, 'packaging', e.target.value)} />
              <div className="col-span-2 md:col-span-1">{num(i, 'length_cm', '長 cm')}</div>
              <div className="col-span-2 md:col-span-1">{num(i, 'width_cm', '寬 cm')}</div>
              <div className="col-span-2 md:col-span-1">{num(i, 'height_cm', '高 cm')}</div>
              <div className="col-span-3 md:col-span-1">{num(i, 'unit_weight_kg', '單件重 KG')}</div>
              <div className="col-span-3 md:col-span-1">{num(i, 'quantity', '件數')}</div>
              <div className="col-span-2 flex h-9 items-center justify-end text-sm tabular-nums text-slate-500 md:col-span-1"><span className="mr-1 md:hidden">單件</span>{fmtCbm(line.unit_cbm)}</div>
              <div className="col-span-2 flex h-9 items-center justify-end text-sm font-medium tabular-nums md:col-span-1"><span className="mr-1 font-normal text-slate-500 md:hidden">材積</span>{fmtCbm(line.total_cbm)}</div>
              <div className="col-span-2 flex h-9 items-center justify-end text-sm font-medium tabular-nums md:col-span-1"><span className="mr-1 font-normal text-slate-500 md:hidden">重量</span>{fmtKg(line.total_weight_kg)}</div>
              <button type="button" aria-label="刪除這一列" disabled={rows.length === 1} onClick={() => onChange(rows.filter((_, j) => j !== i))} className="col-span-6 flex h-9 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 md:col-span-1"><Trash2 size={16} /></button>
            </div>
          );
        })}
      </div>
      <datalist id="packaging-list">{PACKAGING.map((p) => <option key={p} value={p} />)}</datalist>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => onChange([...rows, emptyRow()])}><Plus size={14} />新增一筆貨物</Button>
        <Button variant="ghost" size="sm" onClick={() => onChange([...rows, { ...rows[rows.length - 1] }])}>複製上一筆</Button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-md bg-slate-50 p-3 text-sm sm:grid-cols-5">
        <div><div className="text-xs text-slate-500">總件數</div><div className="font-semibold tabular-nums">{fmtNum(totals.pieces, 0)}</div></div>
        <div><div className="text-xs text-slate-500">總重量</div><div className="font-semibold tabular-nums">{fmtKg(totals.total_weight_kg)} KG</div></div>
        <div><div className="text-xs text-slate-500">總材積</div><div className="font-semibold tabular-nums">{fmtCbm(totals.total_cbm)} CBM</div></div>
        <div><div className="text-xs text-slate-500">材積重量</div><div className="font-semibold tabular-nums">{fmtKg(chargeable.volumetric_weight_kg)} KG</div></div>
        <div><div className="text-xs text-slate-500">計費重量</div><div className="font-semibold tabular-nums text-blue-700">{fmtKg(chargeable.chargeable_weight_kg)} KG</div></div>
        <div className="col-span-2 text-xs text-slate-500 sm:col-span-5">
          {rule ? <>試算規則：{rule.name}{!rule.is_confirmed && <span className="ml-1 text-amber-700">（規則待確認，可在系統設定修改）</span>}。各廠商實際成本會依該廠商規則另外計算。</> : '尚未設定計費規則，計費重量暫以實際重量顯示'}
        </div>
      </div>
    </div>
  );
}

export function InquiryForm({ id, initial, customers, recentCustomers = [], transportModes, rules, places }: {
  id?: string;
  initial: InquiryFormValue;
  customers: CustomerOption[];
  recentCustomers?: string[];
  transportModes: string[];
  rules: Record<string, (ChargeRule & { name?: string }) | null>;
  places: string[];
}) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const [f, setF] = useState<InquiryFormValue>(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof InquiryFormValue) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const known = customers.find((c) => c.name === f.customer_name);

  const onCustomer = (name: string) => {
    const c = customers.find((x) => x.name === name);
    setF((p) => ({
      ...p,
      customer_name: name,
      customer_id: c?.id ?? '',
      customer_contact: c ? (p.customer_contact || c.contact_name || '') : p.customer_contact,
      transport_mode: c?.preferred_transport && !id && !p.transport_mode ? c.preferred_transport : p.transport_mode,
    }));
  };

  const uploadAll = async (inquiryId: string) => {
    const failed: string[] = [];
    for (let i = 0; i < files.length; i += 1) {
      setUploadMsg(`照片上傳中 ${i + 1}/${files.length}…`);
      const err = await uploadFile(files[i], { category: 'photo', inquiry_id: inquiryId });
      if (err) failed.push(`${files[i].name}：${err}`);
    }
    if (failed.length) window.alert(`詢價已儲存，但有 ${failed.length} 張照片沒有上傳成功，請在詢價頁面重新上傳：\n${failed.join('\n')}`);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...f, items: f.items.filter((r) => r.name || r.length_cm || r.unit_weight_kg) };
    run(() => saveInquiry(id ?? null, payload), {
      refresh: false,
      onOk: async (d: any) => {
        if (files.length) await uploadAll(d.id);
        router.push(`/inquiries/${d.id}`);
        router.refresh();
      },
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Card>
        <CardHeader title="基本資料" />
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="詢價日期" required><DateQuick ariaLabel="詢價日期" value={f.inquiry_date} onChange={(v) => setF({ ...f, inquiry_date: v })} quick={[['今天', 0], ['昨天', -1]]} /></Field>
          <Field label="客戶名稱" required hint={f.customer_name && !known ? '新客戶：儲存時會自動建立客戶資料' : undefined}>
            <Input list="customer-list" value={f.customer_name} onChange={(e) => onCustomer(e.target.value)} placeholder="輸入或選擇客戶" autoFocus={!id} />
            <datalist id="customer-list">{customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
            <Chips label="常用" items={recentCustomers} active={f.customer_name} onPick={onCustomer} />
          </Field>
          <Field label="客戶聯絡人"><Input value={f.customer_contact} onChange={set('customer_contact')} /></Field>
          <Field label="貨物品名" hint="空白＝自動用貨物明細的品名"><Input value={f.product_name} onChange={set('product_name')} /></Field>
          <Field label="詢價來源" required className="lg:col-span-2"><Segmented name="詢價來源" options={Object.entries(SOURCES)} value={f.source} onChange={(v) => setF({ ...f, source: v })} /></Field>
          <Field label="進出口方向" required><Segmented name="進出口方向" options={Object.entries(DIRECTIONS)} value={f.direction} onChange={(v) => setF({ ...f, direction: v })} /></Field>
          <Field label="運輸方式" required><Segmented name="運輸方式" options={transportModes.map((m) => [m, m])} value={f.transport_mode} onChange={(v) => setF({ ...f, transport_mode: v })} /></Field>
          <Field label="起運地"><Input list="place-list" value={f.origin} onChange={set('origin')} /><Chips items={places.slice(0, 6)} active={f.origin} onPick={(v) => setF({ ...f, origin: v })} /></Field>
          <Field label="目的地"><Input list="place-list" value={f.destination} onChange={set('destination')} /><Chips items={places.slice(0, 6)} active={f.destination} onPick={(v) => setF({ ...f, destination: v })} /></Field>
          <datalist id="place-list">{places.map((p) => <option key={p} value={p} />)}</datalist>
          <Field label="備註" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </Card>
      <Card>
        <CardHeader title="貨物尺寸及重量（預估）" sub="可輸入多筆不同尺寸、品名；單件材積＝長×寬×高÷1,000,000，系統自動加總" />
        <div className="p-4">
          <CargoEditor rows={f.items} onChange={(items) => setF({ ...f, items })} rule={rules[f.transport_mode] ?? null} />
        </div>
      </Card>
      {!id && (
        <Card>
          <CardHeader title="貨物照片" sub="可一次選多張，手機可直接拍照；儲存詢價後自動上傳並永久保存" />
          <div className="flex flex-wrap items-center gap-3 p-4">
            <label className="relative inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-blue-300 bg-blue-50 px-3 text-sm text-blue-700 hover:bg-blue-100">
              <Camera size={16} />拍照
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { const add = Array.from(e.target.files ?? []); setFiles((p) => [...p, ...add]); e.target.value = ''; }} />
            </label>
            <label className="relative inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-blue-300 bg-blue-50 px-3 text-sm text-blue-700 hover:bg-blue-100">
              <Plus size={16} />選擇照片／檔案
              <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="sr-only" onChange={(e) => { const add = Array.from(e.target.files ?? []); setFiles((p) => [...p, ...add]); e.target.value = ''; }} />
            </label>
            {files.length > 0 && <button type="button" className="text-xs text-slate-500 underline" onClick={() => setFiles([])}>清除</button>}
            {files.length > 0 && <span className="text-sm text-slate-600">已選 {files.length} 個檔案：{files.map((x) => x.name).join('、').slice(0, 80)}</span>}
          </div>
        </Card>
      )}
      {f.transport_mode && !rules[f.transport_mode] && <Alert>「{f.transport_mode}」還沒有計費規則，計費重量暫以實際重量計算。</Alert>}
      <div className="flex items-center justify-end gap-2">
        <ErrorText error={error} />
        {uploadMsg && <span className="text-sm text-slate-500">{uploadMsg}</span>}
        <Button variant="secondary" onClick={() => router.back()}>取消</Button>
        <Button type="submit" size="lg" disabled={pending}>{pending ? '儲存中…' : '儲存詢價'}</Button>
      </div>
    </form>
  );
}
