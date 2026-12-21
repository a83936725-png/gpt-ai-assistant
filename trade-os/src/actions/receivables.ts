'use server';

import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser } from '@/lib/auth';
import { D } from '@/lib/calc';
import { addDays } from '@/lib/dates';
import { UserError } from '@/lib/errors';
import { recalcSettlement } from '@/lib/domain/accounting';
import { parse, z, reqText, optText, reqDecimal, optDate, reqDate, isUuid } from '@/lib/validate';

async function loadAr(t: Parameters<Parameters<typeof tx>[0]>[0], id: string) {
  const r = await t.one<any>(
    `select r.*, c.name as customer_name, c.payment_terms_days, i.status as inquiry_status,
            coalesce((select sum(amount) from payments p where p.receivable_id = r.id and p.voided_at is null), 0) as received
       from receivables r join customers c on c.id = r.customer_id join orders o on o.id = r.order_id join inquiries i on i.id = o.inquiry_id
      where r.id = $1 and r.deleted_at is null for update of r`,
    [id],
  );
  if (!r) throw new UserError('找不到這筆應收帳款');
  return r;
}

const billSchema = z.object({
  billed_date: reqDate('請款日期'),
  due_date: optDate('付款期限'),
  notes: optText(1000),
});

/** 使用者按下「已請款」：記錄請款日與付款期限（預設依客戶付款天數） */
export async function markBilled(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(billSchema, input);
    return tx(async (t) => {
      const r = await loadAr(t, id);
      const due = d.due_date ?? addDays(d.billed_date, Number(r.payment_terms_days || 0));
      if (due < d.billed_date) throw new UserError('付款期限不可早於請款日期');
      await t.q('update receivables set billed_date = $2, due_date = $3, notes = coalesce($4, notes), updated_at = now(), updated_by = $5 where id = $1',
        [id, d.billed_date, due, d.notes, user.id]);
      await audit(t, user, {
        action: 'bill', entity: 'receivable', id, summary: `${r.receivable_no} ${r.billed_date ? '修改請款資料' : '標記已請款'}：請款日 ${d.billed_date}、付款期限 ${due}`,
        before: { billed_date: r.billed_date, due_date: r.due_date }, after: { billed_date: d.billed_date, due_date: due },
      });
    });
  });
}

/** 請款單上的幾筆一起「標記已請款」（使用者按了才做；已經請款過的不動）。付款期限＝請款日 + 客戶付款天數 */
export async function markBilledMany(ids: string[], billedDate: string) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(z.object({ billed_date: reqDate('請款日期') }), { billed_date: billedDate });
    const list = [...new Set((Array.isArray(ids) ? ids : []).filter(isUuid))].slice(0, 100);
    if (!list.length) throw new UserError('沒有要標記的帳款');
    return tx(async (t) => {
      let n = 0;
      for (const id of list) {
        const r = await loadAr(t, id);
        if (r.billed_date) continue;
        const due = addDays(d.billed_date, Number(r.payment_terms_days || 0));
        await t.q('update receivables set billed_date = $2, due_date = $3, updated_at = now(), updated_by = $4 where id = $1', [id, d.billed_date, due, user.id]);
        await audit(t, user, {
          action: 'bill', entity: 'receivable', id, summary: `${r.receivable_no} 標記已請款（請款單）：請款日 ${d.billed_date}、付款期限 ${due}`,
          before: { billed_date: null, due_date: r.due_date }, after: { billed_date: d.billed_date, due_date: due },
        });
        n += 1;
      }
      if (!n) throw new UserError('這幾筆都已經標記過請款了');
      return { n };
    });
  });
}

export async function unmarkBilled(id: string, reason: string | undefined) {
  return act(async () => {
    const user = await actionUser();
    const why = reason?.trim();
    if (!why) throw new UserError('請輸入取消請款的原因');
    return tx(async (t) => {
      const r = await loadAr(t, id);
      if (!r.billed_date) throw new UserError('這筆尚未請款');
      if (D(r.received).gt(0)) throw new UserError('已有收款紀錄，請先作廢收款再取消請款');
      await t.q('update receivables set billed_date = null, due_date = null, updated_at = now(), updated_by = $2 where id = $1', [id, user.id]);
      await audit(t, user, { action: 'update', entity: 'receivable', id, summary: `${r.receivable_no} 取消請款：${why}`, before: { billed_date: r.billed_date, due_date: r.due_date }, after: { billed_date: null } });
    });
  });
}

const receiptSchema = z.object({
  amount: reqDecimal('收款金額', { positive: true }),
  paid_date: reqDate('收款日期'),
  method: optText(40),
  reference: optText(200),
  notes: optText(1000),
});

export async function recordReceipt(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(receiptSchema, input);
    return tx(async (t) => {
      const r = await loadAr(t, id);
      if (r.inquiry_status === 'cancelled') throw new UserError('案件已取消，不能收款');
      const outstanding = D(r.amount).sub(D(r.received));
      if (D(d.amount).gt(outstanding)) throw new UserError(`收款金額超過未收金額（未收 ${r.currency} ${outstanding.toFixed(2)}）`);
      const p = await t.one<{ id: string }>(
        `insert into payments (direction, receivable_id, amount, currency, paid_date, method, reference, notes, created_by)
         values ('in', $1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [id, d.amount, r.currency, d.paid_date, d.method, d.reference, d.notes, user.id],
      );
      const left = outstanding.sub(D(d.amount));
      await audit(t, user, {
        action: 'receive', entity: 'receivable', id,
        summary: `${r.receivable_no} 收款 ${r.currency} ${D(d.amount).toFixed(2)}（${d.paid_date}${d.method ? `・${d.method}` : ''}）${left.isZero() ? '，已全額收款' : `，尚未收 ${left.toFixed(2)}`}`,
        after: { payment_id: p!.id, amount: d.amount },
      });
      return { id: p!.id };
    });
  });
}

const adjustSchema = z.object({ amount: reqDecimal('應收金額', { min: 0 }), reason: reqText('調整原因', 500) });

export async function adjustReceivable(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(adjustSchema, input);
    return tx(async (t) => {
      const r = await loadAr(t, id);
      if (D(d.amount).lt(D(r.received))) throw new UserError('應收金額不可小於已收金額');
      if (D(d.amount).eq(D(r.amount))) throw new UserError('金額沒有變動');
      await t.q('update receivables set amount = $2, updated_at = now(), updated_by = $3 where id = $1', [id, d.amount, user.id]);
      await audit(t, user, { action: 'adjust', entity: 'receivable', id, summary: `${r.receivable_no} 調整應收金額：${d.reason}`, before: { amount: r.amount }, after: { amount: d.amount } });
    });
  });
}

const infoSchema = z.object({ planned_bill_date: optDate('預計請款日'), due_date: optDate('付款期限'), notes: optText(1000) });

export async function updateReceivableInfo(id: string, input: unknown) {
  return act(async () => {
    const user = await actionUser();
    const d = parse(infoSchema, input);
    return tx(async (t) => {
      const r = await loadAr(t, id);
      if (d.due_date && !r.billed_date) throw new UserError('請先標記已請款，再設定付款期限');
      await t.q('update receivables set planned_bill_date = $2, due_date = $3, notes = $4, updated_at = now(), updated_by = $5 where id = $1',
        [id, d.planned_bill_date, r.billed_date ? d.due_date : null, d.notes, user.id]);
      await audit(t, user, { action: 'update', entity: 'receivable', id, summary: `${r.receivable_no} 修改請款資料`,
        before: { planned_bill_date: r.planned_bill_date, due_date: r.due_date, notes: r.notes }, after: d });
    });
  });
}

/** 作廢收款或付款紀錄（保留紀錄，只是標記作廢） */
export async function voidPayment(paymentId: string, reason: string | undefined) {
  return act(async () => {
    const why = reason?.trim();
    if (!why) throw new UserError('請輸入作廢原因');
    const user0 = await actionUser();
    return tx(async (t) => {
      const p = await t.one<any>('select * from payments where id = $1 for update', [paymentId]);
      if (!p) throw new UserError('找不到這筆紀錄');
      if (p.voided_at) throw new UserError('這筆紀錄已經作廢');
      const user = p.direction === 'out' ? await actionUser({ cost: true }) : user0;
      // 已結案的案件：款項都對清了才結案，作廢會讓「已結案」和帳不一致，要先重新開啟案件
      const closed = p.direction === 'in'
        ? await t.one<any>(`select o.order_no from receivables r join orders o on o.id = r.order_id join inquiries i on i.id = o.inquiry_id where r.id = $1 and i.status = 'closed'`, [p.receivable_id])
        : await t.one<any>(
          `select o.order_no from settlement_items si join payables ap on ap.id = si.payable_id join orders o on o.id = ap.order_id
             join inquiries i on i.id = o.inquiry_id where si.settlement_id = $1 and i.status = 'closed' limit 1`, [p.settlement_id]);
      if (closed) throw new UserError(`${closed.order_no} 已結案，不能作廢這筆${p.direction === 'in' ? '收款' : '付款'}；要更正請先請管理者到成交案件按「重新開啟」`);
      await t.q('update payments set voided_at = now(), voided_by = $2, void_reason = $3 where id = $1', [paymentId, user.id, why]);
      if (p.direction === 'in') {
        await audit(t, user, { action: 'void', entity: 'receivable', id: p.receivable_id, summary: `作廢收款 ${p.currency} ${p.amount}（${p.paid_date}）：${why}`, before: { payment_id: p.id } });
      } else {
        await recalcSettlement(t, p.settlement_id);
        await audit(t, user, { action: 'void', entity: 'settlement', id: p.settlement_id, summary: `作廢付款 ${p.currency} ${p.amount}（${p.paid_date}）：${why}`, before: { payment_id: p.id } });
      }
    });
  });
}
