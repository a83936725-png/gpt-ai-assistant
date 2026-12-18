'use client';

import Link from 'next/link';
import { Fragment, useEffect, useState } from 'react';
import { Eye, Pencil, Plus, ExternalLink, FileText } from 'lucide-react';
import { saveQuickRow } from '@/actions/quick';
import { INQUIRY_STATUS } from '@/lib/constants';
import { fmtMoney, fmtNum } from '@/lib/format';
import type { QuickRow } from '@/lib/queries/quick';
import { Badge, Button, Field, Input, Textarea, cn } from './ui';
import { ErrorText, useAction } from './client';
import { Chips, DateQuick, Segmented, todayTaipei } from './quick';
import { QuickRowPreview } from './quote-preview';

export interface QuickSupplier { id: string; name: string; is_core: boolean }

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
const trim = (v: string | number | null | undefined, dp: number) => (v === null || v === undefined || v === '' ? '' : fmtNum(v, dp, true));

/** 「貨重 / 材積」欄：350 KG / 2.3 CBM（5 件） */
function cargoText(r: QuickRow) {
  const parts = [];
  if (r.weight_kg != null && Number(r.weight_kg) > 0) parts.push(`${trim(r.weight_kg, 3)} KG`);
  if (r.cbm != null && Number(r.cbm) > 0) parts.push(`${trim(r.cbm, 4)} CBM`);
  return parts.join(' / ');
}

function costCell(r: QuickRow, dir: 'import' | 'export', showCost: boolean) {
  if (r.direction !== dir) return null;
  if (showCost && r.cost_total != null) return <span className="font-medium">{fmtMoney(r.cost_total, r.cost_currency)}</span>;
  if (!showCost && r.quote_count > 0) return <span className="text-teal-700">✓ 已報價</span>;
  return <span className="text-slate-400">✓ 待報價</span>;
}

/** 還沒有正式報價單、也還沒成交／取消的列，可以直接做報價單 */
const canQuote = (r: QuickRow) => !r.quotation_id && ['pending_cost', 'costed', 'quoted', 'awaiting_customer'].includes(r.status);

function sellCell(r: QuickRow) {
  if (r.quote_total != null) {
    return <Link href={`/quotations/${r.quotation_id}`} className="font-medium text-blue-700 hover:underline" title={`正式報價單 ${r.quotation_no}`}>{fmtMoney(r.quote_total, r.quote_currency)}</Link>;
  }
  if (r.sell_price != null) return <span className="font-medium">{fmtMoney(r.sell_price, r.sell_currency)}</span>;
  return null;
}

export function QuickSheet({ title, rows, suppliers, defaultSupplierId, showCost, transportModes, rates, customers, products, canAdd }: {
  title: string;
  rows: QuickRow[];
  suppliers: QuickSupplier[];
  defaultSupplierId: string | null;
  showCost: boolean;
  transportModes: string[];
  rates: Record<string, string | null>;
  customers: { id: string; name: string }[];
  products: string[];
  canAdd: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<QuickRow | null>(null);
  const narrow = useNarrow();
  const cols = 10;
  const editor = (r: QuickRow | null) => (
    <RowEditor
      key={r?.id ?? 'new'}
      row={r}
      suppliers={suppliers}
      defaultSupplierId={defaultSupplierId}
      showCost={showCost}
      transportModes={transportModes}
      rates={rates}
      customers={customers}
      products={products}
      onDone={() => setEditing(null)}
      onPreview={r ? () => setPreviewing(r) : undefined}
    />
  );
  const previewLabel = (r: QuickRow) => (r.quotation_id ? `預覽報價單 ${r.quotation_no}` : '預覽報價單（草稿）');
  return (
    <div>
      {canAdd && editing !== 'new' && (
        <div className="mb-3">
          <Button onClick={() => setEditing('new')}><Plus size={16} />新增一列</Button>
        </div>
      )}
      {editing === 'new' && <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/40 p-3">{editor(null)}</div>}
      {narrow ? (
        <div className="space-y-2">
          <div className="rounded-md bg-navy-900 px-3 py-2 text-center text-sm font-semibold text-white">{title}</div>
          {rows.length === 0 && <div className="rounded-md border border-slate-200 bg-white px-3 py-8 text-center text-sm text-slate-400">這個月還沒有資料，按「新增一列」開始記</div>}
          {rows.map((r) => (
            <div key={r.id} className={cn('rounded-lg border bg-white shadow-sm', editing === r.id ? 'border-blue-300' : 'border-slate-200')}>
              <button type="button" onClick={() => setEditing(editing === r.id ? null : r.id)} className="block w-full px-3 py-2.5 text-left text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{r.customer_name}<span className="mx-1 text-slate-300">｜</span>{r.product_name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{r.inquiry_no}{!defaultSupplierId && (r.cost_supplier_name || r.supplier_name) ? `・${r.cost_supplier_name || r.supplier_name}` : ''}</div>
                  </div>
                  <div className="shrink-0 text-right">{sellCell(r) ?? <span className="text-xs text-slate-400">未填賣價</span>}</div>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-x-2 gap-y-1 text-xs text-slate-600">
                  <span><span className="text-slate-400">詢價 </span>{md(r.inquiry_date)}</span>
                  <span><span className="text-slate-400">提貨 </span>{md(r.pickup_date) || '—'}</span>
                  <span><span className="text-slate-400">ETA </span>{md(r.eta_date) || '—'}</span>
                  <span className="col-span-2">{cargoText(r) || '—'}{r.pieces ? `（${r.pieces} 件）` : ''}</span>
                  <span><span className="text-slate-400">{r.direction === 'import' ? '進口 ' : '出口 '}</span>{costCell(r, r.direction, showCost)}</span>
                </div>
              </button>
              {editing !== r.id && (
                <div className="flex justify-end border-t border-slate-100 px-2 py-1">
                  <button type="button" onClick={() => setPreviewing(r)} aria-label={`預覽 ${r.customer_name} ${r.product_name}`}
                    className="inline-flex h-7 items-center gap-1 rounded px-2 text-xs text-blue-700 hover:bg-blue-50"><Eye size={14} aria-hidden />{r.quotation_id ? '預覽報價單' : '預覽（草稿）'}</button>
                </div>
              )}
              {editing === r.id && <div className="border-t border-blue-200 bg-blue-50/40 p-3">{editor(r)}</div>}
            </div>
          ))}
        </div>
      ) : (
      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white shadow-sm">
        <table className="w-full min-w-[960px] border-collapse text-sm">
          <thead>
            <tr><th colSpan={cols} className="border-b border-slate-300 bg-slate-50 py-2 text-center text-base font-semibold tracking-wide text-slate-800">{title}</th></tr>
            <tr className="bg-navy-900 text-left text-[13px] text-white">
              {['客戶', '品名', '詢價時間', '提貨時間', '貨重 / 材積', '進口', '出口', 'ETA', '賣價', ''].map((h, i) => (
                <th key={i} className={cn('whitespace-nowrap border-r border-white/10 px-3 py-2 font-medium last:border-r-0', i >= 5 && i <= 6 && 'text-center', i === 8 && 'text-right')}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={cols} className="px-3 py-10 text-center text-slate-400">這個月還沒有資料，按「新增一列」開始記</td></tr>
            )}
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr
                  onClick={() => setEditing(editing === r.id ? null : r.id)}
                  className={cn('cursor-pointer border-b border-slate-200 align-top hover:bg-blue-50/50', editing === r.id && 'bg-blue-50', ['lost', 'cancelled'].includes(r.status) && 'text-slate-400')}
                >
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 font-medium">{r.customer_name}</td>
                  <td className="border-r border-slate-100 px-3 py-2">
                    <div>{r.product_name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-400">
                      <span>{r.inquiry_no}</span>
                      {r.status !== 'pending_cost' && r.status !== 'costed' && <Badge tone={INQUIRY_STATUS[r.status]?.tone}>{INQUIRY_STATUS[r.status]?.label}</Badge>}
                      {!defaultSupplierId && (r.cost_supplier_name || r.supplier_name) && <Badge tone="blue">{r.cost_supplier_name || r.supplier_name}</Badge>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">{md(r.inquiry_date)}</td>
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">{md(r.pickup_date)}</td>
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">
                    {cargoText(r)}
                    {r.pieces ? <span className="ml-1 text-xs text-slate-400">（{r.pieces} 件）</span> : null}
                  </td>
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 text-center">{costCell(r, 'import', showCost)}</td>
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 text-center">{costCell(r, 'export', showCost)}</td>
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2">{md(r.eta_date)}</td>
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 text-right">{sellCell(r)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                    <button type="button" aria-label={`預覽 ${r.customer_name} ${r.product_name}`} title={previewLabel(r)} onClick={() => setPreviewing(r)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><Eye size={15} /></button>
                    <button type="button" aria-label="編輯這一列" title="編輯" onClick={() => setEditing(editing === r.id ? null : r.id)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><Pencil size={15} /></button>
                    {canQuote(r) && <Link aria-label="做報價單" title="做正式報價單（帶入這列的賣價）" href={`/quotations/new?inquiry=${r.id}`} className="inline-block rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><FileText size={15} /></Link>}
                    <Link aria-label="開啟詳細頁" title="詳細頁（比價、報價單、成交）" href={`/inquiries/${r.id}`} className="inline-block rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"><ExternalLink size={15} /></Link>
                  </td>
                </tr>
                {editing === r.id && (
                  <tr className="border-b border-blue-200 bg-blue-50/40"><td colSpan={cols} className="p-3">{editor(r)}</td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {previewing && (
        <QuickRowPreview inquiryId={previewing.id} open onClose={() => setPreviewing(null)}
          title={`${previewing.customer_name}｜${previewing.product_name}　${previewing.quotation_id ? '報價單預覽' : '報價單預覽（草稿）'}`} />
      )}
    </div>
  );
}

function RowEditor({ row, suppliers, defaultSupplierId, showCost, transportModes, rates, customers, products, onDone, onPreview }: {
  row: QuickRow | null;
  suppliers: QuickSupplier[];
  defaultSupplierId: string | null;
  showCost: boolean;
  transportModes: string[];
  rates: Record<string, string | null>;
  customers: { id: string; name: string }[];
  products: string[];
  onDone: () => void;
  onPreview?: () => void;
}) {
  const today = todayTaipei();
  const [f, setF] = useState({
    customer_name: row?.customer_name ?? '',
    product_name: row?.product_name ?? '',
    inquiry_date: row?.inquiry_date ?? today,
    pickup_date: row?.pickup_date ?? '',
    eta_date: row?.eta_date ?? '',
    direction: row?.direction ?? 'import',
    supplier_id: row?.supplier_id ?? row?.cost_supplier_id ?? defaultSupplierId ?? '',
    bulk_pieces: row?.bulk_pieces != null ? String(row.bulk_pieces) : '',
    bulk_weight_kg: row?.bulk_weight_kg != null ? trim(row.bulk_weight_kg, 3).replace(/,/g, '') : '',
    bulk_cbm: row?.bulk_cbm != null ? trim(row.bulk_cbm, 6).replace(/,/g, '') : '',
    cost: row?.cost_total != null ? String(Number(row.cost_total)) : '',
    cost_currency: row?.cost_currency ?? 'TWD',
    cost_rate: '',
    sell_price: row?.sell_price != null ? String(Number(row.sell_price)) : '',
    sell_currency: row?.sell_currency ?? 'TWD',
    transport_mode: row?.transport_mode ?? transportModes[0] ?? '海運',
    source: row?.source ?? 'line',
    notes: row?.notes ?? '',
  });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const { pending, error, run } = useAction();
  const hasItems = (row?.item_count ?? 0) > 0;
  const core = suppliers.filter((s) => s.is_core);
  const others = suppliers.filter((s) => !s.is_core);
  const recentCustomers = customers.slice(0, 6).map((c) => c.name);
  const rate = f.cost_rate || (f.cost_currency !== 'TWD' ? rates[f.cost_currency] ?? '' : '1');

  const submit = () => {
    const match = customers.find((c) => c.name.trim().toLowerCase() === f.customer_name.trim().toLowerCase());
    run(() => saveQuickRow(row?.id ?? null, {
      ...f,
      customer_id: match?.id ?? null,
      customer_name: f.customer_name.trim(),
      cost: showCost ? f.cost : '',
      cost_rate: f.cost_currency === 'TWD' ? '1' : rate,
    }), { onOk: onDone });
  };

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="客戶" required>
          <Input list="quick-customers" value={f.customer_name} onChange={(e) => set('customer_name', e.target.value)} placeholder="輸入或點下面的客戶" autoFocus={!row} />
          <datalist id="quick-customers">{customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
          <Chips items={recentCustomers} onPick={(v) => set('customer_name', v)} active={f.customer_name} />
        </Field>
        <Field label="品名" required>
          <Input list="quick-products" value={f.product_name} onChange={(e) => set('product_name', e.target.value)} placeholder="例如：五金零件" />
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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="貨重 / 材積" hint={hasItems ? '這筆有逐件尺寸明細，要改請到詳細頁' : '不用填尺寸，直接填整批'}>
          {hasItems ? (
            <div className="flex h-9 items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 text-sm text-slate-600">{row ? cargoText(row) || '—' : ''}{row?.pieces ? `（${row.pieces} 件）` : ''}</div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {([['bulk_weight_kg', '貨重 KG', 'KG', 'decimal'], ['bulk_cbm', '材積 CBM', 'CBM', 'decimal'], ['bulk_pieces', '件數', '件', 'numeric']] as const).map(([k, label, unit, mode]) => (
                <div key={k} className="relative">
                  <Input inputMode={mode} aria-label={label} className="pr-10" value={f[k]} onChange={(e) => set(k, e.target.value)} />
                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">{unit}</span>
                </div>
              ))}
            </div>
          )}
        </Field>
        <Field label="進口 / 出口" required>
          <Segmented name="進口／出口" value={f.direction} onChange={(v) => set('direction', v)} options={[['import', '進口'], ['export', '出口']]} />
        </Field>
        <Field label="廠商">
          <Segmented name="廠商" allowEmpty value={core.some((s) => s.id === f.supplier_id) ? f.supplier_id : ''} onChange={(v) => set('supplier_id', v)}
            options={core.map((s) => [s.id, s.name] as [string, string])} />
          {others.length > 0 && (
            <select aria-label="其他廠商" className="mt-1.5 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" value={others.some((s) => s.id === f.supplier_id) ? f.supplier_id : ''} onChange={(e) => set('supplier_id', e.target.value)}>
              <option value="">其他廠商…</option>
              {others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </Field>
        <Field label="ETA">
          <DateQuick ariaLabel="ETA" value={f.eta_date} onChange={(v) => set('eta_date', v)} base={f.pickup_date || today} quick={[['+3 天', 3], ['+5 天', 5], ['+7 天', 7]]} clear />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {showCost && (
          <Field label={`成本（${f.direction === 'import' ? '進口' : '出口'}，廠商報的整筆金額）`} hint="只有可看成本的人看得到；改金額會另存新版本">
            <Input inputMode="decimal" aria-label="成本" placeholder="例如 1500" value={f.cost} onChange={(e) => set('cost', e.target.value)} />
            <div className="mt-1.5"><Segmented name="成本幣別" size="sm" value={f.cost_currency} onChange={(v) => set('cost_currency', v)} options={[['TWD', '台幣 TWD'], ['CNY', '人民幣 CNY'], ['USD', '美元 USD']]} /></div>
            {f.cost_currency !== 'TWD' && (
              <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
                匯率 1 {f.cost_currency} =
                <Input inputMode="decimal" aria-label="匯率" className="h-7 w-24" value={rate} onChange={(e) => set('cost_rate', e.target.value)} /> TWD
              </div>
            )}
          </Field>
        )}
        <Field label="賣價" hint={row?.quote_total != null ? `已有正式報價單 ${row.quotation_no}，表上顯示報價單金額` : '給客戶的價格（之後可再做正式報價單）'}>
          <Input inputMode="decimal" aria-label="賣價" placeholder="例如 2500" value={f.sell_price} onChange={(e) => set('sell_price', e.target.value)} />
          <div className="mt-1.5"><Segmented name="賣價幣別" size="sm" value={f.sell_currency} onChange={(v) => set('sell_currency', v)} options={[['TWD', '台幣 TWD'], ['CNY', '人民幣 CNY'], ['USD', '美元 USD']]} /></div>
        </Field>
        <details className="sm:col-span-2" open={!!row?.notes}>
          <summary className="cursor-pointer text-sm text-slate-500">更多（運輸方式、來源、備註）</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <Field label="運輸方式"><Segmented name="運輸方式" value={f.transport_mode} onChange={(v) => set('transport_mode', v)} options={transportModes.map((m) => [m, m] as [string, string])} /></Field>
            <Field label="詢價來源"><Segmented name="詢價來源" value={f.source} onChange={(v) => set('source', v)} options={[['line', 'LINE'], ['teams', 'Teams'], ['phone', '電話'], ['other', '其他']]} /></Field>
            <Field label="備註" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
          </div>
        </details>
      </div>

      <ErrorText error={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '儲存'}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>取消</Button>
        {row && onPreview && <Button type="button" variant="secondary" onClick={onPreview}><Eye size={15} />預覽報價單</Button>}
        {row && canQuote(row) && <Link href={`/quotations/new?inquiry=${row.id}`} className="ml-auto text-sm font-medium text-blue-700 hover:underline">做正式報價單 →</Link>}
        {row && <Link href={`/inquiries/${row.id}`} className={cn('text-sm text-blue-700 hover:underline', !canQuote(row) && 'ml-auto')}>開啟詳細頁（貨物照片、比價）→</Link>}
      </div>
      {!row && <p className="text-xs text-slate-400">只有客戶、品名必填，其他可以之後再補。存檔後會自動產生詢價編號，跟「詢價管理」是同一筆資料。</p>}
    </form>
  );
}
