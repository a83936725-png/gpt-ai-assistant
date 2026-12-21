/**
 * Email 提醒：每天由排程（/api/cron/daily）執行，也可以在系統設定按「立即執行」。
 * - 每個提醒類型可設定多個提前天數（例如 7、3、1、0 天）。
 * - 同一天、同一類型、同一提前天數、同一收件人只會寄一次（dedupe_key），失敗的會在下次執行時重試。
 * - 沒有符合的項目就不寄信。
 */
import 'server-only';
import { db } from '../db';
import { addDays, dayInMonth } from '../dates';
import { fmtMoney } from '../format';
import { mailConfigured, sendMail } from '../mail';
import { appName, appUrl, getSettings, notifyEmails } from '../settings';
import { REMINDER_TYPES } from '../constants';
import { AR_SELECT } from './accounting';
import { occurrences } from './calendar';
import { SETTLEMENT_SELECT } from '../queries/settlements';
import { awaitingCustomers, missingQuotes } from '../queries/quick';

interface Item { text: string; href: string }
interface Batch { rule: string; lead: number; title: string; items: Item[] }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

async function collect(today: string): Promise<Batch[]> {
  const settings = await getSettings();
  const rules = await db.q<any>('select * from reminder_rules where enabled order by rule_type');
  const out: Batch[] = [];
  for (const r of rules) {
    const leads: number[] = [...new Set<number>(r.lead_days ?? [0])].sort((a, b) => b - a);
    if (r.rule_type === 'todo') {
      const evs = await db.q<any>(`select * from calendar_events where deleted_at is null and not is_done and cardinality(remind_days) > 0
        and event_date <= $2 and (recurrence_until is null or recurrence_until >= $1)`, [today, addDays(today, 60)]);
      const byLead = new Map<number, Item[]>();
      for (const e of evs) {
        for (const d of e.remind_days as number[]) {
          const target = addDays(today, d);
          if (occurrences(e, target, target).length) byLead.set(d, [...(byLead.get(d) ?? []), { text: `${target} ${e.title}${e.notes ? `（${e.notes}）` : ''}`, href: `/calendar?view=day&date=${target}` }]);
        }
      }
      for (const [lead, items] of byLead) out.push({ rule: 'todo', lead, title: lead ? `${lead} 天後的待辦事項` : '今天的待辦事項', items });
      continue;
    }
    if (r.rule_type === 'quote_missing') {
      // 每天一封：詢價後超過 N 天，范范或小小還沒回價的貨
      const lead = Math.min(...leads);
      const rows = await missingQuotes(today, lead);
      const items = rows.map((m) => ({
        text: `${m.customer_name}｜${m.product_name}：${m.missing.join('、')}還沒回價（詢價 ${m.days} 天）`,
        href: `/quick?month=${m.inquiry_date.slice(0, 7)}&edit=${m.id}`,
      }));
      if (items.length) out.push({ rule: 'quote_missing', lead, title: `還有 ${items.length} 筆貨等廠商回價`, items });
      continue;
    }
    if (r.rule_type === 'customer_followup') {
      // 每天一封：報給客戶超過 N 天，客戶還沒答應、也沒說不要
      const lead = Math.min(...leads);
      const rows = await awaitingCustomers(today, lead);
      const items = rows.map((a) => ({
        text: `${a.customer_name}｜${a.product_name}：報價後 ${a.days} 天還沒回（${a.sent_date} 報的）`,
        href: `/quick?month=${a.inquiry_date.slice(0, 7)}&edit=${a.id}`,
      }));
      if (items.length) out.push({ rule: 'customer_followup', lead, title: `還有 ${items.length} 筆報價等客戶回覆`, items });
      continue;
    }
    for (const lead of leads) {
      let items: Item[] = [];
      let title = '';
      const target = addDays(today, lead);
      if (r.rule_type === 'settlement_monthly') {
        const month = today.slice(0, 7);
        const day = dayInMonth(month, settings.settlement.reminder_day);
        if (addDays(day, -lead) !== today) continue;
        const [pending, unpaid] = await Promise.all([
          db.q<any>(`select s.id, s.name, p.currency, count(*)::int as n, sum(p.amount) as amount from payables p join suppliers s on s.id = p.supplier_id
              join orders o on o.id = p.order_id join inquiries i on i.id = o.inquiry_id
             where p.deleted_at is null and o.deleted_at is null and i.status <> 'cancelled' and not exists (select 1 from settlement_items si where si.payable_id = p.id)
             group by s.id, s.name, s.is_core, s.sort_order, p.currency order by s.is_core desc, s.sort_order, s.name`),
          db.q<any>(`select * from (${SETTLEMENT_SELECT}) x where x.pay_status <> 'paid' order by x.supplier_name`),
        ]);
        items = [
          ...pending.map((p) => ({ text: `${p.name}：待結帳 ${p.n} 筆，${fmtMoney(p.amount, p.currency)}`, href: `/settlements?supplier=${p.id}` })),
          ...unpaid.map((s) => ({
            text: s.status === 'locked'
              ? `${s.supplier_name} ${s.settlement_no}（${s.period}）尚未付 ${fmtMoney(s.unpaid, s.currency)}${s.due_date ? `，付款期限 ${s.due_date}` : ''}`
              : `${s.supplier_name} ${s.settlement_no}（${s.period}）草稿還沒鎖定：${fmtMoney(s.total_amount, s.currency)}，對完帳請鎖定`,
            href: `/settlements/${s.id}`,
          })),
        ];
        title = lead ? `${lead} 天後（${day}）是每月結帳日` : `今天（${day}）是每月結帳日`;
      } else if (r.rule_type === 'ar_to_bill') {
        const rows = await db.q<any>(`${AR_SELECT('$1')} and i.status <> 'cancelled' and r.billed_date is null and r.planned_bill_date = $2 order by c.name`, [today, target]);
        items = rows.map((x) => ({ text: `${x.customer_name}・${x.order_no}・${x.product_name}・${fmtMoney(x.amount, x.currency)}`, href: `/receivables/${x.id}` }));
        title = lead ? `${lead} 天後（${target}）該向客戶請款` : `今天該向客戶請款`;
      } else if (r.rule_type === 'ar_due_soon') {
        const rows = await db.q<any>(`select * from (${AR_SELECT('$1')} and i.status <> 'cancelled' and r.due_date = $2) x where x.status <> 'paid' order by x.customer_name`, [today, target]);
        items = rows.map((x) => ({ text: `${x.customer_name}・${x.receivable_no}・未收 ${fmtMoney(x.outstanding, x.currency)}`, href: `/receivables/${x.id}` }));
        title = lead ? `${lead} 天後（${target}）客戶付款到期` : '今天客戶付款到期';
      } else if (r.rule_type === 'ar_overdue') {
        if (lead <= 0) continue;
        const due = addDays(today, -lead);
        const rows = await db.q<any>(`select * from (${AR_SELECT('$1')} and i.status <> 'cancelled' and r.due_date = $2) x where x.status <> 'paid' order by x.customer_name`, [today, due]);
        items = rows.map((x) => ({ text: `${x.customer_name}・${x.receivable_no}・逾期 ${lead} 天・未收 ${fmtMoney(x.outstanding, x.currency)}`, href: `/receivables/${x.id}` }));
        title = `客戶付款已逾期 ${lead} 天`;
      } else if (r.rule_type === 'ship_expected') {
        const rows = await db.q<any>(`select o.id, o.order_no, c.name as customer_name, i.product_name from shipments sh join orders o on o.id = sh.order_id
            join inquiries i on i.id = o.inquiry_id join customers c on c.id = o.customer_id
           where o.deleted_at is null and i.status not in ('cancelled', 'closed') and sh.actual_ship_date is null and sh.expected_ship_date = $1`, [target]);
        items = rows.map((x) => ({ text: `${x.customer_name}・${x.order_no}・${x.product_name}`, href: `/orders/${x.id}` }));
        title = lead ? `${lead} 天後（${target}）預計出貨` : '今天預計出貨';
      }
      if (items.length) out.push({ rule: r.rule_type, lead, title, items });
    }
  }
  return out;
}

export interface ReminderResult { sent: number; failed: number; skipped: number; duplicate: number; batches: { rule: string; lead: number; items: number }[]; mail: string | null }

export async function runReminders(today: string): Promise<ReminderResult> {
  const settings = await getSettings();
  const name = appName(settings);
  const base = appUrl(settings);
  const fallback = notifyEmails(settings);
  const rules = await db.q<any>('select rule_type, recipients from reminder_rules');
  const batches = await collect(today);
  const provider = await mailConfigured();
  const res: ReminderResult = { sent: 0, failed: 0, skipped: 0, duplicate: 0, batches: batches.map((b) => ({ rule: b.rule, lead: b.lead, items: b.items.length })), mail: provider };
  for (const b of batches) {
    const rule = rules.find((r) => r.rule_type === b.rule);
    const recipients: string[] = rule?.recipients?.length ? rule.recipients : fallback;
    const label = REMINDER_TYPES[b.rule]?.label ?? b.rule;
    const subject = `[${name}] ${b.title}（${b.items.length} 筆）`;
    const text = `${b.title}\n\n${b.items.map((i) => `・${i.text}\n  ${base}${i.href}`).join('\n')}\n\n— ${name}（${label}）`;
    const html = `<div style="font-family:sans-serif;font-size:14px;color:#0f172a">
      <h2 style="font-size:16px;margin:0 0 12px">${esc(b.title)}</h2>
      <ul style="padding-left:18px">${b.items.map((i) => `<li style="margin:4px 0"><a href="${esc(base + i.href)}">${esc(i.text)}</a></li>`).join('')}</ul>
      <p style="color:#64748b;font-size:12px">${esc(name)}・${esc(label)}・系統自動寄出，請勿直接回覆</p></div>`;
    for (const to of recipients) {
      const key = `${b.rule}|${today}|${b.lead}|${to.toLowerCase()}`;
      const claim = await db.one<{ id: string }>(
        `insert into notifications (rule_type, dedupe_key, recipient, subject, body, item_count, status, error, attempts, updated_at)
         values ($1, $2, $3, $4, $5, $6, 'failed', '寄送中', 1, now())
         on conflict (dedupe_key) do update set attempts = notifications.attempts + 1, updated_at = now(), subject = excluded.subject,
           body = excluded.body, item_count = excluded.item_count, status = 'failed', error = '寄送中'
         where notifications.status <> 'sent' and notifications.updated_at < now() - interval '2 minutes'
         returning id`,
        [b.rule, key, to, subject, text, b.items.length],
      );
      if (!claim) { res.duplicate += 1; continue; }
      if (!provider) {
        await db.q("update notifications set status = 'skipped', error = $2, updated_at = now() where id = $1", [claim.id, '尚未設定寄信帳號（系統設定 → Email 提醒）']);
        res.skipped += 1;
        continue;
      }
      try {
        const r = await sendMail({ to, subject, html, text });
        await db.q("update notifications set status = 'sent', error = null, provider = $2, provider_id = $3, sent_at = now(), updated_at = now() where id = $1", [claim.id, r.provider, r.id]);
        res.sent += 1;
      } catch (e) {
        await db.q("update notifications set status = 'failed', error = $2, updated_at = now() where id = $1", [claim.id, String((e as Error).message).slice(0, 500)]);
        res.failed += 1;
      }
    }
  }
  return res;
}
