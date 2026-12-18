import 'server-only';
import { db } from '../db';
import { getSettings } from '../settings';
import { resolveRule } from '../domain/rules';
import type { ChargeRule } from '../calc';

/** 表單用的選項：客戶清單、運輸方式、各運輸方式的預設計費規則、常用地點 */
export async function inquiryFormOptions() {
  const s = await getSettings();
  const [customers, places, recent] = await Promise.all([
    db.q<any>('select id, name, contact_name, preferred_transport from customers where deleted_at is null order by name'),
    db.q<{ p: string }>(
      `select p from (select origin as p from inquiries where origin is not null and deleted_at is null
                      union all select destination from inquiries where destination is not null and deleted_at is null) x
        group by p order by count(*) desc limit 50`,
    ),
    db.q<{ name: string }>(
      `select c.name from inquiries i join customers c on c.id = i.customer_id
        where i.deleted_at is null and c.deleted_at is null and i.inquiry_date > current_date - 180
        group by c.name order by count(*) desc, max(i.inquiry_date) desc limit 8`,
    ),
  ]);
  const rules: Record<string, (ChargeRule & { name?: string }) | null> = {};
  for (const m of s.transport_modes) {
    const r = await resolveRule(db, null, m);
    rules[m] = r ? JSON.parse(JSON.stringify(r)) : null;
  }
  return { customers, recentCustomers: recent.map((r) => r.name), transportModes: s.transport_modes, rules, places: places.map((x) => x.p) };
}
