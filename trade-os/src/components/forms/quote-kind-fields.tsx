'use client';

/** 報價單畫面：散貨／整櫃的海運資料、整櫃各櫃型運費、費率表（LOCAL CHARGE）、常用條款——都是按鈕＋可以自己改的欄位 */
import { useState } from 'react';
import { Check, Minus, Plus, Save, Trash2, X } from 'lucide-react';
import { Button, Field, Input, cn } from '@/components/ui';
import { Segmented } from '@/components/quick';
import { starLines } from '@/lib/quote-style';
import {
  CARRIERS, CHARGE_TITLES, COMMON_TERMS, CONTAINER_TYPES, CUTOFF_DAYS, KIND_LABELS, MORE_CONTAINER_TYPES, RATE_CURRENCIES, RATE_CUR_LABEL,
  RATE_NAMES, RATE_UNITS, TRANSIT_DAYS, rateLine, rateText, type Container, type FreightDetail, type KindTemplate, type QuoteKind, type RateLine,
} from '@/lib/quote-kind';

export type RateLineForm = RateLine & { _k: number; _more?: boolean; _note?: boolean };
let seq = 0;
export const withKeys = (lines: RateLine[]): RateLineForm[] => lines.map((l) => ({ ...l, _k: ++seq }));
/** 送出前：拿掉畫面用的欄位，整行都空白的不送 */
export const cleanLines = (lines: RateLineForm[]): RateLine[] => lines
  .map(({ _k, _more, _note, ...l }) => ({ ...l, name: l.name.trim(), unit: l.unit.trim(), unit2: l.unit2.trim(), note: l.note.trim() }))
  .filter((l) => l.name || l.price || l.price2 || l.note || l.at_cost);

const chip = (active: boolean, small = false) => cn('inline-flex items-center gap-1 rounded-full border transition-colors',
  small ? 'h-6 px-2 text-[11px]' : 'h-7 px-2.5 text-xs',
  active ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50');

function PickChips({ items, value, onPick, label }: { items: string[]; value: string; onPick: (v: string) => void; label: string }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label={label}>
      {items.map((x) => (
        <button key={x} type="button" aria-pressed={value === x} onClick={() => onPick(value === x ? '' : x)} className={chip(value === x, true)}>{x}</button>
      ))}
    </div>
  );
}

/** 散貨、整櫃：船公司、結關日、航程、Remark（報價單表格上的欄位） */
export function SeaDetailFields({ value, onChange }: { value: FreightDetail; onChange: (v: FreightDetail) => void }) {
  const set = (k: keyof FreightDetail) => (x: string) => onChange({ ...value, [k]: x });
  return (
    <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
      <Field label="船公司">
        <Input aria-label="船公司" value={value.carrier} maxLength={60} placeholder="例如：長榮" onChange={(e) => set('carrier')(e.target.value)} />
        <PickChips label="常用船公司" items={CARRIERS} value={value.carrier} onPick={set('carrier')} />
      </Field>
      <Field label="結關日">
        <Input aria-label="結關日" value={value.cutoff} maxLength={20} placeholder="例如：週五" onChange={(e) => set('cutoff')(e.target.value)} />
        <PickChips label="結關日（星期）" items={CUTOFF_DAYS.map((d) => `週${d}`)} value={value.cutoff} onPick={set('cutoff')} />
      </Field>
      <Field label="航程">
        <Input aria-label="航程" value={value.transit} maxLength={30} placeholder="例如：9 天" onChange={(e) => set('transit')(e.target.value)} />
        <PickChips label="航程天數" items={TRANSIT_DAYS} value={value.transit} onPick={set('transit')} />
      </Field>
      <Field label="Remark">
        <Input aria-label="Remark" value={value.remark} maxLength={200} placeholder="例如：直航" onChange={(e) => set('remark')(e.target.value)} />
        <PickChips label="常用 Remark" items={['直航', '轉運', '含 THC', '不含 THC']} value={value.remark} onPick={set('remark')} />
      </Field>
    </div>
  );
}

/** 整櫃：每種櫃型一個價格；櫃數可以不填（只報費率），填了才算進總金額 */
export function ContainerRates({ containers, onChange, currency }: { containers: Container[]; onChange: (c: Container[]) => void; currency: string }) {
  const setRow = (i: number, patch: Partial<Container>) => onChange(containers.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const step = (i: number, by: number) => setRow(i, { qty: String(Math.max(0, Math.min(999, (Number(containers[i].qty) || 0) + by))) });
  const missing = [...CONTAINER_TYPES, ...MORE_CONTAINER_TYPES].filter((t) => !containers.some((c) => c.type === t));
  return (
    <div className="space-y-2 sm:col-span-2">
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1.5 text-sm">
        <span className="text-xs text-slate-500">櫃型</span><span className="text-xs text-slate-500">海運費（{currency}／櫃）</span>
        <span className="text-xs text-slate-500">櫃數（選填）</span><span />
        {containers.map((c, i) => (
          <div key={c.type} className="contents">
            <span className="font-semibold">{c.type}</span>
            <Input aria-label={`${c.type} 海運費`} inputMode="decimal" className="text-right" value={c.price} placeholder="不報就空白" onChange={(e) => setRow(i, { price: e.target.value })} />
            <span className="inline-flex items-center gap-1">
              <button type="button" aria-label={`${c.type} 少一櫃`} onClick={() => step(i, -1)} className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50"><Minus size={14} /></button>
              <span className="w-12"><Input aria-label={`${c.type} 櫃數`} inputMode="numeric" className="h-8 text-center" value={c.qty} placeholder="—" onChange={(e) => setRow(i, { qty: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></span>
              <button type="button" aria-label={`${c.type} 多一櫃`} onClick={() => step(i, 1)} className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50"><Plus size={14} /></button>
            </span>
            <button type="button" aria-label={`拿掉 ${c.type}`} onClick={() => onChange(containers.filter((_, j) => j !== i))} className="rounded px-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"><X size={14} /></button>
          </div>
        ))}
      </div>
      {missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-slate-400">加櫃型：</span>
          {missing.map((t) => <button key={t} type="button" onClick={() => onChange([...containers, { type: t, price: '', qty: '' }])} className={chip(false, true)}><Plus size={11} />{t}</button>)}
        </div>
      )}
      <p className="text-[11px] text-slate-400">只填價格＝費率報價（報價單只列每種櫃型的價格）；填了櫃數才會算出總金額，成交後用這個金額。</p>
    </div>
  );
}

/** 費率表（LOCAL CHARGE）：名稱按鈕點一下加入，金額、單位、幣別都可以改 */
export function RateCard({
  kind, title, lines, onTitle, onLines, templates, rateLast, canSaveTemplate, onSaveTemplate, saving, saved,
}: {
  kind: QuoteKind; title: string; lines: RateLineForm[]; onTitle: (t: string) => void; onLines: (l: RateLineForm[]) => void;
  templates: Record<'lcl' | 'fcl', KindTemplate>; rateLast: Record<string, RateLine>;
  canSaveTemplate?: boolean; onSaveTemplate?: (kind: 'lcl' | 'fcl') => void; saving?: boolean;
  /** 剛存成這個類型的範本 */
  saved?: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const tplLine = (name: string): RateLine => rateLast[name]
    ?? (kind !== 'mini' ? templates[kind].lines.find((l) => l.name === name) : undefined)
    ?? templates.lcl.lines.find((l) => l.name === name) ?? templates.fcl.lines.find((l) => l.name === name)
    ?? rateLine(name);
  const has = (name: string) => lines.some((l) => l.name.trim() === name);
  const toggle = (name: string) => {
    if (has(name)) { onLines(lines.filter((l) => l.name.trim() !== name)); return; }
    const [l] = withKeys([tplLine(name)]);
    onLines([...lines, l]);
    setActive(l._k);
  };
  const names = [...new Set([...(kind !== 'mini' ? templates[kind].lines.map((l) => l.name) : []), ...RATE_NAMES, ...Object.keys(rateLast)])].slice(0, 24);
  const apply = (k: 'lcl' | 'fcl') => { onLines(withKeys(templates[k].lines)); onTitle(templates[k].title); setActive(null); };
  const setLine = (k: number, patch: Partial<RateLineForm>) => onLines(lines.map((l) => (l._k === k ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-3">
      <Field label="標題（印在報價單上）">
        <Input aria-label="費率表標題" value={title} maxLength={60} placeholder="LOCAL CHARGE" onChange={(e) => onTitle(e.target.value)} />
        <PickChips label="常用標題" items={CHARGE_TITLES} value={title} onPick={(t) => onTitle(t || 'LOCAL CHARGE')} />
      </Field>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-slate-500">一鍵帶入：</span>
        <button type="button" onClick={() => apply('lcl')} className={chip(false)}>散貨範本（{templates.lcl.lines.length} 項）</button>
        <button type="button" onClick={() => apply('fcl')} className={chip(false)}>整櫃範本（{templates.fcl.lines.length} 項）</button>
        {lines.length > 0 && <button type="button" onClick={() => onLines([])} className="h-7 rounded-full px-2 text-xs text-slate-500 underline hover:text-red-600">全部清掉</button>}
      </div>
      <div>
        <div className="mb-1 text-xs text-slate-500">點名稱加入、再點一次拿掉（會帶入上次的價格）</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="費用名稱按鈕">
          {names.map((n) => (
            <button key={n} type="button" aria-pressed={has(n)} onClick={() => toggle(n)} className={chip(has(n))}>
              {has(n) ? <Check size={13} aria-hidden /> : <Plus size={13} aria-hidden />}{n}
            </button>
          ))}
        </div>
      </div>
      {lines.length > 0 && (
        <div className="space-y-2">
          {lines.map((l, i) => (
            <RateLineRow key={l._k} line={l} index={i} active={active === l._k} onFocus={() => setActive(l._k)}
              onChange={(p) => setLine(l._k, p)} onRemove={() => onLines(lines.filter((x) => x._k !== l._k))} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => { const [l] = withKeys([rateLine('')]); onLines([...lines, l]); setActive(l._k); }}><Plus size={14} />自己填一項</Button>
        {canSaveTemplate && kind !== 'mini' && onSaveTemplate && (
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => onSaveTemplate(kind)}>
            <Save size={14} />{saving ? '儲存中…' : `把這些費用存成${KIND_LABELS[kind]}範本`}
          </Button>
        )}
        {saved && kind !== 'mini' && <span role="status" className="text-xs text-teal-700">已存成{KIND_LABELS[kind]}範本，之後切到{KIND_LABELS[kind]}就帶入這些費用</span>}
      </div>
      <p className="text-[11px] text-slate-400">費率表依實際數量收，印在報價單「備註說明」，不算進總金額；要算進總金額的費用加在「加收費用」。</p>
    </div>
  );
}

function RateLineRow({ line, index, active, onFocus, onChange, onRemove }: {
  line: RateLineForm; index: number; active: boolean; onFocus: () => void; onChange: (p: Partial<RateLineForm>) => void; onRemove: () => void;
}) {
  const [unitTarget, setUnitTarget] = useState<'unit' | 'unit2'>('unit');
  const cur = RATE_CUR_LABEL[line.currency];
  const more = line._more || !!line.price2 || !!line.unit2;
  const note = line._note || !!line.note;
  return (
    // 按鈕（At cost、刪除…）要等「點完」才展開這一列：按下去就展開的話，上一列收起來、這一列往上跳，會點不到
    <div role="group" aria-label={`費用 ${index + 1}${line.name ? `：${line.name}` : ''}`} onFocusCapture={(e) => { if ((e.target as HTMLElement).matches('input, textarea')) onFocus(); }} onClick={onFocus}
      className={cn('rounded-md border p-2', active ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 bg-white')}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-5 text-right text-xs text-slate-400">{index + 1}.</span>
        <span className="w-28 shrink-0"><Input aria-label="費用名稱" className="h-8" value={line.name} maxLength={60} placeholder="名稱" onChange={(e) => onChange({ name: e.target.value })} /></span>
        <span className="inline-flex items-center gap-1">
          <span className="w-8 text-right text-xs font-medium text-slate-500">{cur}</span>
          <span className="w-24"><Input aria-label="費用金額" inputMode="decimal" className="h-8 text-right" value={line.at_cost ? '' : line.price} disabled={line.at_cost}
            placeholder={line.at_cost ? 'At cost' : '金額'} onChange={(e) => onChange({ price: e.target.value })} /></span>
          <span className="text-slate-400">/</span>
          <span className="w-20"><Input aria-label="計費單位" className="h-8" value={line.unit} maxLength={20} placeholder="單位" disabled={line.at_cost}
            onFocus={() => setUnitTarget('unit')} onChange={(e) => onChange({ unit: e.target.value })} /></span>
        </span>
        <button type="button" aria-pressed={line.at_cost} onClick={() => onChange({ at_cost: !line.at_cost })} className={chip(line.at_cost, true)}>At cost</button>
        <button type="button" aria-label={`刪除 ${line.name || '這一項'}`} onClick={(e) => { e.stopPropagation(); onRemove(); }}
          className="ml-auto rounded px-1.5 py-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15} /></button>
      </div>
      {more && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-6">
          <span className="text-xs text-slate-500">第二個價格</span>
          <span className="w-8 text-right text-xs font-medium text-slate-500">{cur}</span>
          <span className="w-24"><Input aria-label="第二個價格" inputMode="decimal" className="h-8 text-right" value={line.price2} onChange={(e) => onChange({ price2: e.target.value })} /></span>
          <span className="text-slate-400">/</span>
          <span className="w-20"><Input aria-label="第二個單位" className="h-8" value={line.unit2} maxLength={20} placeholder="HQ" onFocus={() => setUnitTarget('unit2')} onChange={(e) => onChange({ unit2: e.target.value })} /></span>
          <button type="button" aria-label="拿掉第二個價格" onClick={() => { onChange({ price2: '', unit2: '', _more: false }); setUnitTarget('unit'); }} className="rounded px-1 text-slate-400 hover:text-red-600"><X size={14} /></button>
        </div>
      )}
      {note && (
        <div className="mt-1.5 flex items-center gap-1.5 pl-6">
          <span className="shrink-0 text-xs text-slate-500">說明</span>
          <Input aria-label="費用說明" className="h-8" value={line.note} maxLength={120} placeholder="例如：每多一櫃 NT$600/櫃、基本費 NT$400" onChange={(e) => onChange({ note: e.target.value })} />
          <button type="button" aria-label="拿掉說明" onClick={() => onChange({ note: '', _note: false })} className="rounded px-1 text-slate-400 hover:text-red-600"><X size={14} /></button>
        </div>
      )}
      {active && (
        <div className="mt-2 flex flex-wrap items-center gap-1 pl-6">
          <Segmented name="費用幣別" size="sm" options={RATE_CURRENCIES} value={line.currency} onChange={(x) => onChange({ currency: x as RateLine['currency'] })} />
          <span className="mx-1 text-[11px] text-slate-400">{unitTarget === 'unit2' ? '第二個單位' : '單位'}：</span>
          {RATE_UNITS.map((u) => {
            const on = (unitTarget === 'unit2' ? line.unit2 : line.unit) === u;
            return <button key={u} type="button" aria-pressed={on} onClick={() => onChange(unitTarget === 'unit2' ? { unit2: u } : { unit: u, at_cost: false })} className={chip(on, true)}>{u}</button>;
          })}
          {!more && <button type="button" onClick={() => { onChange({ _more: true }); setUnitTarget('unit2'); }} className={cn(chip(false, true), 'border-dashed')}><Plus size={11} />第二個價格</button>}
          {!note && <button type="button" onClick={() => onChange({ _note: true })} className={cn(chip(false, true), 'border-dashed')}><Plus size={11} />說明</button>}
        </div>
      )}
      {(line.name || line.price || line.at_cost) && <div className="mt-1 pl-6 text-[11px] text-slate-400">報價單上：{index + 1}.{line.name || '（名稱）'}：{rateText(line) || '—'}</div>}
    </div>
  );
}

/** 常用條款：點一下加進「報價條款」、再點一次拿掉 */
export function TermChips({ terms, onChange }: { terms: string; onChange: (t: string) => void }) {
  const lines = starLines(terms);
  const has = (t: string) => lines.includes(t);
  const toggle = (t: string) => {
    if (has(t)) onChange(terms.split('\n').filter((l) => starLines(l)[0] !== t).join('\n'));
    else onChange(terms.trim() ? `${terms.replace(/\s+$/, '')}\n${t}` : t);
  };
  return (
    <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label="常用條款">
      {COMMON_TERMS.map((t) => (
        <button key={t} type="button" aria-pressed={has(t)} onClick={() => toggle(t)} className={cn(chip(has(t), true), 'h-auto min-h-6 py-0.5 text-left')}>
          {has(t) ? <Check size={11} aria-hidden /> : <Plus size={11} aria-hidden />}{t}
        </button>
      ))}
    </div>
  );
}
