'use client';

import { useState } from 'react';
import { adjustReceivable, markBilled, recordReceipt, unmarkBilled, updateReceivableInfo, voidPayment } from '@/actions/receivables';
import { D } from '@/lib/calc';
import { Button, Field, Input, Textarea } from './ui';
import { ActionButton, ErrorText, Modal, useAction } from './client';
import { DateQuick, NumberQuick, Segmented, todayTaipei } from './quick';

export const PAY_METHODS: [string, string][] = [['匯款', '匯款'], ['現金', '現金'], ['支票', '支票'], ['支付寶', '支付寶'], ['微信', '微信'], ['其他', '其他']];

function addDays(base: string, n: number) {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 標記已請款：請款日（今天）＋付款期限（依客戶付款天數） */
export function BillButton({ id, termsDays, billed, billedDate, dueDate }: { id: string; termsDays: number; billed: boolean; billedDate?: string | null; dueDate?: string | null }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const t = todayTaipei();
  const [f, setF] = useState({ billed_date: billedDate || t, due_date: dueDate || addDays(billedDate || t, termsDays), notes: '' });
  return (
    <>
      <Button variant={billed ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>{billed ? '修改請款日期' : '標記已請款'}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={billed ? '修改請款資料' : '標記已請款'}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => markBilled(id, f), { onOk: () => setOpen(false) }); }}>
          <p className="text-sm text-slate-600">確認已經把請款單寄給客戶後再按下。付款期限預設為請款日 + {termsDays} 天（客戶設定）。</p>
          <Field label="請款日期" required>
            <DateQuick ariaLabel="請款日期" value={f.billed_date} onChange={(v) => setF({ ...f, billed_date: v, due_date: v ? addDays(v, termsDays) : f.due_date })} quick={[['今天', 0], ['昨天', -1]]} />
          </Field>
          <Field label="付款期限">
            <DateQuick ariaLabel="付款期限" value={f.due_date} base={f.billed_date} onChange={(v) => setF({ ...f, due_date: v })}
              quick={[['當天', 0], ['+7天', 7], ['+15天', 15], ['+30天', 30], ['+60天', 60]]} />
          </Field>
          <Field label="備註"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '確認已請款'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function UnbillButton({ id }: { id: string }) {
  return <ActionButton size="md" variant="ghost" prompt="取消「已請款」狀態？請輸入原因" action={(r) => unmarkBilled(id, r)}>取消請款</ActionButton>;
}

/** 收款（可部分收款）：一鍵帶入「全額」 */
export function ReceiptButton({ id, outstanding, currency }: { id: string; outstanding: string; currency: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ amount: outstanding, paid_date: todayTaipei(), method: '匯款', reference: '', notes: '' });
  const half = D(outstanding).div(2).toDecimalPlaces(2).toString();
  const partial = f.amount && D(f.amount).lt(D(outstanding));
  return (
    <>
      <Button variant="teal" onClick={() => { setF({ ...f, amount: outstanding }); setOpen(true); }}>記錄收款</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="記錄客戶收款">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => recordReceipt(id, f), { onOk: () => setOpen(false) }); }}>
          <Field label={`收款金額（${currency}）`} required hint={`未收金額 ${currency} ${outstanding}${partial ? '・這筆是部分收款' : ''}`}>
            <NumberQuick ariaLabel="收款金額" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} quick={[outstanding, half]} />
            <div className="mt-1 text-[11px] text-slate-400">按 {outstanding} 為全額收款</div>
          </Field>
          <Field label="收款日期" required><DateQuick ariaLabel="收款日期" value={f.paid_date} onChange={(v) => setF({ ...f, paid_date: v })} quick={[['今天', 0], ['昨天', -1]]} /></Field>
          <Field label="收款方式"><Segmented name="收款方式" size="sm" options={PAY_METHODS} value={f.method} onChange={(v) => setF({ ...f, method: v })} /></Field>
          <Field label="匯款帳號末碼／參考號碼"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="備註"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" variant="teal" disabled={pending}>{pending ? '儲存中…' : '確認收款'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AdjustArButton({ id, amount, currency }: { id: string; amount: string; currency: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ amount, reason: '' });
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>調整應收金額</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="調整應收金額">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => adjustReceivable(id, f), { onOk: () => setOpen(false) }); }}>
          <Field label={`新的應收金額（${currency}）`} required hint={`目前 ${currency} ${amount}`}><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="調整原因" required>
            <Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            <div className="mt-1.5 flex flex-wrap gap-1">{['客戶折讓', '加收費用', '尾數優惠', '報價錯誤更正'].map((x) => (
              <button key={x} type="button" onClick={() => setF({ ...f, reason: x })} className="h-6 rounded-full border border-slate-200 bg-slate-50 px-2 text-xs text-slate-600 hover:bg-teal-50">{x}</button>
            ))}</div>
          </Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '儲存（保留修改紀錄）'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function ArInfoButton({ id, planned, due, notes, billed }: { id: string; planned: string; due: string; notes: string; billed: boolean }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ planned_bill_date: planned, due_date: due, notes });
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>編輯日期／備註</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="編輯請款資料">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => updateReceivableInfo(id, f), { onOk: () => setOpen(false) }); }}>
          <Field label="預計請款日"><DateQuick ariaLabel="預計請款日" value={f.planned_bill_date} onChange={(v) => setF({ ...f, planned_bill_date: v })} quick={[['今天', 0], ['明天', 1], ['+7天', 7]]} clear /></Field>
          {billed && <Field label="付款期限"><DateQuick ariaLabel="付款期限" value={f.due_date} onChange={(v) => setF({ ...f, due_date: v })} quick={[['今天', 0], ['+7天', 7], ['+30天', 30]]} clear /></Field>}
          <Field label="備註"><Textarea rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" disabled={pending}>儲存</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function VoidPaymentButton({ id }: { id: string }) {
  return <ActionButton variant="ghost" className="!h-7 text-xs text-red-600" prompt="作廢這筆紀錄？（紀錄會保留並標示作廢）請輸入原因" action={(r) => voidPayment(id, r)}>作廢</ActionButton>;
}
