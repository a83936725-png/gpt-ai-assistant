'use server';

import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser } from '@/lib/auth';
import { CUSTOM_EVENT_TYPES, RECURRENCE } from '@/lib/constants';
import { UserError } from '@/lib/errors';
import { changed } from '@/lib/diff';
import { parse, z, reqText, optText, reqDate, optDate, oneOf } from '@/lib/validate';

const schema = z.object({
  title: reqText('標題', 200),
  event_type: oneOf('事件類型', Object.keys(CUSTOM_EVENT_TYPES) as [string, ...string[]]),
  event_date: reqDate('日期'),
  event_time: z.preprocess((v) => (v === '' || v === null || v === undefined ? null : v), z.string().regex(/^\d{2}:\d{2}$/, '時間格式錯誤').nullable()),
  recurrence: oneOf('重複', Object.keys(RECURRENCE) as [string, ...string[]]),
  recurrence_until: optDate('重複結束日'),
  remind_days: z.array(z.coerce.number().int().min(0).max(60)).max(6).default([]),
  notes: optText(2000),
});

const COLS = ['title', 'event_type', 'event_date', 'event_time', 'recurrence', 'recurrence_until', 'remind_days', 'notes'] as const;

export async function saveCalendarEvent(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(schema, input);
    if (d.recurrence_until && d.recurrence_until < d.event_date) throw new UserError('重複結束日不可早於開始日期');
    const remind = [...new Set(d.remind_days)].sort((a, b) => a - b);
    return tx(async (t) => {
      if (!id) {
        const row = await t.one<{ id: string }>(
          `insert into calendar_events (title, event_type, event_date, event_time, recurrence, recurrence_until, remind_days, notes, created_by, updated_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) returning id`,
          [d.title, d.event_type, d.event_date, d.event_time, d.recurrence, d.recurrence === 'none' ? null : d.recurrence_until, remind, d.notes, user.id],
        );
        await audit(t, user, { action: 'create', entity: 'calendar_event', id: row!.id, summary: `新增行事曆：${d.event_date} ${d.title}` });
        return { id: row!.id };
      }
      const before = await t.one<any>('select * from calendar_events where id = $1 and deleted_at is null for update', [id]);
      if (!before) throw new UserError('找不到這個事件');
      await t.q(
        `update calendar_events set title = $2, event_type = $3, event_date = $4, event_time = $5, recurrence = $6, recurrence_until = $7,
           remind_days = $8, notes = $9, updated_at = now(), updated_by = $10 where id = $1`,
        [id, d.title, d.event_type, d.event_date, d.event_time, d.recurrence, d.recurrence === 'none' ? null : d.recurrence_until, remind, d.notes, user.id],
      );
      const diff = changed(before, { ...d, remind_days: remind }, COLS as unknown as string[]);
      await audit(t, user, { action: 'update', entity: 'calendar_event', id, summary: `修改行事曆：${d.title}`, ...diff });
      return { id };
    });
  });
}

export async function toggleEventDone(id: string, done: boolean) {
  return act(async () => {
    const user = await actionUser();
    return tx(async (t) => {
      const ev = await t.one<any>('select * from calendar_events where id = $1 and deleted_at is null', [id]);
      if (!ev) throw new UserError('找不到這個事件');
      await t.q('update calendar_events set is_done = $2, updated_at = now(), updated_by = $3 where id = $1', [id, done, user.id]);
      await audit(t, user, { action: 'status', entity: 'calendar_event', id, summary: `${done ? '完成' : '取消完成'}：${ev.title}` });
    });
  });
}
