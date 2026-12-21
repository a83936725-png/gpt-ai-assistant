/**
 * 行事曆：系統自動產生的事件（請款、收款、出貨、到貨、報價到期、結帳、付款）＋使用者自訂事件（可重複）。
 */
import 'server-only';
import { db, type Db } from '../db';
import { addDays, addMonths, dayInMonth, isDate } from '../dates';
import { fmtMoney } from '../format';
import { getSettings } from '../settings';
import { AR_SELECT } from './accounting';
import { SETTLEMENT_SELECT } from '../queries/settlements';
import { missingQuoteDays, missingQuotes, awaitingCustomers, followupDays } from '../queries/quick';

export interface CalEvent {
  key: string;
  date: string;
  type: string;
  title: string;
  sub?: string;
  href?: string;
  time?: string | null;
  custom?: { id: string; recurrence: string; is_done: boolean; notes: string | null; event_date: string; recurrence_until: string | null; remind_days: number[]; event_type: string; title: string; event_time: string | null };
  done?: boolean;
}

/** 自訂事件在 [start, end] 之間的所有發生日期 */
export function occurrences(ev: { event_date: string; recurrence: string; recurrence_until: string | null }, start: string, end: string): string[] {
  const out: string[] = [];
  const until = ev.recurrence_until && ev.recurrence_until < end ? ev.recurrence_until : end;
  if (ev.recurrence === 'none') {
    if (ev.event_date >= start && ev.event_date <= end) out.push(ev.event_date);
    return out;
  }
  const day = Number(ev.event_date.slice(8, 10));
  if (ev.recurrence === 'weekly') {
    let d = ev.event_date;
    if (d < start) {
      const diff = Math.floor((Date.parse(start) - Date.parse(d)) / 86400000);
      d = addDays(d, Math.floor(diff / 7) * 7);
      if (d < start) d = addDays(d, 7);
    }
    for (; d <= until; d = addDays(d, 7)) out.push(d);
    return out;
  }
  const step = ev.recurrence === 'yearly' ? 12 : 1;
  let m = ev.event_date.slice(0, 7);
  const startMonth = start.slice(0, 7);
  if (m < startMonth) {
    const diff = (Number(startMonth.slice(0, 4)) - Number(m.slice(0, 4))) * 12 + Number(startMonth.slice(5)) - Number(m.slice(5));
    m = addMonths(m, Math.floor(diff / step) * step);
  }
  for (let i = 0; i < 400; i += 1) {
    const d = dayInMonth(m, day);
    if (d > until) break;
    if (d >= start && d >= ev.event_date) out.push(d);
    m = addMonths(m, step);
  }
  return out;
}

export async function calendarEvents(start: string, end: string, opts: { cost: boolean; today: string }, t: Db = db): Promise<CalEvent[]> {
  if (!isDate(start) || !isDate(end)) return [];
  const settings = await getSettings(t);
  const [ars, ships, arrivals, quotes, custom, sts, suppliers] = await Promise.all([
    t.q<any>(`${AR_SELECT('$3')} and i.status <> 'cancelled' and (
        (r.billed_date is null and r.planned_bill_date between $1 and $2)
        or (r.billed_date is not null and r.due_date between $1 and $2))`, [start, end, opts.today]),
    t.q<any>(`select o.id, o.order_no, c.name as customer_name, i.product_name, sh.expected_ship_date
        from shipments sh join orders o on o.id = sh.order_id join inquiries i on i.id = o.inquiry_id join customers c on c.id = o.customer_id
       where o.deleted_at is null and i.status not in ('cancelled', 'closed') and sh.actual_ship_date is null and sh.expected_ship_date between $1 and $2`, [start, end]),
    t.q<any>(`select o.id, o.order_no, c.name as customer_name, i.product_name, sh.expected_arrival_date
        from shipments sh join orders o on o.id = sh.order_id join inquiries i on i.id = o.inquiry_id join customers c on c.id = o.customer_id
       where o.deleted_at is null and i.status not in ('cancelled', 'closed') and sh.actual_arrival_date is null and sh.expected_arrival_date between $1 and $2`, [start, end]),
    t.q<any>(`select q.id, q.quotation_no, v.customer_name, v.product_name, v.valid_until, v.version_no
        from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
       where q.deleted_at is null and q.status in ('draft', 'sent') and v.valid_until between $1 and $2`, [start, end]),
    t.q<any>(`select * from calendar_events where deleted_at is null and event_date <= $2
        and (recurrence = 'none' and event_date >= $1 or recurrence <> 'none' and (recurrence_until is null or recurrence_until >= $1))`, [start, end]),
    opts.cost ? t.q<any>(`select * from (${SETTLEMENT_SELECT}) x where pay_status <> 'paid' and x.status = 'locked' and due_date between $1 and $2`, [start, end]) : Promise.resolve([]),
    opts.cost ? t.q<any>('select id, name, settlement_cutoff_day from suppliers where deleted_at is null and is_core order by sort_order, name') : Promise.resolve([]),
  ]);
  const ev: CalEvent[] = [];
  for (const r of ars) {
    if (!r.billed_date) {
      ev.push({ key: `arb-${r.id}`, date: r.planned_bill_date, type: 'ar_bill', title: `請款：${r.customer_name}`, sub: `${r.order_no}・${fmtMoney(r.amount, r.currency)}`, href: `/receivables/${r.id}` });
    } else if (r.status !== 'paid') {
      ev.push({ key: `arc-${r.id}`, date: r.due_date, type: 'ar_collect', title: `收款期限：${r.customer_name}`, sub: `${r.order_no}・未收 ${fmtMoney(r.outstanding, r.currency)}`, href: `/receivables/${r.id}` });
    }
  }
  for (const s of ships) ev.push({ key: `ship-${s.id}`, date: s.expected_ship_date, type: 'ship', title: `預計出貨：${s.customer_name}`, sub: `${s.order_no}・${s.product_name}`, href: `/orders/${s.id}` });
  for (const s of arrivals) ev.push({ key: `arr-${s.id}`, date: s.expected_arrival_date, type: 'arrive', title: `預計到貨：${s.customer_name}`, sub: `${s.order_no}・${s.product_name}`, href: `/orders/${s.id}` });
  for (const q of quotes) ev.push({ key: `qt-${q.id}`, date: q.valid_until, type: 'quote_expire', title: `報價到期：${q.customer_name}`, sub: `${q.quotation_no} v${q.version_no}・${q.product_name}`, href: `/quotations/${q.id}` });
  for (const s of sts) ev.push({ key: `pay-${s.id}`, date: s.due_date, type: 'ap_pay', title: `付款給${s.supplier_name}`, sub: `${s.settlement_no}・未付 ${fmtMoney(s.unpaid, s.currency)}`, href: `/settlements/${s.id}` });
  if (opts.cost) {
    // 每月結帳提醒日與各廠商對帳截止日
    for (let m = start.slice(0, 7); m <= end.slice(0, 7); m = addMonths(m, 1)) {
      const d = dayInMonth(m, settings.settlement.reminder_day);
      if (d >= start && d <= end) {
        ev.push({ key: `sday-${m}`, date: d, type: 'settlement_day', title: `每月結帳：${suppliers.map((s) => s.name).join('、') || '廠商'}`, sub: `${m} 結帳單`, href: '/settlements' });
      }
      for (const s of suppliers) {
        const cut = s.settlement_cutoff_day ?? settings.settlement.cutoff_day;
        if (!cut) continue;
        const cd = dayInMonth(m, cut);
        if (cd >= start && cd <= end) ev.push({ key: `rec-${s.id}-${m}`, date: cd, type: 'ap_reconcile', title: `${s.name} 對帳截止`, sub: `${m} 結帳期間最後一天`, href: `/settlements?supplier=${s.id}` });
      }
    }
  }
  // 今天還在等廠商回價的貨（只放在今天，回價後就消失）
  if (opts.today >= start && opts.today <= end) {
    const days = await missingQuoteDays(t);
    for (const m of await missingQuotes(opts.today, days ?? 1, t)) {
      ev.push({
        key: `qm-${m.id}`, date: opts.today, type: 'quote_missing', title: `等回價：${m.customer_name}｜${m.product_name}`,
        sub: `${m.missing.join('、')}還沒報價（詢價 ${m.days} 天）`, href: `/quick?month=${m.inquiry_date.slice(0, 7)}&edit=${m.id}`,
      });
    }
    // 報給客戶好幾天了，客戶還沒答應、也沒說不要
    for (const a of await awaitingCustomers(opts.today, await followupDays(t), t)) {
      ev.push({
        key: `cf-${a.id}`, date: opts.today, type: 'customer_followup', title: `等客戶回覆：${a.customer_name}｜${a.product_name}`,
        sub: `報價後 ${a.days} 天還沒回（${Number(a.sent_date.slice(5, 7))}/${Number(a.sent_date.slice(8, 10))} 報的）`, href: `/quick?month=${a.inquiry_date.slice(0, 7)}&edit=${a.id}`,
      });
    }
  }
  for (const c of custom) {
    for (const d of occurrences(c, start, end)) {
      ev.push({
        key: `c-${c.id}-${d}`, date: d, type: c.event_type, title: c.title, sub: c.notes ?? undefined, time: c.event_time ? String(c.event_time).slice(0, 5) : null,
        done: c.recurrence === 'none' ? c.is_done : false,
        custom: { id: c.id, recurrence: c.recurrence, is_done: c.is_done, notes: c.notes, event_date: c.event_date, recurrence_until: c.recurrence_until, remind_days: c.remind_days, event_type: c.event_type, title: c.title, event_time: c.event_time ? String(c.event_time).slice(0, 5) : null },
      });
    }
  }
  return ev.sort((a, b) => (a.date === b.date ? (a.time ?? '99').localeCompare(b.time ?? '99') : a.date.localeCompare(b.date)));
}
