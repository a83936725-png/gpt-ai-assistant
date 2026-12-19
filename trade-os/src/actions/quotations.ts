'use server';

import { db, tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser, canViewCost } from '@/lib/auth';
import { D } from '@/lib/calc';
import { QUOTATION_STATUS } from '@/lib/constants';
import { UserError, type ActionResult } from '@/lib/errors';
import { normalizeStyle } from '@/lib/quote-style';
import { getSettings } from '@/lib/settings';
import { today } from '@/lib/dates';
import { inquiryDraftPreview, quotationView } from '@/lib/queries/quotations';
import { writeOrder, writeQuotation } from '@/lib/domain/deals';
import {
  parse, z, reqText, optText, decimal, reqDecimal, reqDate, optDate, oneOf, optUuid, uuid, int, isUuid,
} from '@/lib/validate';

const quoteSchema = z.object({
  quote_date: reqDate('報價日期'),
  valid_until: optDate('報價有效期限'),
  customer_contact: optText(60),
  pricing_method: oneOf('計費方式', ['per_kg', 'per_cbm', 'per_piece', 'fixed'] as const),
  charge_qty: reqDecimal('計費數量', { min: 0 }),
  unit_price: reqDecimal('銷售單價', { min: 0 }),
  extra_charges: z.array(z.object({ name: reqText('額外收費名稱', 60), amount: reqDecimal('額外收費金額') })).max(20).default([]),
  discount: decimal('優惠折扣', { min: 0 }),
  currency: oneOf('幣別', ['TWD', 'CNY', 'USD'] as const),
  exchange_rate: reqDecimal('匯率', { positive: true }),
  terms: optText(5000),
  customer_notes: optText(3000),
  internal_notes: optText(3000),
  selected_supplier_quote_id: optUuid(),
  change_note: optText(300),
  style: z.unknown().optional(),
  origin: optText(100),
  destination: optText(100),
});

/** 建立報價單（v1）或另存新版本（vN）。舊版本永遠保留、不能修改。 */
export async function saveQuotation(quotationId: string | null, inquiryId: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(quoteSchema, input);
    if (d.currency === 'TWD' && D(d.exchange_rate).cmp(1) !== 0) throw new UserError('台幣的匯率必須是 1');
    if (d.valid_until && d.valid_until < d.quote_date) throw new UserError('有效期限不可早於報價日期');
    const cost = canViewCost(user);
    return tx((t) => writeQuotation(t, user, quotationId, inquiryId, d, cost));
  });
}

export async function setQuotationStatus(id: string, status: string) {
  return act(async () => {
    const user = await actionUser();
    if (!['draft', 'sent', 'rejected', 'expired', 'cancelled'].includes(status)) throw new UserError('狀態錯誤（成交請使用「轉為成交案件」）');
    return tx(async (t) => {
      const q = await t.one<any>('select * from quotations where id = $1 and deleted_at is null for update', [id]);
      if (!q) throw new UserError('找不到報價單');
      if (q.status === 'accepted') throw new UserError('已成交的報價不能變更狀態');
      await t.q('update quotations set status = $2, updated_by = $3, updated_at = now() where id = $1', [id, status, user.id]);
      if (status === 'sent') {
        await t.q("update inquiries set status = 'awaiting_customer', status_changed_at = now(), updated_at = now() where id = $1 and status in ('pending_cost','costed','quoted')", [q.inquiry_id]);
      }
      await audit(t, user, { action: 'status', entity: 'quotation', id, summary: `${q.quotation_no} 狀態：${QUOTATION_STATUS[q.status].label} → ${QUOTATION_STATUS[status].label}`, before: { status: q.status }, after: { status } });
    });
  });
}

const convertSchema = z.object({
  version_no: int('報價版本', { min: 1, required: true }),
  supplier_id: uuid('合作廠商'),
  supplier_quote_id: optUuid(),
  confirmed_date: reqDate('成交日期'),
  notes: optText(2000),
});

/** 一鍵轉為成交案件：鎖定採用的報價版本與合作廠商，建立訂單與出貨紀錄 */
export async function convertToOrder(quotationId: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(convertSchema, input);
    return tx((t) => writeOrder(t, user, quotationId, d));
  });
}

// ───────────── 報價常用組合（一鍵套用） ─────────────
const presetSchema = z.object({
  name: reqText('組合名稱', 40),
  pricing_method: oneOf('計費方式', ['per_kg', 'per_cbm', 'per_piece', 'fixed'] as const),
  unit_price: decimal('銷售單價', { min: 0 }),
  currency: oneOf('幣別', ['TWD', 'CNY', 'USD'] as const),
  extra_charges: z.array(z.object({ name: reqText('額外收費名稱', 60), amount: decimal('額外收費金額') })).max(20).default([]),
  terms: optText(5000),
  customer_notes: optText(3000),
  valid_days: int('有效天數', { min: 0, max: 365 }),
});

/** 把目前填好的報價內容存成常用組合；同名就覆蓋。只存客戶看得到的欄位，不存廠商與成本。 */
export async function saveQuotePreset(input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(presetSchema, input);
    const data = {
      pricing_method: d.pricing_method, unit_price: d.unit_price ?? '', currency: d.currency,
      extra_charges: d.extra_charges.map((x) => ({ name: x.name, amount: x.amount ?? '' })),
      terms: d.terms ?? '', customer_notes: d.customer_notes ?? '', valid_days: d.valid_days ?? null,
    };
    return tx(async (t) => {
      const n = await t.one<{ n: number }>('select count(*)::int as n from quote_presets');
      const same = await t.one<{ id: string }>('select id from quote_presets where lower(name) = lower($1)', [d.name]);
      if (!same && (n?.n ?? 0) >= 30) throw new UserError('常用組合最多 30 組，請先刪掉不用的');
      const row = await t.one<{ id: string }>(
        `insert into quote_presets (name, data, created_by) values ($1, $2, $3)
         on conflict ((lower(name))) do update set data = excluded.data, updated_at = now()
         returning id`,
        [d.name, JSON.stringify(data), user.id],
      );
      await audit(t, user, { action: same ? 'update' : 'create', entity: 'quote_preset', id: row!.id, summary: `${same ? '更新' : '新增'}報價常用組合「${d.name}」` });
      return { id: row!.id, name: d.name, data };
    });
  }, { message: '已存成常用組合' });
}

export async function deleteQuotePreset(id: string) {
  return act(async () => {
    const user = await actionUser();
    if (!isUuid(id)) throw new UserError('找不到常用組合');
    return tx(async (t) => {
      const p = await t.one<{ name: string }>('delete from quote_presets where id = $1 returning name', [id]);
      if (!p) throw new UserError('找不到常用組合（可能已被刪除）');
      await audit(t, user, { action: 'delete', entity: 'quote_preset', id, summary: `刪除報價常用組合「${p.name}」` });
    });
  }, { message: '已刪除' });
}

/** 只改報價單的樣式（標題、顏色、顯示區塊）；金額與內容不變，所以不另存新版本 */
export async function setQuotationStyle(quotationId: string, versionNo: number, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    if (!isUuid(quotationId) || !Number.isInteger(versionNo)) throw new UserError('找不到報價單');
    const style = normalizeStyle(input, (await getSettings()).quotation.style);
    return tx(async (t) => {
      const v = await t.one<{ id: string; quotation_no: string }>(
        `select v.id, q.quotation_no from quotation_versions v join quotations q on q.id = v.quotation_id
          where v.quotation_id = $1 and v.version_no = $2 and q.deleted_at is null`, [quotationId, versionNo],
      );
      if (!v) throw new UserError('找不到報價單');
      await t.q(
        `insert into quotation_version_styles (version_id, style, updated_by) values ($1, $2, $3)
         on conflict (version_id) do update set style = excluded.style, updated_by = excluded.updated_by, updated_at = now()`,
        [v.id, JSON.stringify(style), user.id],
      );
      await audit(t, user, { action: 'update', entity: 'quotation', id: quotationId, summary: `${v.quotation_no} v${versionNo} 改樣式：${style.title}` });
      return style;
    });
  });
}

/**
 * 快速報價表的「預覽」：只讀取，不改任何資料（所以不用 act，也不會重新整理頁面）。
 * 已有報價單 → 那張報價單最新版本；還沒有 → 用表上的賣價排一張草稿。
 * 沒有成本權限的人：成本、毛利、採用廠商先拿掉才回傳。
 */
export async function getQuotePreview(inquiryId: string): Promise<ActionResult<any>> {
  try {
    const user = await actionUser();
    if (!isUuid(inquiryId)) throw new UserError('找不到這筆詢價');
    const q = await db.one<{ id: string }>(
      `select id from quotations where inquiry_id = $1 and deleted_at is null and status <> 'cancelled' order by created_at desc limit 1`, [inquiryId],
    );
    if (q) {
      const view = await quotationView(q.id, null, user);
      if (!view) throw new UserError('找不到這張報價單');
      return {
        ok: true,
        data: {
          kind: 'saved', quotationId: q.id, versionNo: view.v.version_no, current: view.q.current_version,
          q: { quotation_no: view.q.quotation_no }, status: view.q.status, v: view.clientV, company: view.company, brand: view.brand, style: view.style,
          canCost: view.cost, canSaveDefault: user.role === 'admin', editable: view.editable,
          order: view.order ? { id: view.order.id, order_no: view.order.order_no } : null,
          versions: view.versions.map((x) => x.version_no), suppliers: view.convertSuppliers, defSupplier: view.defSupplier, defQuote: view.defQuote, today: today(),
        },
      };
    }
    const d = await inquiryDraftPreview(inquiryId, user.id);
    if (!d) throw new UserError('找不到這筆詢價');
    return {
      ok: true,
      data: {
        kind: 'draft', inquiryId, q: d.q, v: d.v, company: d.company, brand: d.brand, style: d.style,
        canSaveDefault: user.role === 'admin', hasPrice: D(d.v.total_amount).gt(0),
        canQuote: ['pending_cost', 'costed', 'quoted', 'awaiting_customer'].includes(d.inq.status),
      },
    };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: '讀取預覽失敗，請稍後再試' };
  }
}
