'use server';

/**
 * 快速報價表：一列＝一筆詢價（仿「小三通報價.xlsx」），可以順便記下廠商成本與賣價。
 * 成本、賣價預設是「一公斤多少錢」（也可以選整筆）；總金額＝每公斤單價 × 計費重量（依系統設定的計費規則）。
 */
import { db, tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser, canViewCost } from '@/lib/auth';
import { D } from '@/lib/calc';
import { UserError, type ActionResult } from '@/lib/errors';
import { nextNo } from '@/lib/numbering';
import { changed } from '@/lib/diff';
import { resolveCustomer } from '@/lib/domain/customers';
import { chargeableFor, writeSupplierQuote } from '@/lib/domain/costs';
import { writeOrder, writeQuotation } from '@/lib/domain/deals';
import { getSettings } from '@/lib/settings';
import { dimsTotals } from '@/lib/quick-cost';
import { parse, z, reqText, optText, int, decimal, reqDate, optDate, oneOf, optUuid, uuid, currency, isUuid } from '@/lib/validate';

const rowSchema = z.object({
  inquiry_date: reqDate('詢價時間'),
  customer_id: optUuid(),
  customer_name: optText(120),
  product_name: reqText('品名', 200),
  direction: oneOf('進口／出口', ['import', 'export'] as const),
  transport_mode: reqText('運輸方式', 30),
  source: oneOf('詢價來源', ['line', 'teams', 'phone', 'other'] as const),
  pickup_date: optDate('提貨時間'),
  eta_date: optDate('ETA'),
  bulk_pieces: int('件數', { min: 1, max: 1_000_000 }),
  bulk_weight_kg: decimal('貨重', { min: 0 }),
  bulk_cbm: decimal('材積', { min: 0 }),
  // 長寬高尺寸（公分）× 件數；有填就自動算材積和件數
  bulk_dims: z.array(z.object({
    l: decimal('長', { positive: true, required: true }),
    w: decimal('寬', { positive: true, required: true }),
    h: decimal('高', { positive: true, required: true }),
    qty: int('件數', { min: 1, max: 1_000_000, required: true }),
  })).max(20).default([]),
  // 同一列並排各家廠商（范范、小小…）的價格；空白＝這家沒有報價
  costs: z.array(z.object({
    supplier_id: uuid('廠商'),
    pricing: z.enum(['per_kg', 'fixed']).default('fixed'),
    amount: decimal('廠商價格', { min: 0 }),
    currency: currency(),
    rate: decimal('匯率', { positive: true }),
  })).max(10).default([]),
  sell_pricing: z.enum(['per_kg', 'fixed']).default('fixed'),
  sell_price: decimal('賣價', { min: 0 }),
  sell_currency: currency(),
  notes: optText(2000),
});

const KEYS = ['inquiry_date', 'customer_id', 'product_name', 'direction', 'transport_mode', 'source', 'pickup_date', 'eta_date',
  'bulk_pieces', 'bulk_weight_kg', 'bulk_cbm', 'sell_price', 'sell_currency', 'notes', 'sell_pricing', 'sell_unit_price', 'bulk_dims'];

export async function saveQuickRow(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(rowSchema, input);
    if (d.eta_date && d.pickup_date && d.eta_date < d.pickup_date) throw new UserError('ETA 不能早於提貨時間');
    const withCost = canViewCost(user);
    const costs = withCost ? d.costs : [];
    if (new Set(costs.map((c) => c.supplier_id)).size !== costs.length) throw new UserError('同一家廠商只能填一個價格');

    // 有填尺寸：材積、件數用尺寸算
    const dt = dimsTotals(d.bulk_dims);
    const pieces = dt ? dt.pieces : d.bulk_pieces;
    const cbm = dt ? dt.cbm : d.bulk_cbm;
    const perKgSell = d.sell_pricing === 'per_kg';
    return tx(async (t) => {
      const customerId = await resolveCustomer(t, user, d.customer_id, d.customer_name, null, '快速報價表');
      // 每公斤賣價：先記單價，總金額等貨重確定後再算
      const vals = [d.inquiry_date, customerId, d.product_name, d.direction, d.transport_mode, d.source, d.pickup_date, d.eta_date,
        pieces, d.bulk_weight_kg, cbm, perKgSell ? null : d.sell_price, d.sell_currency, d.notes,
        d.sell_pricing, perKgSell ? d.sell_price : null, dt ? JSON.stringify(d.bulk_dims) : null];
      let inquiryId: string;
      let no: string;
      if (!id) {
        no = await nextNo(t, 'inquiry', d.inquiry_date);
        const row = await t.one<any>(
          `insert into inquiries (inquiry_no, ${KEYS.join(', ')}, created_by, updated_by)
           values ($1, ${KEYS.map((_, i) => `$${i + 2}`).join(', ')}, $${KEYS.length + 2}, $${KEYS.length + 2}) returning *`,
          [no, ...vals, user.id],
        );
        inquiryId = row.id;
        await audit(t, user, { action: 'create', entity: 'inquiry', id: inquiryId, summary: `快速報價表新增 ${no}：${d.product_name}`, after: row });
      } else {
        const before = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [id]);
        if (!before) throw new UserError('找不到這筆詢價');
        if (['cancelled', 'closed'].includes(before.status)) throw new UserError('這筆已取消或結案，不能再修改');
        const hasItems = await t.one('select 1 from cargo_items where inquiry_id = $1 limit 1', [id]);
        // 已經有逐件明細的，整批數量維持原值（改尺寸請到詳細頁）
        if (hasItems) { vals[8] = before.bulk_pieces; vals[9] = before.bulk_weight_kg; vals[10] = before.bulk_cbm; vals[16] = before.bulk_dims ? JSON.stringify(before.bulk_dims) : null; }
        const after = await t.one<any>(
          `update inquiries set ${KEYS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${KEYS.length + 2}, updated_at = now()
            where id = $1 returning *`,
          [id, ...vals, user.id],
        );
        inquiryId = id;
        no = after.inquiry_no;
        const c = changed(before, after, KEYS);
        if (c) await audit(t, user, { action: 'update', entity: 'inquiry', id, summary: `快速報價表修改 ${no}`, ...c });
      }

      if (perKgSell && d.sell_price != null) {
        const ch = await chargeableFor(t, inquiryId, null);
        const total = D(ch.chargeable_weight_kg).gt(0) ? D(d.sell_price).mul(D(ch.chargeable_weight_kg)).toFixed(2) : null;
        await t.q('update inquiries set sell_price = $2 where id = $1', [inquiryId, total]);
      }

      const quotes: Record<string, string> = {};
      for (const c of costs) {
        const sup = await t.one<{ name: string }>('select name from suppliers where id = $1 and deleted_at is null', [c.supplier_id]);
        if (!sup) throw new UserError('找不到廠商');
        const cur = await t.one<any>(
          `select * from supplier_quotes where inquiry_id = $1 and supplier_id = $2 and deleted_at is null and superseded_at is null
            order by created_at desc limit 1`,
          [inquiryId, c.supplier_id],
        );
        if (c.amount == null) {
          // 清空價格：拿掉這家的報價（可在資源回收筒復原）；已被成交案件採用的不能拿掉
          if (cur) {
            if (await t.one('select 1 from orders where supplier_quote_id = $1 and deleted_at is null', [cur.id])) {
              throw new UserError(`${sup.name} 的價格已被成交案件採用，不能清空`);
            }
            await t.q('update supplier_quotes set deleted_at = now() where id = $1', [cur.id]);
            await audit(t, user, { action: 'delete', entity: 'supplier_quote', id: cur.id, summary: `快速報價表清空 ${sup.name} 價格（${no}）`, before: cur });
          }
          continue;
        }
        const rate = c.currency === 'TWD' ? '1' : c.rate;
        if (!rate) throw new UserError(`請輸入 ${sup.name} 的 ${c.currency} 匯率`);
        // 單價、計價方式、幣別、匯率有變（每公斤的再加上計費重量有變）才另存新版本，舊版本保留
        // 在詳細頁用「每材積、每件」算的，這裡顯示成整筆；金額沒改就不動它
        const other = !!cur && !['per_kg', 'fixed'].includes(cur.pricing_method) && c.pricing === 'fixed';
        let same = !!cur && cur.currency === c.currency && D(cur.exchange_rate).eq(D(rate)) && (cur.pricing_method === c.pricing || other);
        if (same && c.pricing === 'fixed') same = D(cur.actual_total ?? cur.estimated_total).eq(D(c.amount));
        if (same && c.pricing === 'per_kg') {
          const ch = await chargeableFor(t, inquiryId, c.supplier_id);
          same = D(cur.unit_price).eq(D(c.amount)) && D(cur.charge_qty).eq(D(ch.chargeable_weight_kg));
        }
        if (same) { quotes[c.supplier_id] = cur.id; continue; }
        const w = await writeSupplierQuote(t, user, inquiryId, cur?.id ?? null, c.pricing === 'per_kg'
          ? {
            supplier_id: c.supplier_id, quote_date: d.inquiry_date, pricing_method: 'per_kg', unit_price: c.amount, charge_qty: '0', auto_qty: true,
            currency: c.currency, exchange_rate: rate, min_charge_amount: null, notes: '快速報價表輸入（每公斤單價）',
          }
          : {
            supplier_id: c.supplier_id, quote_date: d.inquiry_date, pricing_method: 'fixed', unit_price: c.amount, charge_qty: '1',
            currency: c.currency, exchange_rate: rate, min_charge_amount: '0', notes: '快速報價表輸入（整筆金額）',
          });
        quotes[c.supplier_id] = w.id;
      }

      // 其他「每公斤」的廠商報價（例如沒有成本權限的人改了貨重）：單價不變，總金額跟著新的計費重量另存新版本
      const perKg = await t.q<any>(
        `select * from supplier_quotes where inquiry_id = $1 and deleted_at is null and superseded_at is null and pricing_method = 'per_kg'
            and not (supplier_id = any($2::uuid[]))`,
        [inquiryId, costs.map((c) => c.supplier_id)],
      );
      for (const q of perKg) {
        const ch = await chargeableFor(t, inquiryId, q.supplier_id);
        if (D(q.charge_qty).eq(D(ch.chargeable_weight_kg))) continue;
        if (await t.one('select 1 from orders where supplier_quote_id = $1 and deleted_at is null', [q.id])) continue;
        await writeSupplierQuote(t, user, inquiryId, q.id, {
          supplier_id: q.supplier_id, quote_date: q.quote_date, pricing_method: 'per_kg', unit_price: q.unit_price, charge_qty: '0', auto_qty: true,
          currency: q.currency, exchange_rate: q.exchange_rate, base_fee: q.base_fee, extra_fees: q.extra_fees, extra_fee_note: q.extra_fee_note,
          min_charge_amount: null, notes: '貨重／材積改了，依新的計費重量重算',
        });
      }
      return { id: inquiryId, inquiry_no: no, quotes };
    });
  }, { message: '已儲存' });
}

// ───────────── 客戶答應了：直接成交 ─────────────
const dealSchema = z.object({
  supplier_id: uuid('合作廠商'),
  confirmed_date: reqDate('成交日期'),
  notes: optText(2000),
});

/**
 * 快速報價表按「客戶答應了」：合作廠商由使用者自己選（系統不會幫忙選）。
 * 已經有正式報價單就用報價單的最新版本；沒有的話用這一列的賣價自動建立一張（報價單功能藏起來也一樣），再轉成交案件，
 * 之後的出貨、客戶請款、廠商結帳都跟一般成交一樣。
 */
export async function dealFromQuick(inquiryId: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(dealSchema, input);
    if (!isUuid(inquiryId)) throw new UserError('找不到這筆貨');
    return tx(async (t) => {
      const inq = await t.one<any>('select * from inquiries where id = $1 and deleted_at is null for update', [inquiryId]);
      if (!inq) throw new UserError('找不到這筆貨');
      if (inq.status === 'cancelled') throw new UserError('這筆已經取消了，不能成交');
      if (await t.one('select 1 from orders where inquiry_id = $1 and deleted_at is null', [inquiryId])) throw new UserError('這筆已經成交過了');
      if (!await t.one('select 1 from suppliers where id = $1 and deleted_at is null', [d.supplier_id])) throw new UserError('找不到合作廠商');
      let q = await t.one<{ id: string; current_version: number }>(
        `select id, current_version from quotations where inquiry_id = $1 and deleted_at is null and status not in ('cancelled', 'rejected', 'expired')
          order by created_at desc limit 1`,
        [inquiryId],
      );
      if (!q) {
        const perKg = inq.sell_pricing === 'per_kg';
        if (perKg ? inq.sell_unit_price == null : inq.sell_price == null) throw new UserError('先填賣價（給客戶的價格）再按成交');
        const ch = await chargeableFor(t, inquiryId, null);
        if (perKg && !D(ch.chargeable_weight_kg).gt(0)) throw new UserError('先填貨重或尺寸，才算得出成交金額');
        const settings = await getSettings(t);
        const cur = inq.sell_currency as 'TWD' | 'CNY' | 'USD';
        const rate = cur === 'TWD' ? '1' : settings.default_rates[cur];
        if (!rate) throw new UserError(`請先到系統設定 → 一般設定填 ${cur} 的預設匯率`);
        const sq = await t.one<{ id: string }>(
          'select id from supplier_quotes where inquiry_id = $1 and supplier_id = $2 and deleted_at is null and superseded_at is null order by created_at desc limit 1',
          [inquiryId, d.supplier_id],
        );
        const r = await writeQuotation(t, user, null, inquiryId, {
          quote_date: d.confirmed_date, valid_until: null, customer_contact: null,
          pricing_method: perKg ? 'per_kg' : 'fixed', charge_qty: perKg ? ch.chargeable_weight_kg : '1', unit_price: String(perKg ? inq.sell_unit_price : inq.sell_price),
          extra_charges: [], discount: null, currency: cur, exchange_rate: rate, terms: settings.quotation.default_terms || null,
          customer_notes: null, internal_notes: '快速報價表按「客戶答應了」自動建立', selected_supplier_quote_id: sq?.id ?? null, change_note: null,
        }, canViewCost(user));
        q = { id: r.id, current_version: r.version };
      }
      const o = await writeOrder(t, user, q.id, { version_no: q.current_version, supplier_id: d.supplier_id, supplier_quote_id: null, confirmed_date: d.confirmed_date, notes: d.notes });
      const order = await t.one<{ order_no: string }>('select order_no from orders where id = $1', [o.id]);
      return { id: o.id, order_no: order!.order_no };
    });
  }, { message: '已成交' });
}

/**
 * 按了「複製給客戶」「用 LINE 傳」「存成圖片」：記下報給客戶的時間，狀態改成「等客戶回覆」。
 * 超過提醒天數客戶還沒答應、也沒說不要，就會出現在今日待辦和每天的 Email（再報一次會重新計算天數）。
 */
export async function markSentToCustomer(inquiryId: string) {
  return act(async () => {
    const user = await actionUser();
    if (!isUuid(inquiryId)) throw new UserError('找不到這筆貨');
    return tx(async (t) => {
      const inq = await t.one<any>('select id, inquiry_no, status from inquiries where id = $1 and deleted_at is null for update', [inquiryId]);
      if (!inq) throw new UserError('找不到這筆貨');
      if (!['pending_cost', 'costed', 'quoted', 'awaiting_customer'].includes(inq.status)) return { marked: false };
      await t.q(
        `update inquiries set customer_sent_at = now(), status = 'awaiting_customer',
            status_changed_at = case when status = 'awaiting_customer' then status_changed_at else now() end
          where id = $1`,
        [inquiryId],
      );
      if (inq.status !== 'awaiting_customer') {
        await audit(t, user, { action: 'status', entity: 'inquiry', id: inq.id, summary: `${inq.inquiry_no} 已報給客戶，等客戶回覆`, before: { status: inq.status }, after: { status: 'awaiting_customer' } });
      }
      return { marked: true };
    });
  });
}

/** 這位客戶之前的賣價（不是成本，沒有成本權限也看得到） */
export interface LastPrice {
  id: string;
  date: string;
  product_name: string;
  transport_mode: string;
  pricing: 'per_kg' | 'fixed';
  unit: string | null;
  total: string | null;
  currency: string;
  won: boolean;
  same_product: boolean;
}

/** 填客戶時顯示「上次賣這位客戶多少」：同品名的排前面，最多 3 筆 */
export async function customerLastPrices(customerName: string, productName: string, excludeId: string | null): Promise<ActionResult<LastPrice[]>> {
  try {
    await actionUser();
    const name = String(customerName ?? '').trim().slice(0, 120);
    const product = String(productName ?? '').trim().slice(0, 200);
    if (!name) return { ok: true, data: [] };
    const rows = await db.q<any>(
      `select i.id, i.inquiry_date::text as date, i.product_name, i.transport_mode, i.sell_pricing, i.sell_unit_price::text, i.sell_price::text, i.sell_currency,
              v.pricing_method as v_pricing, v.unit_price::text as v_unit, v.total_amount::text as v_total, v.currency as v_currency,
              exists (select 1 from orders o where o.inquiry_id = i.id and o.deleted_at is null) as won,
              ($2 <> '' and lower(i.product_name) = lower($2)) as same_product
         from inquiries i
         join customers c on c.id = i.customer_id
         left join lateral (
           select v.* from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
            where q.inquiry_id = i.id and q.deleted_at is null and q.status <> 'cancelled' order by q.created_at desc limit 1
         ) v on true
        where i.deleted_at is null and i.status <> 'cancelled' and lower(c.name) = lower($1) and ($3::uuid is null or i.id <> $3::uuid)
          and (i.sell_unit_price is not null or i.sell_price is not null or v.total_amount is not null)
        order by same_product desc, i.inquiry_date desc, i.created_at desc
        limit 3`,
      [name, product, isUuid(excludeId) ? excludeId : null],
    );
    const data: LastPrice[] = rows.map((r) => {
      const own = r.sell_pricing === 'per_kg' ? r.sell_unit_price != null : r.sell_price != null;
      const pricing: 'per_kg' | 'fixed' = own ? r.sell_pricing : r.v_pricing === 'per_kg' ? 'per_kg' : 'fixed';
      return {
        id: r.id, date: r.date, product_name: r.product_name, transport_mode: r.transport_mode, pricing,
        unit: pricing === 'per_kg' ? (own ? r.sell_unit_price : r.v_unit) : null,
        total: own ? r.sell_price : r.v_total,
        currency: own ? r.sell_currency : r.v_currency,
        won: r.won, same_product: r.same_product,
      };
    });
    return { ok: true, data };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: '讀取之前的價格失敗' };
  }
}

export interface SameDayRow { id: string; inquiry_no: string; created_by_name: string | null; weight_kg: string | null; won: boolean }

/** 重複提醒：同一位客戶、同一個品名、同一天的詢價已經有了嗎？（只提醒，照樣可以儲存） */
export async function sameDayRows(customerName: string, productName: string, date: string, excludeId: string | null): Promise<ActionResult<SameDayRow[]>> {
  try {
    await actionUser();
    const name = String(customerName ?? '').trim().slice(0, 120);
    const product = String(productName ?? '').trim().slice(0, 200);
    const d = String(date ?? '');
    if (!name || !product || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: true, data: [] };
    const rows = await db.q<SameDayRow>(
      `select i.id, i.inquiry_no, cu.display_name as created_by_name, coalesce((select sum(ci.total_weight_kg) from cargo_items ci where ci.inquiry_id = i.id), i.bulk_weight_kg)::text as weight_kg,
              exists (select 1 from orders o where o.inquiry_id = i.id and o.deleted_at is null) as won
         from inquiries i
         join customers c on c.id = i.customer_id
         left join users cu on cu.id = i.created_by
        where i.deleted_at is null and i.status <> 'cancelled' and lower(c.name) = lower($1) and lower(i.product_name) = lower($2)
          and i.inquiry_date = $3::date and ($4::uuid is null or i.id <> $4::uuid)
        order by i.created_at
        limit 5`,
      [name, product, d, isUuid(excludeId) ? excludeId : null],
    );
    return { ok: true, data: rows };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: '檢查重複失敗' };
  }
}
