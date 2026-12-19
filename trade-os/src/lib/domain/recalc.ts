import 'server-only';
import { db, tx, type Db } from '../db';
import { canViewCost, type SessionUser } from '../auth';
import { audit } from '../audit';
import { D } from '../calc';
import { chargeableFor, writeSupplierQuote } from './costs';

/**
 * 計費規則改了以後，還在詢價階段（沒做報價單、沒成交）的「每公斤」價格，總金額用新的計費重量重算：
 * - 廠商成本：每公斤單價不變，照新的計費重量另存新版本（舊版本保留）；只重算原本就是跟著計費重量算的那幾筆
 * - 賣價（每公斤）：總金額＝每公斤賣價 × 新的計費重量
 * 已經做了報價單或成交的不動（那時候的金額要留著）。modes＝null 代表所有運輸方式。回傳有改到的詢價筆數。
 */
export async function recalcOpenRows(t: Db, user: SessionUser, modes: string[] | null, reason: string): Promise<number> {
  const rows = await t.q<{ id: string; inquiry_no: string; sell_pricing: string | null; sell_unit_price: string | null; sell_price: string | null }>(
    `select i.id, i.inquiry_no, i.sell_pricing, i.sell_unit_price, i.sell_price from inquiries i
      where i.deleted_at is null and i.status in ('pending_cost', 'costed', 'awaiting_customer')
        and ($1::text[] is null or i.transport_mode = any($1::text[]))
        and not exists (select 1 from orders o where o.inquiry_id = i.id and o.deleted_at is null)
        and not exists (select 1 from quotations q where q.inquiry_id = i.id and q.deleted_at is null and q.status <> 'cancelled')
      order by i.inquiry_date, i.inquiry_no
      for update of i`,
    [modes],
  );
  let changedRows = 0;
  for (const r of rows) {
    let touched = false;
    if (r.sell_pricing === 'per_kg' && r.sell_unit_price != null) {
      const ch = await chargeableFor(t, r.id, null);
      const total = D(ch.chargeable_weight_kg).gt(0) ? D(r.sell_unit_price).mul(D(ch.chargeable_weight_kg)).toFixed(2) : null;
      const same = total == null ? r.sell_price == null : r.sell_price != null && D(r.sell_price).eq(D(total));
      if (!same) {
        await t.q('update inquiries set sell_price = $2 where id = $1', [r.id, total]);
        await audit(t, user, {
          action: 'update', entity: 'inquiry', id: r.id, summary: `${reason}：${r.inquiry_no} 賣價依新的計費重量 ${ch.chargeable_weight_kg} kg 重算`,
          before: { sell_price: r.sell_price }, after: { sell_price: total, chargeable_weight_kg: ch.chargeable_weight_kg },
        });
        touched = true;
      }
    }
    const quotes = await t.q<any>(
      `select * from supplier_quotes where inquiry_id = $1 and deleted_at is null and superseded_at is null and pricing_method = 'per_kg'
        order by created_at`,
      [r.id],
    );
    for (const q of quotes) {
      // 只重算「計費數量＝當時的計費重量」的（自動跟著重量算的）；手動填數量的不動
      const was = q.calc_snapshot?.chargeable_weight_kg;
      if (was == null || !D(q.charge_qty).eq(D(was))) continue;
      const ch = await chargeableFor(t, r.id, q.supplier_id);
      if (D(q.charge_qty).eq(D(ch.chargeable_weight_kg))) continue;
      await writeSupplierQuote(t, user, r.id, q.id, {
        supplier_id: q.supplier_id, quote_date: q.quote_date, pricing_method: 'per_kg', unit_price: q.unit_price, charge_qty: '0', auto_qty: true,
        currency: q.currency, exchange_rate: q.exchange_rate, base_fee: q.base_fee, extra_fees: q.extra_fees, extra_fee_note: q.extra_fee_note,
        min_charge_amount: null, notes: `${reason}，依新的計費重量重算`,
      });
      touched = true;
    }
    if (touched) changedRows++;
  }
  return changedRows;
}

const PENDING_KEY = 'rules_recalc';
const MAX_TRIES = 3;

/**
 * 系統更新時改了計費規則（例如海快改成照海運的算法），會留一個「待重算」記號（rules_recalc）。
 * 第一位有成本權限的人打開首頁或快速報價表時重算一次；出錯不影響頁面，下次再試，最多 3 次。
 */
export async function runPendingRecalc(user: SessionUser) {
  if (!canViewCost(user)) return;
  try {
    const flag = await db.one<{ value: any }>('select value from system_settings where key = $1', [PENDING_KEY]);
    if (!flag || (flag.value?.tries ?? 0) >= MAX_TRIES) return;
    await tx(async (t) => {
      await t.q('select pg_advisory_xact_lock(hashtext($1))', [PENDING_KEY]);
      const again = await t.one<{ value: any }>('select value from system_settings where key = $1', [PENDING_KEY]);
      if (!again) return;
      const modes = Array.isArray(again.value?.modes) ? again.value.modes.map(String) : null;
      const reason = String(again.value?.reason || '計費規則改了');
      const n = await recalcOpenRows(t, user, modes, reason);
      await t.q('delete from system_settings where key = $1', [PENDING_KEY]);
      await audit(t, user, { action: 'update', entity: 'setting', summary: `${reason}：重算還沒報價、沒成交的 ${modes ? modes.join('、') : '全部'}詢價，共 ${n} 筆有變動` });
    });
  } catch (err) {
    console.error('[recalc] 依新的計費規則重算失敗', err);
    try {
      await db.q(
        `update system_settings set value = value || jsonb_build_object('tries', coalesce((value->>'tries')::int, 0) + 1, 'error', $2::text), updated_at = now()
          where key = $1`,
        [PENDING_KEY, String((err as Error)?.message ?? err).slice(0, 200)],
      );
    } catch { /* 記錄失敗也不影響頁面 */ }
  }
}
