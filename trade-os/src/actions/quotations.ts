'use server';

import { db, tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser, canViewCost } from '@/lib/auth';
import { inquiryCargoTotals, computeChargeable, profit, quoteTotal, toTwd, D } from '@/lib/calc';
import { QUOTATION_STATUS } from '@/lib/constants';
import { UserError, type ActionResult } from '@/lib/errors';
import { nextNo } from '@/lib/numbering';
import { resolveRule } from '@/lib/domain/rules';
import { normalizeStyle } from '@/lib/quote-style';
import { getSettings } from '@/lib/settings';
import { today } from '@/lib/dates';
import { inquiryDraftPreview, quotationView } from '@/lib/queries/quotations';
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
});

/** 建立報價單（v1）或另存新版本（vN）。舊版本永遠保留、不能修改。 */
export async function saveQuotation(quotationId: string | null, inquiryId: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(quoteSchema, input);
    if (d.currency === 'TWD' && D(d.exchange_rate).cmp(1) !== 0) throw new UserError('台幣的匯率必須是 1');
    if (d.valid_until && d.valid_until < d.quote_date) throw new UserError('有效期限不可早於報價日期');
    const cost = canViewCost(user);
    return tx(async (t) => {
      const inq = await t.one<any>(
        'select i.*, c.name as customer_name from inquiries i join customers c on c.id = i.customer_id where i.id = $1 and i.deleted_at is null for update of i',
        [inquiryId],
      );
      if (!inq) throw new UserError('找不到詢價');
      if (await t.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [inquiryId])) throw new UserError('此詢價已成交，不能再修改報價');
      if (['cancelled'].includes(inq.status)) throw new UserError('此詢價已取消');
      const items = await t.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [inquiryId]);
      const totals = inquiryCargoTotals(items, inq);
      const rule = await resolveRule(t, null, inq.transport_mode);
      const ch = computeChargeable(totals, rule);
      const priced = quoteTotal(d);
      if (D(priced.total).lt(0)) throw new UserError('折扣不可大於報價金額');

      // 內部成本快照（無成本權限的人建立報價時不帶成本）
      const supplierQuotes = await t.q<any>(
        `select q.id, q.supplier_id, s.name as supplier_name, q.currency, q.exchange_rate, q.estimated_total, q.pricing_method, q.unit_price, q.charge_qty, q.revision
           from supplier_quotes q join suppliers s on s.id = q.supplier_id
          where q.inquiry_id = $1 and q.deleted_at is null and q.superseded_at is null order by s.sort_order, s.name`,
        [inquiryId],
      );
      let selected = null as any;
      let keepSelection = d.selected_supplier_quote_id;
      if (!cost && quotationId) {
        // 沒有成本權限：沿用上一版選擇的廠商
        const prev = await t.one<any>('select v.selected_supplier_quote_id from quotation_versions v join quotations q on q.id = v.quotation_id and v.version_no = q.current_version where q.id = $1', [quotationId]);
        keepSelection = prev?.selected_supplier_quote_id ?? null;
      }
      if (keepSelection) {
        selected = await t.one<any>('select * from supplier_quotes where id = $1 and inquiry_id = $2 and deleted_at is null', [keepSelection, inquiryId]);
        if (!selected) throw new UserError('採用的廠商成本不存在');
      }
      const est = selected ? profit(priced.total, d.exchange_rate, selected.estimated_total, selected.exchange_rate) : null;

      let quotation: any;
      let versionNo = 1;
      if (!quotationId) {
        const no = await nextNo(t, 'quotation', d.quote_date);
        quotation = await t.one<any>(
          `insert into quotations (quotation_no, inquiry_id, customer_id, current_version, created_by, updated_by)
           values ($1, $2, $3, 1, $4, $4) returning *`,
          [no, inquiryId, inq.customer_id, user.id],
        );
      } else {
        quotation = await t.one<any>('select * from quotations where id = $1 and inquiry_id = $2 and deleted_at is null for update', [quotationId, inquiryId]);
        if (!quotation) throw new UserError('找不到報價單');
        if (quotation.status === 'accepted') throw new UserError('已成交的報價不能修改');
        versionNo = quotation.current_version + 1;
        await t.q("update quotations set current_version = $2, status = case when status in ('rejected','expired','cancelled') then 'draft' else status end, updated_by = $3, updated_at = now() where id = $1",
          [quotation.id, versionNo, user.id]);
      }
      const v = await t.one<any>(
        `insert into quotation_versions (quotation_id, version_no, quote_date, valid_until, customer_name, customer_contact, product_name, direction,
            transport_mode, origin, destination, cargo_snapshot, pieces, total_weight_kg, total_cbm, volumetric_weight_kg, chargeable_weight_kg,
            pricing_method, charge_qty, unit_price, extra_charges, extra_total, discount, currency, exchange_rate, total_amount, terms,
            customer_notes, internal_notes, selected_supplier_quote_id, selected_supplier_id, est_cost, est_cost_twd, est_profit, est_margin,
            cost_snapshot, change_note, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38)
         returning id`,
        [quotation.id, versionNo, d.quote_date, d.valid_until, inq.customer_name, d.customer_contact ?? inq.customer_contact, inq.product_name, inq.direction,
          inq.transport_mode, inq.origin, inq.destination,
          JSON.stringify(items.map((it) => ({
            name: it.name, packaging: it.packaging, length_cm: it.length_cm, width_cm: it.width_cm, height_cm: it.height_cm,
            unit_weight_kg: it.unit_weight_kg, quantity: it.quantity, unit_cbm: it.unit_cbm, total_cbm: it.total_cbm, total_weight_kg: it.total_weight_kg,
          }))),
          totals.pieces, totals.total_weight_kg, totals.total_cbm, ch.volumetric_weight_kg, ch.chargeable_weight_kg,
          d.pricing_method, d.charge_qty, d.unit_price, JSON.stringify(d.extra_charges), priced.extra_total, priced.discount, d.currency, d.exchange_rate,
          priced.total, d.terms, d.customer_notes, d.internal_notes, selected?.id ?? null, selected?.supplier_id ?? null,
          est?.cost_in_sales ?? null, selected ? toTwd(selected.estimated_total, selected.exchange_rate) : null, est?.profit ?? null, est?.margin ?? null,
          JSON.stringify(supplierQuotes), d.change_note, user.id],
      );
      const style = normalizeStyle(d.style, (await getSettings(t)).quotation.style);
      await t.q('insert into quotation_version_styles (version_id, style, updated_by) values ($1, $2, $3)', [v!.id, JSON.stringify(style), user.id]);
      if (['pending_cost', 'costed'].includes(inq.status)) {
        await t.q("update inquiries set status = 'quoted', status_changed_at = now(), updated_at = now() where id = $1", [inquiryId]);
      }
      await audit(t, user, {
        action: versionNo === 1 ? 'create' : 'revise', entity: 'quotation', id: quotation.id,
        summary: `${versionNo === 1 ? '建立報價' : `報價另存 v${versionNo}`} ${quotation.quotation_no}：${d.currency} ${priced.total}${d.change_note ? `（${d.change_note}）` : ''}`,
        after: { version_id: v!.id, total_amount: priced.total, currency: d.currency, unit_price: d.unit_price, charge_qty: d.charge_qty },
      });
      return { id: quotation.id as string, version: versionNo };
    });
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
    return tx(async (t) => {
      const q = await t.one<any>('select * from quotations where id = $1 and deleted_at is null for update', [quotationId]);
      if (!q) throw new UserError('找不到報價單');
      const inq = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [q.inquiry_id]);
      if (!inq) throw new UserError('找不到詢價');
      if (inq.status === 'cancelled') throw new UserError('此詢價已取消，不能成交');
      if (await t.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [q.inquiry_id])) throw new UserError('此詢價已經成交過了');
      const v = await t.one<any>('select * from quotation_versions where quotation_id = $1 and version_no = $2', [quotationId, d.version_no]);
      if (!v) throw new UserError('找不到報價版本');
      const sup = await t.one<any>('select * from suppliers where id = $1 and deleted_at is null', [d.supplier_id]);
      if (!sup) throw new UserError('找不到合作廠商');
      let sq: any = null;
      if (d.supplier_quote_id) {
        sq = await t.one<any>('select * from supplier_quotes where id = $1 and inquiry_id = $2 and supplier_id = $3 and deleted_at is null', [d.supplier_quote_id, q.inquiry_id, d.supplier_id]);
        if (!sq) throw new UserError('選擇的成本不屬於這家廠商');
      } else {
        sq = await t.one<any>('select * from supplier_quotes where inquiry_id = $1 and supplier_id = $2 and deleted_at is null and superseded_at is null order by created_at desc limit 1', [q.inquiry_id, d.supplier_id]);
      }
      const no = await nextNo(t, 'order', d.confirmed_date);
      const order = await t.one<any>(
        `insert into orders (order_no, inquiry_id, quotation_id, quotation_version_id, customer_id, supplier_id, supplier_quote_id, confirmed_date,
            sales_currency, sales_rate, sales_amount, est_cost_currency, est_cost_rate, est_cost, notes, created_by, updated_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16) returning *`,
        [no, q.inquiry_id, quotationId, v.id, q.customer_id, d.supplier_id, sq?.id ?? null, d.confirmed_date, v.currency, v.exchange_rate, v.total_amount,
          sq?.currency ?? sup.default_currency, sq?.exchange_rate ?? 1, sq?.estimated_total ?? null, d.notes, user.id],
      );
      await t.q(
        `insert into shipments (order_id, cost_currency, cost_rate, sales_currency, sales_rate, updated_by) values ($1, $2, $3, $4, $5, $6)`,
        [order.id, sq?.currency ?? sup.default_currency, sq?.exchange_rate ?? 1, v.currency, v.exchange_rate, user.id],
      );
      await t.q("update quotations set status = 'accepted', updated_by = $2, updated_at = now() where id = $1", [quotationId, user.id]);
      await t.q("update quotations set status = 'rejected', updated_at = now() where inquiry_id = $1 and id <> $2 and status in ('draft','sent')", [q.inquiry_id, quotationId]);
      await t.q("update inquiries set status = 'won', status_changed_at = now(), updated_by = $2, updated_at = now() where id = $1", [q.inquiry_id, user.id]);
      await audit(t, user, {
        action: 'convert', entity: 'order', id: order.id,
        summary: `${q.quotation_no} v${d.version_no} 轉為成交案件 ${no}（合作廠商 ${sup.name}，${v.currency} ${v.total_amount}）`,
        after: { order_no: no, quotation_version: d.version_no, supplier: sup.name, sales_amount: v.total_amount, est_cost: sq?.estimated_total ?? null },
      });
      await audit(t, user, { action: 'status', entity: 'inquiry', id: inq.id, summary: `${inq.inquiry_no} 已成交（${no}）`, before: { status: inq.status }, after: { status: 'won' } });
      return { id: order.id as string };
    });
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
    const d = await inquiryDraftPreview(inquiryId);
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
