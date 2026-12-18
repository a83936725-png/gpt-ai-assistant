'use server';

/** 快速報價表：一列＝一筆詢價（仿「小三通報價.xlsx」），可以順便記下廠商成本與賣價 */
import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser, canViewCost } from '@/lib/auth';
import { D } from '@/lib/calc';
import { UserError } from '@/lib/errors';
import { nextNo } from '@/lib/numbering';
import { changed } from '@/lib/diff';
import { resolveCustomer } from '@/lib/domain/customers';
import { writeSupplierQuote } from '@/lib/domain/costs';
import { parse, z, reqText, optText, int, decimal, reqDate, optDate, oneOf, optUuid, uuid, currency } from '@/lib/validate';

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
  // 同一列並排各家廠商（范范、小小…）的價格；空白＝這家沒有報價
  costs: z.array(z.object({
    supplier_id: uuid('廠商'),
    amount: decimal('廠商價格', { min: 0 }),
    currency: currency(),
    rate: decimal('匯率', { positive: true }),
  })).max(10).default([]),
  sell_price: decimal('賣價', { min: 0 }),
  sell_currency: currency(),
  notes: optText(2000),
});

const KEYS = ['inquiry_date', 'customer_id', 'product_name', 'direction', 'transport_mode', 'source', 'pickup_date', 'eta_date',
  'bulk_pieces', 'bulk_weight_kg', 'bulk_cbm', 'sell_price', 'sell_currency', 'notes'];

export async function saveQuickRow(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(rowSchema, input);
    if (d.eta_date && d.pickup_date && d.eta_date < d.pickup_date) throw new UserError('ETA 不能早於提貨時間');
    const withCost = canViewCost(user);
    const costs = withCost ? d.costs : [];
    if (new Set(costs.map((c) => c.supplier_id)).size !== costs.length) throw new UserError('同一家廠商只能填一個價格');

    return tx(async (t) => {
      const customerId = await resolveCustomer(t, user, d.customer_id, d.customer_name, null, '快速報價表');
      const vals = [d.inquiry_date, customerId, d.product_name, d.direction, d.transport_mode, d.source, d.pickup_date, d.eta_date,
        d.bulk_pieces, d.bulk_weight_kg, d.bulk_cbm, d.sell_price, d.sell_currency, d.notes];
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
        if (hasItems) { vals[8] = before.bulk_pieces; vals[9] = before.bulk_weight_kg; vals[10] = before.bulk_cbm; }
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
        // 金額、幣別或匯率有變才另存新版本（舊版本保留）
        const same = cur && cur.currency === c.currency && D(cur.actual_total ?? cur.estimated_total).eq(D(c.amount)) && D(cur.exchange_rate).eq(D(rate));
        if (!same) {
          await writeSupplierQuote(t, user, inquiryId, cur?.id ?? null, {
            supplier_id: c.supplier_id, quote_date: d.inquiry_date, pricing_method: 'fixed', unit_price: c.amount, charge_qty: '1',
            currency: c.currency, exchange_rate: rate, min_charge_amount: '0', notes: '快速報價表輸入（整筆金額）',
          });
        }
      }
      return { id: inquiryId, inquiry_no: no };
    });
  }, { message: '已儲存' });
}
