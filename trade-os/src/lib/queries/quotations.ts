import 'server-only';
import { db } from '../db';
import { inquiryCargoTotals, computeChargeable, suggestChargeQty } from '../calc';
import { resolveRule } from '../domain/rules';
import { getSettings } from '../settings';
import { supplierQuotesFor } from './costs';

export async function quotationFormData(inquiryId: string, withCost: boolean, excludeQuotationId?: string) {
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
      pricing_method: q.pricing_method as string, unit_price: String(q.unit_price), charge_qty: String(q.charge_qty),
    }))
    : [];
  const customer = await db.one<{ billing_cycle: string; payment_terms_days: number }>(
    'select billing_cycle, payment_terms_days from customers where id = $1', [inq.customer_id],
  );
  // 這位客戶最近的報價（給「沿用上次報價」用；只取客戶看得到的欄位）
  const lastQuotes = await db.q<any>(
    `select q.id, q.quotation_no, v.version_no, v.quote_date::text as quote_date, v.valid_until::text as valid_until, v.product_name,
            v.pricing_method, v.unit_price::text as unit_price, v.currency, v.exchange_rate::text as exchange_rate,
            v.extra_charges, v.terms, v.customer_notes, v.total_amount::text as total_amount
       from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
      where q.customer_id = $1 and q.deleted_at is null and q.status <> 'cancelled' and q.id is distinct from $2::uuid
      order by v.quote_date desc, q.created_at desc limit 3`,
    [inq.customer_id, excludeQuotationId ?? null],
  );
  // 額外收費：記住每個名稱最近一次的金額，常用的排前面
  const feeRows = await db.q<{ name: string; amount: string; currency: string }>(
    `select x->>'name' as name, x->>'amount' as amount, v.currency
       from quotation_versions v cross join lateral jsonb_array_elements(v.extra_charges) x
      where v.created_at > now() - interval '365 days'
      order by v.created_at desc limit 500`,
  );
  const feeCount = new Map<string, number>();
  const feeLast: Record<string, { amount: string; currency: string }> = {};
  for (const r of feeRows) {
    const name = (r.name ?? '').trim();
    if (!name) continue;
    feeCount.set(name, (feeCount.get(name) ?? 0) + 1);
    if (!feeLast[name]) feeLast[name] = { amount: r.amount, currency: r.currency };
  }
  const feeNames = [...feeCount.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 12);
  const presets = await db.q<{ id: string; name: string; data: any }>('select id, name, data from quote_presets order by name');
  // 預覽用：跟存檔時寫進報價版本的快照一樣
  const previewBase = {
    customer_name: inq.customer_name, product_name: inq.product_name, direction: inq.direction, transport_mode: inq.transport_mode,
    origin: inq.origin, destination: inq.destination,
    cargo_snapshot: items.map((it) => ({
      name: it.name, packaging: it.packaging, length_cm: it.length_cm, width_cm: it.width_cm, height_cm: it.height_cm,
      unit_weight_kg: it.unit_weight_kg, quantity: it.quantity, unit_cbm: it.unit_cbm, total_cbm: it.total_cbm, total_weight_kg: it.total_weight_kg,
    })),
    pieces: totals.pieces, total_weight_kg: totals.total_weight_kg, total_cbm: totals.total_cbm, chargeable_weight_kg: ch.chargeable_weight_kg,
  };
  return {
    inq, items, totals, ch, suggest, costs, settings, customer, lastQuotes, feeNames, feeLast, presets, previewBase,
    rates: { TWD: '1', CNY: settings.default_rates.CNY, USD: settings.default_rates.USD } as Record<string, string | null>,
  };
}
