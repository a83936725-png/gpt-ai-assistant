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
import { parse, z, reqText, optText, int, decimal, reqDate, optDate, oneOf, optUuid, currency } from '@/lib/validate';

const rowSchema = z.object({
  inquiry_date: reqDate('詢價時間'),
  customer_id: optUuid(),
  customer_name: optText(120),
  product_name: reqText('品名', 200),
  direction: oneOf('進口／出口', ['import', 'export'] as const),
  transport_mode: reqText('運輸方式', 30),
  source: oneOf('詢價來源', ['line', 'teams', 'phone', 'other'] as const),
  supplier_id: optUuid(),
  pickup_date: optDate('提貨時間'),
  eta_date: optDate('ETA'),
  bulk_pieces: int('件數', { min: 1, max: 1_000_000 }),
  bulk_weight_kg: decimal('貨重', { min: 0 }),
  bulk_cbm: decimal('材積', { min: 0 }),
  cost: decimal('成本', { min: 0 }),
  cost_currency: currency(),
  cost_rate: decimal('匯率', { positive: true }),
  sell_price: decimal('賣價', { min: 0 }),
  sell_currency: currency(),
  notes: optText(2000),
});

const KEYS = ['inquiry_date', 'customer_id', 'product_name', 'direction', 'transport_mode', 'source', 'supplier_id', 'pickup_date', 'eta_date',
  'bulk_pieces', 'bulk_weight_kg', 'bulk_cbm', 'sell_price', 'sell_currency', 'notes'];

export async function saveQuickRow(id: string | null, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(rowSchema, input);
    if (d.eta_date && d.pickup_date && d.eta_date < d.pickup_date) throw new UserError('ETA 不能早於提貨時間');
    const withCost = canViewCost(user) && d.cost != null;
    if (withCost && !d.supplier_id) throw new UserError('要記成本，請先選廠商（范范、小小…）');
    const rate = d.cost_currency === 'TWD' ? '1' : d.cost_rate;
    if (withCost && !rate) throw new UserError(`請輸入 ${d.cost_currency} 匯率`);

    return tx(async (t) => {
      const customerId = await resolveCustomer(t, user, d.customer_id, d.customer_name, null, '快速報價表');
      if (d.supplier_id && !(await t.one('select 1 from suppliers where id = $1 and deleted_at is null', [d.supplier_id]))) throw new UserError('找不到廠商');
      const vals = [d.inquiry_date, customerId, d.product_name, d.direction, d.transport_mode, d.source, d.supplier_id, d.pickup_date, d.eta_date,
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
        if (hasItems) { vals[9] = before.bulk_pieces; vals[10] = before.bulk_weight_kg; vals[11] = before.bulk_cbm; }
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

      if (withCost) {
        // 同一家廠商：金額或幣別有變才另存新版本（舊版本保留）
        const cur = await t.one<any>(
          `select * from supplier_quotes where inquiry_id = $1 and supplier_id = $2 and deleted_at is null and superseded_at is null
            order by created_at desc limit 1`,
          [inquiryId, d.supplier_id],
        );
        const same = cur && cur.currency === d.cost_currency && D(cur.actual_total ?? cur.estimated_total).eq(D(d.cost!))
          && D(cur.exchange_rate).eq(D(rate!));
        if (!same) {
          await writeSupplierQuote(t, user, inquiryId, cur?.id ?? null, {
            supplier_id: d.supplier_id!, quote_date: d.inquiry_date, pricing_method: 'fixed', unit_price: d.cost!, charge_qty: '1',
            currency: d.cost_currency, exchange_rate: rate!, min_charge_amount: '0', notes: '快速報價表輸入（整筆金額）',
          });
        }
      }
      return { id: inquiryId, inquiry_no: no };
    });
  }, { message: '已儲存' });
}
