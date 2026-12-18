import 'server-only';
import { db } from '../db';
import { inquiryCargoTotals, computeChargeable, suggestChargeQty } from '../calc';
import { resolveRule } from '../domain/rules';
import { getSettings } from '../settings';
import { supplierQuotesFor } from './costs';

export async function quotationFormData(inquiryId: string, withCost: boolean) {
  const inq = await db.one<any>(
    `select i.*, c.name as customer_name from inquiries i join customers c on c.id = i.customer_id where i.id = $1 and i.deleted_at is null`,
    [inquiryId],
  );
  if (!inq) return null;
  const items = await db.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [inquiryId]);
  const totals = inquiryCargoTotals(items, inq);
  const rule = await resolveRule(db, null, inq.transport_mode);
  const ch = computeChargeable(totals, rule);
  const suggest = {
    per_kg: suggestChargeQty('per_kg', totals, ch),
    per_cbm: suggestChargeQty('per_cbm', totals, ch),
    per_piece: suggestChargeQty('per_piece', totals, ch),
    fixed: '1',
  };
  const settings = await getSettings();
  const costs = withCost
    ? (await supplierQuotesFor(inquiryId)).filter((q) => !q.superseded_at).map((q) => ({
      id: q.id, supplier_name: q.supplier_name, currency: q.currency, exchange_rate: String(q.exchange_rate),
      estimated_total: String(q.estimated_total), total_twd: q.total_twd,
    }))
    : [];
  return {
    inq, items, totals, ch, suggest, costs, settings,
    rates: { TWD: '1', CNY: settings.default_rates.CNY, USD: settings.default_rates.USD } as Record<string, string | null>,
  };
}
