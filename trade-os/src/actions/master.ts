'use server';

import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser } from '@/lib/auth';
import { UserError } from '@/lib/errors';
import {
  parse, z, reqText, optText, int, decimal, oneOf, optUuid,
} from '@/lib/validate';
import { changed } from '@/lib/diff';
import { recalcOpenRows } from '@/lib/domain/recalc';

// ───────────── 客戶 ─────────────
const customerSchema = z.object({
  name: reqText('公司名稱', 120),
  contact_name: optText(60),
  phone: optText(60),
  email: optText(200),
  line_id: optText(100),
  address: optText(300),
  tax_id: optText(20),
  billing_cycle: oneOf('請款週期', ['per_shipment', 'monthly'] as const),
  billing_day: int('月結請款日', { min: 1, max: 31 }),
  payment_terms_days: int('付款期限天數', { min: 0, max: 365 }),
  preferred_transport: optText(60),
  preferred_routes: optText(300),
  notes: optText(2000),
});
const CUSTOMER_COLS = Object.keys(customerSchema.shape);

export async function saveCustomer(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(customerSchema, input);
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) throw new UserError('Email 格式錯誤');
    const values = CUSTOMER_COLS.map((k) => (k === 'payment_terms_days' ? d.payment_terms_days ?? 0 : (d as any)[k]));
    return tx(async (t) => {
      if (!id) {
        const row = await t.one<any>(
          `insert into customers (${CUSTOMER_COLS.join(', ')}, created_by, updated_by)
           values (${CUSTOMER_COLS.map((_, i) => `$${i + 1}`).join(', ')}, $${CUSTOMER_COLS.length + 1}, $${CUSTOMER_COLS.length + 1}) returning *`,
          [...values, user.id],
        );
        await audit(t, user, { action: 'create', entity: 'customer', id: row.id, summary: `新增客戶 ${row.name}`, after: row });
        return { id: row.id as string };
      }
      const before = await t.one<any>('select * from customers where id = $1 and deleted_at is null for update', [id]);
      if (!before) throw new UserError('找不到客戶');
      const after = await t.one<any>(
        `update customers set ${CUSTOMER_COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${CUSTOMER_COLS.length + 2}, updated_at = now()
          where id = $1 returning *`,
        [id, ...values, user.id],
      );
      const c = changed(before, after, CUSTOMER_COLS);
      if (c) await audit(t, user, { action: 'update', entity: 'customer', id, summary: `修改客戶 ${after.name}`, ...c });
      return { id };
    });
  });
}

// ───────────── 廠商 ─────────────
const supplierSchema = z.object({
  name: reqText('廠商名稱', 80),
  is_core: z.boolean().default(false),
  sort_order: int('排序', { min: 0, max: 9999 }),
  contact_name: optText(60),
  contact_info: optText(500),
  services: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
  trade_types: z.array(oneOf('進出口類型', ['import', 'export'] as const)).default([]),
  pricing_methods: z.array(oneOf('計價方式', ['per_kg', 'per_cbm', 'per_piece', 'fixed'] as const)).default([]),
  pricing_note: optText(2000),
  volumetric_note: optText(2000),
  default_currency: oneOf('預設幣別', ['TWD', 'CNY', 'USD'] as const),
  min_charge_amount: decimal('最低計費金額', { min: 0 }),
  billing_cycle: optText(40),
  settlement_cutoff_day: int('結帳截止日', { min: 1, max: 31 }),
  settlement_basis: z.preprocess((v) => v || null, z.enum(['ship_date', 'arrival_date', 'confirmed_date']).nullable()),
  payment_terms_days: int('付款期限天數', { min: 0, max: 365 }),
  notes: optText(2000),
});
const SUPPLIER_COLS = Object.keys(supplierSchema.shape);

export async function saveSupplier(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(supplierSchema, input);
    const values = SUPPLIER_COLS.map((k) => {
      if (k === 'sort_order') return d.sort_order ?? 100;
      if (k === 'payment_terms_days') return d.payment_terms_days ?? 0;
      if (k === 'billing_cycle') return d.billing_cycle ?? 'monthly';
      return (d as any)[k];
    });
    return tx(async (t) => {
      if (!id) {
        const row = await t.one<any>(
          `insert into suppliers (${SUPPLIER_COLS.join(', ')}, created_by, updated_by)
           values (${SUPPLIER_COLS.map((_, i) => `$${i + 1}`).join(', ')}, $${SUPPLIER_COLS.length + 1}, $${SUPPLIER_COLS.length + 1}) returning *`,
          [...values, user.id],
        );
        await audit(t, user, { action: 'create', entity: 'supplier', id: row.id, summary: `新增廠商 ${row.name}`, after: row });
        return { id: row.id as string };
      }
      const before = await t.one<any>('select * from suppliers where id = $1 and deleted_at is null for update', [id]);
      if (!before) throw new UserError('找不到廠商');
      const after = await t.one<any>(
        `update suppliers set ${SUPPLIER_COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${SUPPLIER_COLS.length + 2}, updated_at = now()
          where id = $1 returning *`,
        [id, ...values, user.id],
      );
      const c = changed(before, after, SUPPLIER_COLS);
      if (c) await audit(t, user, { action: 'update', entity: 'supplier', id, summary: `修改廠商 ${after.name}`, ...c });
      return { id };
    });
  });
}

// ───────────── 計費規則 ─────────────
const roundMode = z.enum(['none', 'up', 'nearest', 'down']);
const ruleSchema = z.object({
  name: reqText('規則名稱', 80),
  supplier_id: optUuid(),
  transport_mode: optText(30),
  volumetric_method: z.enum(['divisor', 'cbm_factor', 'none']),
  volumetric_divisor: decimal('材積除數', { min: 0 }),
  cbm_factor: decimal('CBM 換算係數', { min: 0 }),
  chargeable_basis: z.enum(['max', 'actual', 'volumetric']),
  weight_round_step: decimal('重量進位級距', { min: 0 }),
  weight_round_mode: roundMode,
  min_chargeable_weight: decimal('最低計費重量', { min: 0 }),
  cbm_round_step: decimal('材積進位級距', { min: 0 }),
  cbm_round_mode: roundMode,
  min_chargeable_cbm: decimal('最低計費材積', { min: 0 }),
  min_charge_amount: decimal('最低計費金額', { min: 0 }),
  is_default: z.boolean().default(false),
  is_confirmed: z.boolean().default(false),
  notes: optText(2000),
});
const RULE_COLS = Object.keys(ruleSchema.shape);

/** 規則影響到的運輸方式；有一條是「所有運輸方式」（null）就全部重算 */
function ruleModes(...modes: (string | null)[]): string[] | null {
  return modes.some((m) => !m) ? null : [...new Set(modes as string[])];
}

export async function saveChargeRule(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(ruleSchema, input);
    if (d.volumetric_method === 'divisor' && !d.volumetric_divisor) throw new UserError('請填寫材積除數（例如 6000）');
    if (d.volumetric_method === 'cbm_factor' && !d.cbm_factor) throw new UserError('請填寫 CBM 換算係數（例如 1 CBM = 167 公斤）');
    const values = RULE_COLS.map((k) => (d as any)[k]);
    return tx(async (t) => {
      if (!id) {
        const row = await t.one<any>(
          `insert into charge_rules (${RULE_COLS.join(', ')}, created_by, updated_by)
           values (${RULE_COLS.map((_, i) => `$${i + 1}`).join(', ')}, $${RULE_COLS.length + 1}, $${RULE_COLS.length + 1}) returning *`,
          [...values, user.id],
        );
        await audit(t, user, { action: 'create', entity: 'charge_rule', id: row.id, summary: `新增計費規則 ${row.name}`, after: row });
        await recalcOpenRows(t, user, ruleModes(row.transport_mode), `新增計費規則「${row.name}」`);
        return { id: row.id as string };
      }
      const before = await t.one<any>('select * from charge_rules where id = $1 and deleted_at is null for update', [id]);
      if (!before) throw new UserError('找不到計費規則');
      const after = await t.one<any>(
        `update charge_rules set ${RULE_COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${RULE_COLS.length + 2}, updated_at = now()
          where id = $1 returning *`,
        [id, ...values, user.id],
      );
      const c = changed(before, after, RULE_COLS);
      if (c) await audit(t, user, { action: 'update', entity: 'charge_rule', id, summary: `修改計費規則 ${after.name}`, ...c });
      if (c) await recalcOpenRows(t, user, ruleModes(before.transport_mode, after.transport_mode), `計費規則「${after.name}」改了`);
      return { id };
    });
  });
}

// ───────────── 軟刪除與復原 ─────────────
const SOFT: Record<string, { table: string; label: string; name: string; guard?: string }> = {
  customer: { table: 'customers', label: '客戶', name: 'name', guard: "select 1 from orders where customer_id = $1 and deleted_at is null and closed_at is null limit 1" },
  supplier: { table: 'suppliers', label: '廠商', name: 'name', guard: "select 1 from payables p where p.supplier_id = $1 and p.deleted_at is null and not exists (select 1 from settlement_items si where si.payable_id = p.id) limit 1" },
  charge_rule: { table: 'charge_rules', label: '計費規則', name: 'name' },
  inquiry: { table: 'inquiries', label: '詢價', name: 'inquiry_no', guard: 'select 1 from orders where inquiry_id = $1 and deleted_at is null limit 1' },
  quotation: { table: 'quotations', label: '報價單', name: 'quotation_no', guard: 'select 1 from orders where quotation_id = $1 and deleted_at is null limit 1' },
  supplier_quote: { table: 'supplier_quotes', label: '廠商成本', name: 'id', guard: 'select 1 from orders where supplier_quote_id = $1 and deleted_at is null limit 1' },
  calendar_event: { table: 'calendar_events', label: '行事曆事項', name: 'title' },
  attachment: { table: 'cargo_attachments', label: '附件', name: 'file_name' },
};
const GUARD_MSG: Record<string, string> = {
  customer: '這位客戶還有未結案的成交案件，不能刪除',
  supplier: '這家廠商還有未結帳的應付帳款，不能刪除',
  inquiry: '這筆詢價已經成交，請改用「取消」而不是刪除',
  quotation: '這張報價已轉成交案件，不能刪除',
  supplier_quote: '這筆成本已被成交案件採用，不能刪除',
};

export async function softDelete(entity: string, id: string) {
  return act(async () => {
    const meta = SOFT[entity];
    if (!meta) throw new UserError('不支援的資料類型');
    const user = await actionUser({ cost: entity === 'supplier' || entity === 'supplier_quote' || entity === 'charge_rule' });
    return tx(async (t) => {
      const row = await t.one<any>(`select * from ${meta.table} where id = $1 and deleted_at is null for update`, [id]);
      if (!row) throw new UserError(`找不到${meta.label}`);
      if (meta.guard && await t.one(meta.guard, [id])) throw new UserError(GUARD_MSG[entity] || '這筆資料仍在使用中，不能刪除');
      await t.q(`update ${meta.table} set deleted_at = now() where id = $1`, [id]);
      await audit(t, user, { action: 'delete', entity, id, summary: `刪除${meta.label} ${row[meta.name] ?? ''}（可在系統設定的資源回收筒復原）`, before: row });
      // 計費規則拿掉了：還沒報價、沒成交的價格改用剩下的規則重算
      if (entity === 'charge_rule') await recalcOpenRows(t, user, ruleModes(row.transport_mode), `刪除計費規則「${row.name}」`);
    });
  });
}

export async function restoreDeleted(entity: string, id: string) {
  return act(async () => {
    const meta = SOFT[entity];
    if (!meta) throw new UserError('不支援的資料類型');
    const user = await actionUser({ cost: entity === 'supplier' || entity === 'supplier_quote' || entity === 'charge_rule' });
    return tx(async (t) => {
      const row = await t.one<any>(`select * from ${meta.table} where id = $1 and deleted_at is not null for update`, [id]);
      if (!row) throw new UserError('找不到這筆已刪除的資料');
      await t.q(`update ${meta.table} set deleted_at = null where id = $1`, [id]);
      await audit(t, user, { action: 'restore', entity, id, summary: `復原${meta.label} ${row[meta.name] ?? ''}` });
      if (entity === 'charge_rule') await recalcOpenRows(t, user, ruleModes(row.transport_mode), `復原計費規則「${row.name}」`);
    });
  });
}
