'use server';

import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser } from '@/lib/auth';
import { D } from '@/lib/calc';
import { UserError } from '@/lib/errors';
import { generateSettlements, recalcSettlement } from '@/lib/domain/accounting';
import { parse, z, reqText, optText, reqDecimal, decimal, optDate, reqDate, month, uuid, optUuid } from '@/lib/validate';

type T = Parameters<Parameters<typeof tx>[0]>[0];

async function loadSt(t: T, id: string) {
  const s = await t.one<any>(
    `select s.*, sup.name as supplier_name,
            coalesce((select sum(amount) from payments p where p.settlement_id = s.id and p.voided_at is null), 0) as paid
       from settlements s join suppliers sup on sup.id = s.supplier_id where s.id = $1 and s.deleted_at is null for update of s`,
    [id],
  );
  if (!s) throw new UserError('找不到結帳單');
  return s;
}
const draftOnly = (s: any) => { if (s.status === 'locked') throw new UserError('結帳單已鎖定，不能再修改。如需修改請由管理者先解除鎖定。'); };

/** 產生（或重新整理草稿）某廠商某月份的結帳單 */
export async function generate(input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(z.object({ supplier_id: uuid('廠商'), period: month('結帳月份') }), input);
    return tx(async (t) => {
      await t.q('select pg_advisory_xact_lock(727002, hashtext($1))', [`${d.supplier_id}:${d.period}`]);
      const r = await generateSettlements(t, user, d.supplier_id, d.period);
      if (!r.results.length) throw new UserError(`${d.period} 這個期間（${r.start} ~ ${r.end}）沒有待結帳的出貨`);
      return r;
    });
  });
}

const reconcileSchema = z.object({ supplier_stated_amount: decimal('廠商對帳金額'), reconcile_note: optText(1000) });

export async function reconcile(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(reconcileSchema, input);
    return tx(async (t) => {
      const s = await loadSt(t, id);
      draftOnly(s);
      const status = d.supplier_stated_amount === null ? 'pending' : D(d.supplier_stated_amount).eq(D(s.total_amount)) ? 'matched' : 'difference';
      await t.q('update settlements set supplier_stated_amount = $2, reconcile_note = $3, reconcile_status = $4, updated_at = now(), updated_by = $5 where id = $1',
        [id, d.supplier_stated_amount, d.reconcile_note, status, user.id]);
      const diff = d.supplier_stated_amount === null ? null : D(d.supplier_stated_amount).sub(D(s.total_amount)).toFixed(2);
      await audit(t, user, {
        action: 'reconcile', entity: 'settlement', id,
        summary: `${s.settlement_no} 對帳：廠商金額 ${d.supplier_stated_amount ?? '未填'}，系統金額 ${s.total_amount}${diff && diff !== '0.00' ? `，差額 ${diff}` : '，相符'}`,
        before: { supplier_stated_amount: s.supplier_stated_amount, reconcile_status: s.reconcile_status }, after: { supplier_stated_amount: d.supplier_stated_amount, reconcile_status: status },
      });
      return { status };
    });
  });
}

const adjSchema = z.object({ amount: reqDecimal('調整金額'), reason: reqText('調整原因', 500), settlement_item_id: optUuid() });

/** 金額調整：只能新增，不能修改或刪除（保留完整紀錄）；要更正就再加一筆反向調整 */
export async function addAdjustment(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(adjSchema, input);
    if (D(d.amount).isZero()) throw new UserError('調整金額不可為 0');
    return tx(async (t) => {
      // 草稿、已鎖定都可以加調整（只能新增、會留紀錄）；鎖定後明細不能改，差額就用調整記錄，不必解除鎖定
      const s = await loadSt(t, id);
      if (d.settlement_item_id) {
        const it = await t.one<any>(
          `select si.id, o.order_no, i.status from settlement_items si join payables ap on ap.id = si.payable_id
             join orders o on o.id = ap.order_id join inquiries i on i.id = o.inquiry_id
            where si.id = $1 and si.settlement_id = $2`, [d.settlement_item_id, id]);
        if (!it) throw new UserError('找不到這筆明細');
        if (it.status === 'closed') throw new UserError(`${it.order_no} 已結案，不能再調整；要更正請先請管理者重新開啟案件`);
      }
      await t.q('insert into settlement_adjustments (settlement_id, settlement_item_id, amount, reason, created_by) values ($1, $2, $3, $4, $5)',
        [id, d.settlement_item_id, d.amount, d.reason, user.id]);
      await recalcSettlement(t, id);
      await audit(t, user, { action: 'adjust', entity: 'settlement', id, summary: `${s.settlement_no}${s.status === 'locked' ? '（已鎖定）' : ''} 金額調整 ${s.currency} ${D(d.amount).toFixed(2)}：${d.reason}` });
    });
  });
}

/** 從草稿移除一筆明細（該筆應付會回到「待結帳」，下次可以放到其他月份） */
export async function removeItem(id: string, itemId: string, reason: string | undefined) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const why = reason?.trim();
    if (!why) throw new UserError('請輸入移除原因');
    return tx(async (t) => {
      const s = await loadSt(t, id);
      draftOnly(s);
      const it = await t.one<any>('select * from settlement_items where id = $1 and settlement_id = $2', [itemId, id]);
      if (!it) throw new UserError('找不到這筆明細');
      const adj = await t.one('select 1 from settlement_adjustments where settlement_item_id = $1 limit 1', [itemId]);
      if (adj) throw new UserError('這筆明細有金額調整紀錄，不能移除（可加一筆反向調整）');
      await t.q('delete from settlement_items where id = $1', [itemId]);
      await recalcSettlement(t, id);
      await audit(t, user, { action: 'update', entity: 'settlement', id, summary: `${s.settlement_no} 移除明細 ${it.snapshot?.order_no ?? ''}（${s.currency} ${it.amount}）：${why}`, before: { item: it.snapshot, amount: it.amount } });
    });
  });
}

export async function lockSettlement(id: string) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    return tx(async (t) => {
      const s = await loadSt(t, id);
      draftOnly(s);
      const n = await t.one<{ n: number }>('select count(*)::int as n from settlement_items where settlement_id = $1', [id]);
      if (!n?.n) throw new UserError('結帳單沒有任何明細，不能鎖定');
      await t.q("update settlements set status = 'locked', locked_at = now(), locked_by = $2, updated_at = now(), updated_by = $2 where id = $1", [id, user.id]);
      await audit(t, user, { action: 'lock', entity: 'settlement', id, summary: `${s.settlement_no} 鎖定結帳（${s.currency} ${s.total_amount}，對帳：${s.reconcile_status}）` });
    });
  });
}

export async function unlockSettlement(id: string, reason: string | undefined) {
  return act(async () => {
    const user = await actionUser({ cost: true, admin: true });
    const why = reason?.trim();
    if (!why) throw new UserError('請輸入解除鎖定的原因');
    return tx(async (t) => {
      const s = await loadSt(t, id);
      if (s.status !== 'locked') throw new UserError('結帳單沒有鎖定');
      if (D(s.paid).gt(0)) throw new UserError('已有付款紀錄，請先作廢付款再解除鎖定');
      await t.q("update settlements set status = 'draft', locked_at = null, locked_by = null, updated_at = now(), updated_by = $2 where id = $1", [id, user.id]);
      await audit(t, user, { action: 'unlock', entity: 'settlement', id, summary: `${s.settlement_no} 解除鎖定：${why}` });
    });
  });
}

const paySchema = z.object({
  amount: reqDecimal('付款金額', { positive: true }),
  paid_date: reqDate('付款日期'),
  method: optText(40),
  reference: optText(200),
  notes: optText(1000),
});

export async function recordSettlementPayment(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(paySchema, input);
    return tx(async (t) => {
      const s = await loadSt(t, id);
      if (s.status !== 'locked') throw new UserError('請先確認金額並「鎖定結帳」後再付款');
      const unpaid = D(s.total_amount).sub(D(s.paid));
      if (D(d.amount).gt(unpaid)) throw new UserError(`付款金額超過未付金額（未付 ${s.currency} ${unpaid.toFixed(2)}）`);
      await t.q(
        `insert into payments (direction, settlement_id, amount, currency, paid_date, method, reference, notes, created_by)
         values ('out', $1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, d.amount, s.currency, d.paid_date, d.method, d.reference, d.notes, user.id],
      );
      const left = unpaid.sub(D(d.amount));
      await audit(t, user, {
        action: 'pay', entity: 'settlement', id,
        summary: `${s.settlement_no} 付款給 ${s.supplier_name} ${s.currency} ${D(d.amount).toFixed(2)}（${d.paid_date}）${left.isZero() ? '，已全額付清' : `，尚未付 ${left.toFixed(2)}`}`,
      });
    });
  });
}

const infoSchema = z.object({ due_date: optDate('付款期限'), notes: optText(2000) });

export async function updateSettlementInfo(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const d = parse(infoSchema, input);
    return tx(async (t) => {
      const s = await loadSt(t, id);
      await t.q('update settlements set due_date = $2, notes = $3, updated_at = now(), updated_by = $4 where id = $1', [id, d.due_date, d.notes, user.id]);
      await audit(t, user, { action: 'update', entity: 'settlement', id, summary: `${s.settlement_no} 修改付款期限／備註`, before: { due_date: s.due_date, notes: s.notes }, after: d });
    });
  });
}

/** 刪除草稿結帳單（明細會回到待結帳）；有調整或付款紀錄時不能刪 */
export async function deleteDraftSettlement(id: string, reason: string | undefined) {
  return act(async () => {
    const user = await actionUser({ cost: true });
    const why = reason?.trim();
    if (!why) throw new UserError('請輸入刪除原因');
    return tx(async (t) => {
      const s = await loadSt(t, id);
      draftOnly(s);
      const adj = await t.one('select 1 from settlement_adjustments where settlement_id = $1 limit 1', [id]);
      if (adj) throw new UserError('結帳單有金額調整紀錄，不能刪除');
      const pay = await t.one('select 1 from payments where settlement_id = $1 limit 1', [id]);
      if (pay) throw new UserError('結帳單有付款紀錄，不能刪除');
      await t.q('delete from settlement_items where settlement_id = $1', [id]);
      await t.q('update settlements set deleted_at = now(), items_total = 0, total_amount = 0, updated_by = $2 where id = $1', [id, user.id]);
      await audit(t, user, { action: 'delete', entity: 'settlement', id, summary: `刪除草稿結帳單 ${s.settlement_no}：${why}` });
    });
  });
}
