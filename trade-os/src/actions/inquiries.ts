'use server';

import { tx, type Db } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser, type SessionUser } from '@/lib/auth';
import { cargoLine, cargoTotals, computeChargeable, supplierCost, D } from '@/lib/calc';
import { PRE_DEAL_STATUSES, INQUIRY_STATUS } from '@/lib/constants';
import { UserError } from '@/lib/errors';
import { nextNo } from '@/lib/numbering';
import { resolveRule } from '@/lib/domain/rules';
import { changed } from '@/lib/diff';
import {
  parse, z, reqText, optText, int, decimal, reqDecimal, reqDate, oneOf, optUuid, uuid,
} from '@/lib/validate';

const itemSchema = z.object({
  name: reqText('貨物品名', 120),
  packaging: optText(60),
  length_cm: reqDecimal('長度', { min: 0 }),
  width_cm: reqDecimal('寬度', { min: 0 }),
  height_cm: reqDecimal('高度', { min: 0 }),
  unit_weight_kg: reqDecimal('單件重量', { min: 0 }),
  quantity: int('件數', { min: 1, max: 100000, required: true }),
  notes: optText(300),
});

const inquirySchema = z.object({
  inquiry_date: reqDate('詢價日期'),
  customer_id: optUuid(),
  customer_name: optText(120),
  customer_contact: optText(60),
  product_name: optText(200),
  source: oneOf('詢價來源', ['line', 'teams', 'phone', 'other'] as const),
  direction: oneOf('進出口方向', ['import', 'export'] as const),
  transport_mode: reqText('運輸方式', 30),
  origin: optText(100),
  destination: optText(100),
  notes: optText(3000),
  items: z.array(itemSchema).min(1, '請至少輸入一筆貨物').max(100, '貨物明細太多'),
});

async function resolveCustomer(t: Db, user: SessionUser, id: string | null, name: string | null, contact: string | null) {
  if (id) {
    const c = await t.one<{ id: string }>('select id from customers where id = $1 and deleted_at is null', [id]);
    if (!c) throw new UserError('找不到這位客戶');
    return id;
  }
  if (!name) throw new UserError('請選擇或輸入客戶名稱');
  const existing = await t.one<{ id: string }>('select id from customers where lower(name) = lower($1) and deleted_at is null', [name]);
  if (existing) return existing.id;
  const c = await t.one<any>(
    'insert into customers (name, contact_name, created_by, updated_by) values ($1, $2, $3, $3) returning *',
    [name, contact, user.id],
  );
  await audit(t, user, { action: 'create', entity: 'customer', id: c.id, summary: `建立詢價時新增客戶 ${name}`, after: c });
  return c.id as string;
}

async function writeItems(t: Db, inquiryId: string, items: z.output<typeof itemSchema>[]) {
  await t.q('delete from cargo_items where inquiry_id = $1', [inquiryId]);
  let n = 0;
  for (const it of items) {
    n += 1;
    const line = cargoLine(it);
    await t.q(
      `insert into cargo_items (inquiry_id, line_no, name, packaging, length_cm, width_cm, height_cm, unit_weight_kg, quantity, unit_cbm, total_cbm, total_weight_kg, notes)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [inquiryId, n, it.name, it.packaging, it.length_cm, it.width_cm, it.height_cm, it.unit_weight_kg, it.quantity,
        line.unit_cbm, line.total_cbm, line.total_weight_kg, it.notes],
    );
  }
}

export async function saveInquiry(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(inquirySchema, input);
    const product = d.product_name || Array.from(new Set(d.items.map((i) => i.name))).join('、').slice(0, 200);
    return tx(async (t) => {
      const customerId = await resolveCustomer(t, user, d.customer_id, d.customer_name, d.customer_contact);
      const fields = [d.inquiry_date, customerId, d.customer_contact, product, d.source, d.direction, d.transport_mode, d.origin, d.destination, d.notes];
      if (!id) {
        const no = await nextNo(t, 'inquiry', d.inquiry_date);
        const row = await t.one<any>(
          `insert into inquiries (inquiry_no, inquiry_date, customer_id, customer_contact, product_name, source, direction, transport_mode, origin, destination, notes, created_by, updated_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) returning *`,
          [no, ...fields, user.id],
        );
        await writeItems(t, row.id, d.items);
        await audit(t, user, { action: 'create', entity: 'inquiry', id: row.id, summary: `新增詢價 ${no}：${product}`, after: { ...row, items: d.items } });
        return { id: row.id as string };
      }
      const before = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [id]);
      if (!before) throw new UserError('找不到詢價');
      const beforeItems = await t.q('select name, packaging, length_cm, width_cm, height_cm, unit_weight_kg, quantity from cargo_items where inquiry_id = $1 order by line_no', [id]);
      const after = await t.one<any>(
        `update inquiries set inquiry_date = $2, customer_id = $3, customer_contact = $4, product_name = $5, source = $6, direction = $7,
            transport_mode = $8, origin = $9, destination = $10, notes = $11, updated_by = $12, updated_at = now()
          where id = $1 returning *`,
        [id, ...fields, user.id],
      );
      await writeItems(t, id, d.items);
      const keys = ['inquiry_date', 'customer_id', 'customer_contact', 'product_name', 'source', 'direction', 'transport_mode', 'origin', 'destination', 'notes'];
      const c = changed(before, after, keys) ?? { before: {}, after: {} };
      const itemsChanged = JSON.stringify(beforeItems.map((x: any) => [x.name, D(x.length_cm).toString(), D(x.width_cm).toString(), D(x.height_cm).toString(), D(x.unit_weight_kg).toString(), x.quantity]))
        !== JSON.stringify(d.items.map((x) => [x.name, D(x.length_cm).toString(), D(x.width_cm).toString(), D(x.height_cm).toString(), D(x.unit_weight_kg).toString(), x.quantity]));
      if (itemsChanged) { (c.before as any).items = beforeItems; (c.after as any).items = d.items; }
      if (Object.keys(c.after).length) await audit(t, user, { action: 'update', entity: 'inquiry', id, summary: `修改詢價 ${after.inquiry_no}`, ...c });
      return { id };
    });
  });
}

export async function duplicateInquiry(id: string) {
  return act(async () => {
    const user = await actionUser();
    return tx(async (t) => {
      const src = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null', [id]);
      if (!src) throw new UserError('找不到詢價');
      const date = (await import('@/lib/dates')).today();
      const no = await nextNo(t, 'inquiry', date);
      const row = await t.one<any>(
        `insert into inquiries (inquiry_no, inquiry_date, customer_id, customer_contact, product_name, source, direction, transport_mode, origin, destination, notes, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) returning id`,
        [no, date, src.customer_id, src.customer_contact, src.product_name, src.source, src.direction, src.transport_mode, src.origin, src.destination, null, user.id],
      );
      await t.q(
        `insert into cargo_items (inquiry_id, line_no, name, packaging, length_cm, width_cm, height_cm, unit_weight_kg, quantity, unit_cbm, total_cbm, total_weight_kg, notes)
         select $2, line_no, name, packaging, length_cm, width_cm, height_cm, unit_weight_kg, quantity, unit_cbm, total_cbm, total_weight_kg, notes
           from cargo_items where inquiry_id = $1`,
        [id, row!.id],
      );
      await audit(t, user, { action: 'create', entity: 'inquiry', id: row!.id, summary: `由 ${src.inquiry_no} 複製新增詢價 ${no}` });
      return { id: row!.id as string };
    });
  });
}

export async function setInquiryStatus(id: string, status: string, reason?: string) {
  return act(async () => {
    const user = await actionUser();
    if (!PRE_DEAL_STATUSES.includes(status)) throw new UserError('這個狀態要透過成交／出貨流程變更');
    return tx(async (t) => {
      const inq = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [id]);
      if (!inq) throw new UserError('找不到詢價');
      const order = await t.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [id]);
      if (order) throw new UserError('此詢價已成交，請到成交案件變更狀態或取消');
      await t.q('update inquiries set status = $2, lost_reason = $3, status_changed_at = now(), updated_by = $4, updated_at = now() where id = $1',
        [id, status, status === 'lost' || status === 'cancelled' ? (reason?.slice(0, 500) || null) : null, user.id]);
      if (status === 'lost' || status === 'cancelled') {
        await t.q("update quotations set status = case when $2 = 'lost' then 'rejected' else 'cancelled' end, updated_at = now() where inquiry_id = $1 and status in ('draft', 'sent')", [id, status]);
      }
      await audit(t, user, {
        action: 'status', entity: 'inquiry', id, summary: `${inq.inquiry_no} 狀態：${INQUIRY_STATUS[inq.status].label} → ${INQUIRY_STATUS[status].label}${reason ? `（${reason}）` : ''}`,
        before: { status: inq.status }, after: { status },
      });
    });
  });
}

// ───────────── 廠商成本 ─────────────
const costSchema = z.object({
  supplier_id: uuid('廠商'),
  quote_date: reqDate('詢價日期'),
  pricing_method: oneOf('計價方式', ['per_kg', 'per_cbm', 'per_piece', 'fixed'] as const),
  unit_price: reqDecimal('成本單價', { min: 0 }),
  charge_qty: reqDecimal('計費數量', { min: 0 }),
  currency: oneOf('幣別', ['TWD', 'CNY', 'USD'] as const),
  exchange_rate: reqDecimal('匯率', { positive: true }),
  base_fee: decimal('基本運費', { min: 0 }),
  extra_fees: decimal('額外費用'),
  extra_fee_note: optText(300),
  min_charge_amount: decimal('最低計費金額', { min: 0 }),
  actual_total: decimal('實際總成本', { min: 0 }),
  notes: optText(2000),
});

export async function saveSupplierQuote(inquiryId: string, reviseOf: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(costSchema, input);
    if (d.currency === 'TWD' && D(d.exchange_rate).cmp(1) !== 0) throw new UserError('台幣的匯率必須是 1');
    return tx(async (t) => {
      const inq = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [inquiryId]);
      if (!inq) throw new UserError('找不到詢價');
      const sup = await t.one<any>('select * from suppliers where id = $1 and deleted_at is null', [d.supplier_id]);
      if (!sup) throw new UserError('找不到廠商');
      const items = await t.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [inquiryId]);
      const rule = await resolveRule(t, d.supplier_id, inq.transport_mode);
      const totals = cargoTotals(items);
      const chargeable = computeChargeable(totals, rule);
      const minCharge = d.min_charge_amount ?? rule?.min_charge_amount ?? sup.min_charge_amount ?? null;
      const cost = supplierCost({ ...d, min_charge_amount: minCharge });
      let revision = 1;
      let rootId: string | null = null;
      let prev: any = null;
      if (reviseOf) {
        prev = await t.one<any>('select * from supplier_quotes where id = $1 and inquiry_id = $2 and deleted_at is null for update', [reviseOf, inquiryId]);
        if (!prev) throw new UserError('找不到原本的成本紀錄');
        if (prev.superseded_at) throw new UserError('這筆成本已經有更新的版本，請從最新版本修改');
        revision = prev.revision + 1;
        rootId = prev.root_id ?? prev.id;
      }
      const row = await t.one<any>(
        `insert into supplier_quotes (inquiry_id, supplier_id, quote_date, pricing_method, unit_price, charge_qty, currency, exchange_rate,
            base_fee, extra_fees, extra_fee_note, min_charge_amount, estimated_total, actual_total, charge_rule_id, calc_snapshot, notes,
            revision, root_id, supersedes_id, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) returning *`,
        [inquiryId, d.supplier_id, d.quote_date, d.pricing_method, d.unit_price, d.charge_qty, d.currency, d.exchange_rate,
          d.base_fee ?? 0, d.extra_fees ?? 0, d.extra_fee_note, minCharge, cost.total, d.actual_total, rule?.id ?? null,
          JSON.stringify({ ...totals, ...chargeable, freight: cost.freight, min_applied: cost.minApplied }), d.notes,
          revision, rootId, prev?.id ?? null, user.id],
      );
      if (prev) {
        await t.q('update supplier_quotes set superseded_at = now() where id = $1', [prev.id]);
        await audit(t, user, {
          action: 'revise', entity: 'supplier_quote', id: row.id, summary: `${sup.name} 成本另存 v${revision}（${inq.inquiry_no}）`,
          before: { unit_price: prev.unit_price, charge_qty: prev.charge_qty, estimated_total: prev.estimated_total, currency: prev.currency },
          after: { unit_price: row.unit_price, charge_qty: row.charge_qty, estimated_total: row.estimated_total, currency: row.currency },
        });
      } else {
        await audit(t, user, { action: 'create', entity: 'supplier_quote', id: row.id, summary: `新增 ${sup.name} 成本 ${d.currency} ${cost.total}（${inq.inquiry_no}）`, after: row });
      }
      if (inq.status === 'pending_cost') {
        await t.q("update inquiries set status = 'costed', status_changed_at = now(), updated_at = now() where id = $1", [inquiryId]);
      }
      return { id: row.id as string };
    });
  });
}
