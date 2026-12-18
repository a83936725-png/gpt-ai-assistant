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
import { resolveCustomer } from '@/lib/domain/customers';
import { writeSupplierQuote } from '@/lib/domain/costs';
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
  items: z.array(itemSchema).max(100, '貨物明細太多'),
});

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
    if (!product) throw new UserError('請輸入品名');
    return tx(async (t) => {
      const customerId = await resolveCustomer(t, user, d.customer_id, d.customer_name, d.customer_contact);
      const fields = [d.inquiry_date, customerId, d.customer_contact, product, d.source, d.direction, d.transport_mode, d.origin, d.destination, d.notes];
      if (!id) {
        if (!d.items.length) throw new UserError('請至少輸入一筆貨物');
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
      // 從快速報價表建立的詢價可以只有整批數量（件數／總重／總材積），沒有逐件明細
      if (!d.items.length && before.bulk_pieces == null && before.bulk_weight_kg == null && before.bulk_cbm == null) throw new UserError('請至少輸入一筆貨物');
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
        `insert into inquiries (inquiry_no, inquiry_date, customer_id, customer_contact, product_name, source, direction, transport_mode, origin, destination, notes, created_by, updated_by,
            supplier_id, bulk_pieces, bulk_weight_kg, bulk_cbm)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $13, $14, $15, $16) returning id`,
        [no, date, src.customer_id, src.customer_contact, src.product_name, src.source, src.direction, src.transport_mode, src.origin, src.destination, null, user.id,
          src.supplier_id, src.bulk_pieces, src.bulk_weight_kg, src.bulk_cbm],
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
    const r = await tx((t) => writeSupplierQuote(t, user, inquiryId, reviseOf, d));
    return { id: r.id };
  });
}
