'use client';

import Link from 'next/link';
import { useState } from 'react';
import { saveCalendarEvent, toggleEventDone } from '@/actions/calendar';
import { softDelete } from '@/actions/master';
import { CUSTOM_EVENT_TYPES, EVENT_TYPES, RECURRENCE } from '@/lib/constants';
import { Button, Field, Input, Textarea, cn } from './ui';
import { ErrorText, Modal, useAction } from './client';
import { DateQuick, Segmented, todayTaipei } from './quick';

export interface ChipEvent {
  key: string; date: string; type: string; title: string; sub?: string; href?: string; time?: string | null; done?: boolean;
  custom?: { id: string; recurrence: string; is_done: boolean; notes: string | null; event_date: string; recurrence_until: string | null; remind_days: number[]; event_type: string; title: string; event_time: string | null };
}

const REMIND = [0, 1, 3, 7];

function EventForm({ initial, id, onDone }: { initial: any; id: string | null; onDone: () => void }) {
  const { pending, error, run } = useAction();
  const [f, setF] = useState(initial);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveCalendarEvent(id, f), { onOk: onDone }); }}>
      <Field label="標題" required>
        <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} autoFocus />
        <div className="mt-1.5 flex flex-wrap gap-1">{['跟客戶確認報價', '催收款項', '跟廠商對帳', '準備出貨文件', '確認到貨'].map((x) => (
          <button key={x} type="button" onClick={() => setF({ ...f, title: x })} className="h-6 rounded-full border border-slate-200 bg-slate-50 px-2 text-xs text-slate-600 hover:bg-teal-50">{x}</button>
        ))}</div>
      </Field>
      <Field label="類型"><Segmented name="類型" size="sm" options={Object.entries(CUSTOM_EVENT_TYPES).map(([k, v]) => [k, v.label])} value={f.event_type} onChange={(v) => setF({ ...f, event_type: v })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="日期" required><DateQuick ariaLabel="日期" value={f.event_date} onChange={(v) => setF({ ...f, event_date: v })} quick={[['今天', 0], ['明天', 1], ['+3天', 3], ['+7天', 7]]} /></Field>
        <Field label="時間（可空白）">
          <Input type="time" value={f.event_time} onChange={(e) => setF({ ...f, event_time: e.target.value })} />
          <div className="mt-1.5 flex flex-wrap gap-1">{['09:00', '10:00', '14:00', '16:00'].map((x) => (
            <button key={x} type="button" onClick={() => setF({ ...f, event_time: x })} className={cn('h-6 rounded-full border px-2 text-xs', f.event_time === x ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-slate-50 text-slate-600')}>{x}</button>
          ))}</div>
        </Field>
      </div>
      <Field label="重複"><Segmented name="重複" size="sm" options={Object.entries(RECURRENCE)} value={f.recurrence} onChange={(v) => setF({ ...f, recurrence: v })} /></Field>
      {f.recurrence !== 'none' && <Field label="重複到（可空白＝一直重複）"><DateQuick ariaLabel="重複結束日" value={f.recurrence_until} base={f.event_date} onChange={(v) => setF({ ...f, recurrence_until: v })} quick={[['3個月', 90], ['半年', 182], ['1年', 365]]} clear /></Field>}
      <Field label="Email 提醒（可多選）">
        <div className="flex flex-wrap gap-1">
          {REMIND.map((d) => {
            const on = f.remind_days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => setF({ ...f, remind_days: on ? f.remind_days.filter((x: number) => x !== d) : [...f.remind_days, d] })}
                className={cn('h-8 rounded-md border px-3 text-sm', on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-blue-50')}>
                {d === 0 ? '當天' : `前 ${d} 天`}
              </button>
            );
          })}
        </div>
      </Field>
      <Field label="備註"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <ErrorText error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>取消</Button>
        <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '儲存'}</Button>
      </div>
    </form>
  );
}

export function NewEventButton({ date, label = '＋ 新增待辦', size = 'md' }: { date?: string; label?: string; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size={size} onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="新增行事曆事件">
        {open && <EventForm id={null} onDone={() => setOpen(false)} initial={{ title: '', event_type: 'todo', event_date: date || todayTaipei(), event_time: '', recurrence: 'none', recurrence_until: '', remind_days: [0], notes: '' }} />}
      </Modal>
    </>
  );
}

/** 行事曆上的事件：系統事件點了直接跳到相關資料；自訂事件點了可編輯、完成、刪除 */
export function EventChip({ e, compact }: { e: ChipEvent; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const t = EVENT_TYPES[e.type] ?? EVENT_TYPES.todo;
  const cls = cn('block w-full truncate rounded border px-1.5 text-left', compact ? 'py-0 text-[11px] leading-5' : 'py-1 text-xs', t.color, e.done && 'line-through opacity-60');
  const label = <>{e.time && <span className="mr-1 font-medium">{e.time}</span>}{e.title}{!compact && e.sub && <span className="block truncate text-[11px] opacity-80">{e.sub}</span>}</>;
  if (!e.custom) return <Link href={e.href ?? '#'} className={cls} title={`${e.title}${e.sub ? `\n${e.sub}` : ''}`}>{label}</Link>;
  const c = e.custom;
  return (
    <>
      <button type="button" className={cls} onClick={() => setOpen(true)} title={e.title}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="行事曆事件">
        {open && (
          <div className="space-y-4">
            {c.recurrence === 'none' && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant={c.is_done ? 'secondary' : 'teal'} disabled={pending} onClick={() => run(() => toggleEventDone(c.id, !c.is_done), { onOk: () => setOpen(false) })}>{c.is_done ? '標記未完成' : '✓ 標記完成'}</Button>
                <Button variant="dangerOutline" disabled={pending} onClick={() => { if (window.confirm('刪除這個事件？（可在資源回收筒復原）')) run(() => softDelete('calendar_event', c.id), { onOk: () => setOpen(false) }); }}>刪除</Button>
              </div>
            )}
            {c.recurrence !== 'none' && (
              <div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-sm">
                <span>重複事件（{RECURRENCE[c.recurrence]}），修改會套用到全部日期</span>
                <Button variant="dangerOutline" size="sm" disabled={pending} onClick={() => { if (window.confirm('刪除整個重複事件？')) run(() => softDelete('calendar_event', c.id), { onOk: () => setOpen(false) }); }}>刪除</Button>
              </div>
            )}
            <ErrorText error={error} />
            <EventForm id={c.id} onDone={() => setOpen(false)} initial={{
              title: c.title, event_type: c.event_type, event_date: c.event_date, event_time: c.event_time ?? '', recurrence: c.recurrence,
              recurrence_until: c.recurrence_until ?? '', remind_days: c.remind_days ?? [], notes: c.notes ?? '',
            }} />
          </div>
        )}
      </Modal>
    </>
  );
}
