import 'server-only';
import { db } from '../db';
import { inquiryCargoTotals, type BulkCargo, computeChargeable, suggestChargeQty, toTwd } from '../calc';
import { resolveRule } from '../domain/rules';
import type { SupplierOption } from '@/components/forms/supplier-quote-form';

export async function supplierOptionsFor(transportMode: string, items: any[], bulk?: BulkCargo | null): Promise<SupplierOption[]> {
  const suppliers = await db.q<any>('select * from suppliers where deleted_at is null order by is_core desc, sort_order, name');
  const totals = inquiryCargoTotals(items, bulk);
  const out: SupplierOption[] = [];
  for (const s of suppliers) {
    const rule = await resolveRule(db, s.id, transportMode);
    const ch = computeChargeable(totals, rule);
    out.push({
      id: s.id,
      name: s.name,
      default_currency: s.default_currency,
      min_charge_amount: rule?.min_charge_amount ? String(rule.min_charge_amount) : s.min_charge_amount,
      rule_name: ch.rule_name,
      rule_confirmed: ch.rule_confirmed,
      chargeable_weight_kg: ch.chargeable_weight_kg,
      chargeable_cbm: ch.chargeable_cbm,
      suggest: {
        per_kg: suggestChargeQty('per_kg', totals, ch),
        per_cbm: suggestChargeQty('per_cbm', totals, ch),
        per_piece: suggestChargeQty('per_piece', totals, ch),
        fixed: '1',
      },
    });
  }
  return out;
}

/** 某詢價的所有廠商成本（含舊版本），附上折合台幣 */
export async function supplierQuotesFor(inquiryId: string) {
  const rows = await db.q<any>(
    `select q.*, s.name as supplier_name, s.is_core, s.sort_order, u.display_name as created_by_name
       from supplier_quotes q join suppliers s on s.id = q.supplier_id left join users u on u.id = q.created_by
      where q.inquiry_id = $1 and q.deleted_at is null
      order by s.is_core desc, s.sort_order, s.name, q.revision desc`,
    [inquiryId],
  );
  return rows.map((r) => ({ ...r, total_twd: toTwd(r.estimated_total, r.exchange_rate), actual_twd: r.actual_total ? toTwd(r.actual_total, r.exchange_rate) : null }));
}
