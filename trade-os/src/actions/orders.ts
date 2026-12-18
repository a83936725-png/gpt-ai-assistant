'use server';

import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser, canViewCost } from '@/lib/auth';
import { cargoLine, D, money } from '@/lib/calc';
import { INQUIRY_STATUS } from '@/lib/constants';
import { UserError } from '@/lib/errors';
import { changed } from '@/lib/diff';
import { recalcSettlement, syncAccounting } from '@/lib/domain/accounting';
import {
  parse, z, reqText, optText, int, decimal, reqDecimal, optDate, oneOf,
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

const shipmentSchema = z.object({
  expected_ship_date: optDate('預計出貨日期'),
  actual_ship_date: optDate('實際出貨日期'),
  expected_arrival_date: optDate('預計到貨日期'),
  actual_arrival_date: optDate('實際到貨日期'),
  pre_shipment_notes: optText(3000),
  import_confirmation: optText(1000),
  customs_status: optText(1000),
  tracking_no: optText(200),
  cost_currency: oneOf('成本幣別', ['TWD', 'CNY', 'USD'] as const),
  cost_rate: reqDecimal('成本匯率', { positive: true }),
  actual_freight: decimal('實際運費', { min: 0 }),
  extra_cost: decimal('額外成本'),
  extra_cost_note: optText(500),
  sales_rate: reqDecimal('銷售匯率', { positive: true }),
  actual_sales_amount: decimal('實際銷售金額', { min: 0 }),
  notes: optText(3000),
  items: z.array(itemSchema).max(100).default([]),
});

const SHIP_COLS = ['expected_ship_date', 'actual_ship_date', 'expected_arrival_date', 'actual_arrival_date', 'pre_shipment_notes', 'import_confirmation',
  'customs_status', 'tracking_no', 'cost_currency', 'cost_rate', 'actual_freight', 'extra_cost', 'extra_cost_note', 'sales_rate', 'actual_sales_amount', 'notes'] as const;

export async function saveShipment(orderId: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(shipmentSchema, input);
    if (d.actual_arrival_date && !d.actual_ship_date) throw new UserError('請先填寫實際出貨日期');
    if (d.actual_ship_date && d.actual_arrival_date && d.actual_arrival_date < d.actual_ship_date) throw new UserError('實際到貨日期不可早於出貨日期');
    return tx(async (t) => {
      const o = await t.one<any>(
        `select o.*, i.status, i.id as inquiry_id, i.inquiry_no from orders o join inquiries i on i.id = o.inquiry_id where o.id = $1 and o.deleted_at is null for update of o`, [orderId],
      );
      if (!o) throw new UserError('找不到成交案件');
      if (o.status === 'cancelled') throw new UserError('此案件已取消');
      if (o.status === 'closed') throw new UserError('此案件已結案，如需修改請先重新開啟');
      if (o.sales_currency === 'TWD' && D(d.sales_rate).cmp(1) !== 0) throw new UserError('台幣銷售的匯率必須是 1');
      const before = await t.one<any>('select * from shipments where order_id = $1 for update', [orderId]);
      if (!before) throw new UserError('找不到出貨紀錄');
      if (!canViewCost(user)) {
        // 沒有成本權限的人看不到、也不能改成本欄位
        Object.assign(d, {
          cost_currency: before.cost_currency, cost_rate: before.cost_rate, actual_freight: before.actual_freight,
          extra_cost: before.extra_cost, extra_cost_note: before.extra_cost_note,
        });
      }
      if (d.cost_currency === 'TWD' && D(d.cost_rate).cmp(1) !== 0) throw new UserError('台幣成本的匯率必須是 1');

      // 帳務保護：已請款／已收款、已鎖定結帳的金額不能直接改
      const ar = await t.one<any>(`select r.*, coalesce((select sum(amount) from payments p where p.receivable_id = r.id and p.voided_at is null), 0) as received
        from receivables r where r.order_id = $1 and r.deleted_at is null`, [orderId]);
      const ap = await t.one<any>(`select p.*, s.status as st_status, s.id as st_id, si.id as item_id from payables p
        left join settlement_items si on si.payable_id = p.id left join settlements s on s.id = si.settlement_id where p.order_id = $1 and p.deleted_at is null`, [orderId]);
      const salesChanged = D(before.actual_sales_amount ?? '-1').cmp(D(d.actual_sales_amount ?? '-1')) !== 0 || D(before.sales_rate).cmp(d.sales_rate) !== 0;
      if (ar && salesChanged && (ar.billed_date || D(ar.received).gt(0))) {
        throw new UserError('這筆已經請款或收款，實際銷售金額請到「客戶請款」修改應收金額（會保留修改紀錄）');
      }
      const costChanged = before.cost_currency !== d.cost_currency || D(before.cost_rate).cmp(d.cost_rate) !== 0
        || D(before.actual_freight ?? '-1').cmp(D(d.actual_freight ?? '-1')) !== 0 || D(before.extra_cost).cmp(D(d.extra_cost)) !== 0;
      if (ap?.st_status === 'locked' && costChanged) {
        throw new UserError('這筆的廠商結帳單已鎖定，金額差異請在結帳單用「金額調整」記錄');
      }
      if (!d.actual_ship_date && before.actual_ship_date && (ar || ap)) {
        if (ar?.billed_date || D(ar?.received ?? 0).gt(0) || ap?.item_id) throw new UserError('已進入請款或結帳，不能清除實際出貨日期');
      }

      const values = SHIP_COLS.map((k) => (k === 'extra_cost' ? d.extra_cost ?? 0 : (d as any)[k]));
      const after = await t.one<any>(
        `update shipments set ${SHIP_COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${SHIP_COLS.length + 2}, updated_at = now()
          where order_id = $1 returning *`,
        [orderId, ...values, user.id],
      );
      // 實際出貨明細
      const beforeItems = await t.q<any>('select name, length_cm, width_cm, height_cm, unit_weight_kg, quantity from shipment_items where shipment_id = $1 order by line_no', [after.id]);
      await t.q('delete from shipment_items where shipment_id = $1', [after.id]);
      let n = 0;
      for (const it of d.items) {
        n += 1;
        const line = cargoLine(it);
        await t.q(
          `insert into shipment_items (shipment_id, line_no, name, packaging, length_cm, width_cm, height_cm, unit_weight_kg, quantity, unit_cbm, total_cbm, total_weight_kg, notes)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [after.id, n, it.name, it.packaging, it.length_cm, it.width_cm, it.height_cm, it.unit_weight_kg, it.quantity, line.unit_cbm, line.total_cbm, line.total_weight_kg, it.notes],
        );
      }
      const c = changed(before, after, [...SHIP_COLS]) ?? { before: {}, after: {} };
      if (JSON.stringify(beforeItems.map((x) => [x.name, D(x.length_cm).toString(), D(x.width_cm).toString(), D(x.height_cm).toString(), D(x.unit_weight_kg).toString(), x.quantity]))
        !== JSON.stringify(d.items.map((x) => [x.name, D(x.length_cm).toString(), D(x.width_cm).toString(), D(x.height_cm).toString(), D(x.unit_weight_kg).toString(), x.quantity]))) {
        (c.before as any).items = beforeItems; (c.after as any).items = d.items;
      }
      if (Object.keys(c.after).length) await audit(t, user, { action: 'update', entity: 'shipment', id: after.id, summary: `更新出貨資料（${o.order_no}）`, ...c });

      // 狀態自動前進（不會倒退）
      let status = o.status;
      if (d.actual_arrival_date) status = 'arrived';
      else if (d.actual_ship_date) status = 'shipped';
      else if (['shipped', 'arrived'].includes(o.status)) status = 'shipping';
      if (status !== o.status) {
        await t.q('update inquiries set status = $2, status_changed_at = now(), updated_at = now() where id = $1', [o.inquiry_id, status]);
        await audit(t, user, { action: 'status', entity: 'inquiry', id: o.inquiry_id, summary: `${o.order_no} 狀態：${INQUIRY_STATUS[o.status].label} → ${INQUIRY_STATUS[status].label}`, before: { status: o.status }, after: { status } });
      }

      // 已出貨 → 建立／同步應收與應付（不會自動標記已請款）
      if (d.actual_ship_date) {
        await syncAccounting(t, orderId, user);
        if (ap?.item_id && ap.st_status === 'draft') {
          const p = await t.one<any>('select * from payables where id = $1', [ap.id]);
          await t.q('update settlement_items set amount = $2, freight_amount = $3, extra_amount = $4 where id = $1', [ap.item_id, p.amount, p.freight_amount, p.extra_amount]);
          await recalcSettlement(t, ap.st_id);
        }
      }
      return { status };
    });
  });
}

export async function setOrderStage(orderId: string, stage: string) {
  return act(async () => {
    const user = await actionUser();
    if (!['won', 'to_ship', 'shipping'].includes(stage)) throw new UserError('已出貨／已到貨請填寫實際日期');
    return tx(async (t) => {
      const o = await t.one<any>('select o.order_no, i.id as inquiry_id, i.status from orders o join inquiries i on i.id = o.inquiry_id where o.id = $1 and o.deleted_at is null for update of i', [orderId]);
      if (!o) throw new UserError('找不到成交案件');
      if (!['won', 'to_ship', 'shipping'].includes(o.status)) throw new UserError(`目前狀態為「${INQUIRY_STATUS[o.status].label}」，不能改回出貨前的狀態`);
      await t.q('update inquiries set status = $2, status_changed_at = now(), updated_at = now() where id = $1', [o.inquiry_id, stage]);
      await audit(t, user, { action: 'status', entity: 'inquiry', id: o.inquiry_id, summary: `${o.order_no} 狀態：${INQUIRY_STATUS[o.status].label} → ${INQUIRY_STATUS[stage].label}`, before: { status: o.status }, after: { status: stage } });
    });
  });
}

/** 結案前檢查：客戶已收齊款項、廠商帳款已結帳並付清 */
export async function closeOrder(orderId: string) {
  return act(async () => {
    const user = await actionUser();
    return tx(async (t) => {
      const o = await t.one<any>('select o.*, i.id as inquiry_id, i.status from orders o join inquiries i on i.id = o.inquiry_id where o.id = $1 and o.deleted_at is null for update of o', [orderId]);
      if (!o) throw new UserError('找不到成交案件');
      if (!['shipped', 'arrived'].includes(o.status)) throw new UserError('案件需「已出貨」或「已到貨」才能結案');
      const missing: string[] = [];
      const ar = await t.one<any>(`select r.amount, coalesce((select sum(amount) from payments p where p.receivable_id = r.id and p.voided_at is null), 0) as received
        from receivables r where r.order_id = $1 and r.deleted_at is null`, [orderId]);
      if (!ar) missing.push('尚未建立應收帳款');
      else if (D(ar.received).lt(D(ar.amount))) missing.push(`客戶尚未收齊（未收 ${money(D(ar.amount).sub(D(ar.received))).toFixed(2)}）`);
      const ap = await t.one<any>(`select p.id, s.id as st_id, s.status, s.total_amount,
          coalesce((select sum(amount) from payments x where x.settlement_id = s.id and x.voided_at is null), 0) as paid
        from payables p left join settlement_items si on si.payable_id = p.id left join settlements s on s.id = si.settlement_id
        where p.order_id = $1 and p.deleted_at is null`, [orderId]);
      if (!ap) missing.push('尚未建立應付帳款');
      else if (!ap.st_id) missing.push('廠商帳款尚未進入結帳單');
      else if (D(ap.paid).lt(D(ap.total_amount))) missing.push('該期廠商結帳單尚未付清');
      if (missing.length) throw new UserError(`還不能結案：${missing.join('；')}`);
      await t.q("update inquiries set status = 'closed', status_changed_at = now(), updated_at = now() where id = $1", [o.inquiry_id]);
      await t.q('update orders set closed_at = now(), updated_by = $2, updated_at = now() where id = $1', [orderId, user.id]);
      await audit(t, user, { action: 'close', entity: 'order', id: orderId, summary: `${o.order_no} 結案`, before: { status: o.status }, after: { status: 'closed' } });
    });
  });
}

export async function reopenOrder(orderId: string) {
  return act(async () => {
    const user = await actionUser({ admin: true });
    return tx(async (t) => {
      const o = await t.one<any>(`select o.*, i.id as inquiry_id, i.status, sh.actual_arrival_date from orders o join inquiries i on i.id = o.inquiry_id
        join shipments sh on sh.order_id = o.id where o.id = $1 and o.deleted_at is null for update of o`, [orderId]);
      if (!o || o.status !== 'closed') throw new UserError('只有已結案的案件可以重新開啟');
      const status = o.actual_arrival_date ? 'arrived' : 'shipped';
      await t.q('update inquiries set status = $2, status_changed_at = now(), updated_at = now() where id = $1', [o.inquiry_id, status]);
      await t.q('update orders set closed_at = null, updated_at = now() where id = $1', [orderId]);
      await audit(t, user, { action: 'reopen', entity: 'order', id: orderId, summary: `${o.order_no} 重新開啟`, before: { status: 'closed' }, after: { status } });
    });
  });
}

export async function cancelOrder(orderId: string, reason?: string) {
  return act(async () => {
    const user = await actionUser();
    return tx(async (t) => {
      const o = await t.one<any>('select o.*, i.id as inquiry_id, i.status from orders o join inquiries i on i.id = o.inquiry_id where o.id = $1 and o.deleted_at is null for update of o', [orderId]);
      if (!o) throw new UserError('找不到成交案件');
      if (['closed', 'cancelled'].includes(o.status)) throw new UserError('此案件已結案或已取消');
      const ar = await t.one<any>(`select r.id, r.billed_date, (select count(*)::int from payments p where p.receivable_id = r.id and p.voided_at is null) as pays
        from receivables r where r.order_id = $1 and r.deleted_at is null`, [orderId]);
      if (ar && (ar.billed_date || ar.pays)) throw new UserError('已經向客戶請款或收款，不能直接取消；請先處理請款紀錄');
      const ap = await t.one<any>('select p.id, si.id as item_id from payables p left join settlement_items si on si.payable_id = p.id where p.order_id = $1 and p.deleted_at is null', [orderId]);
      if (ap?.item_id) throw new UserError('已進入廠商結帳單，不能直接取消；請先從結帳單移除');
      if (ar) await t.q('update receivables set deleted_at = now() where id = $1', [ar.id]);
      if (ap) await t.q('update payables set deleted_at = now() where id = $1', [ap.id]);
      await t.q("update inquiries set status = 'cancelled', lost_reason = $2, status_changed_at = now(), updated_at = now() where id = $1", [o.inquiry_id, reason?.slice(0, 500) || null]);
      await t.q("update quotations set status = 'cancelled', updated_at = now() where id = $1", [o.quotation_id]);
      await audit(t, user, { action: 'status', entity: 'order', id: orderId, summary: `${o.order_no} 取消${reason ? `：${reason}` : ''}（相關應收應付一併移除）`, before: { status: o.status }, after: { status: 'cancelled' } });
    });
  });
}
