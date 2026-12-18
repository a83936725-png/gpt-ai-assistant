'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  addAdjustment, deleteDraftSettlement, generate, lockSettlement, reconcile, recordSettlementPayment, removeItem, unlockSettlement, updateSettlementInfo,
} from '@/actions/settlements';
import { D } from '@/lib/calc';
import { Button, Field, Input, Textarea, cn } from './ui';
import { ActionButton, ErrorText, Modal, useAction } from './client';
import { DateQuick, NumberQuick, Segmented, todayTaipei } from './quick';
import { PAY_METHODS } from './payment-client';

function monthShift(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 產生結帳單：點廠商、點月份、按產生 */
export function GeneratePanel({ suppliers, defaultSupplier, currentMonth }: { suppliers: { id: string; name: string }[]; defaultSupplier?: string; currentMonth: string }) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const [supplier, setSupplier] = useState(defaultSupplier ?? suppliers[0]?.id ?? '');
  const [period, setPeriod] = useState(currentMonth);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1 text-xs font-medium text-slate-600">廠商</div>
        <Segmented name="廠商" options={suppliers.map((s) => [s.id, s.name])} value={supplier} onChange={setSupplier} />
      </div>
      <div>
        <div className="mb-1 text-xs font-medium text-slate-600">結帳月份</div>
        <div className="flex flex-wrap items-center gap-1">
          {[['上月', -1], ['本月', 0], ['下月', 1]].map(([l, n]) => {
            const v = monthShift(currentMonth, n as number);
            return (
              <button key={l} type="button" onClick={() => setPeriod(v)}
                className={cn('h-9 rounded-md border px-3 text-sm', period === v ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:bg-blue-50')}>{l}（{v}）</button>
            );
          })}
          <Input type="month" aria-label="結帳月份" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-40" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={pending || !supplier || !period}
          onClick={() => {
            setMsg(null);
            run(() => generate({ supplier_id: supplier, period }), {
              onOk: (d: any) => {
                const added = d.results.reduce((n: number, r: any) => n + r.added, 0);
                setMsg(`結帳期間 ${d.start} ~ ${d.end}：新加入 ${added} 筆${d.results.some((r: any) => r.locked) ? '（已鎖定的結帳單不會變動）' : ''}`);
                if (d.results.length === 1) router.push(`/settlements/${d.results[0].id}`);
              },
            });
          }}
        >{pending ? '產生中…' : '產生／更新結帳單'}</Button>
        {msg && <span className="text-sm text-green-700">{msg}</span>}
      </div>
      <ErrorText error={error} />
    </div>
  );
}

export function RefreshDraftButton({ supplierId, period }: { supplierId: string; period: string }) {
  return (
    <ActionButton size="md" action={() => generate({ supplier_id: supplierId, period })} confirm="重新整理草稿：會把這段期間新出貨的應付加進來，並同步金額。確定？">
      重新整理（加入新出貨）
    </ActionButton>
  );
}

export function ReconcileForm({ id, total, stated, note, currency, locked }: { id: string; total: string; stated: string; note: string; currency: string; locked: boolean }) {
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ supplier_stated_amount: stated, reconcile_note: note });
  const diff = f.supplier_stated_amount && D(f.supplier_stated_amount).isFinite() ? D(f.supplier_stated_amount).sub(D(total)) : null;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => reconcile(id, f)); }}>
      <Field label={`廠商提供的對帳金額（${currency}）`} hint={`系統計算金額 ${currency} ${total}`}>
        <NumberQuick ariaLabel="廠商對帳金額" disabled={locked} value={f.supplier_stated_amount} onChange={(v) => setF({ ...f, supplier_stated_amount: v })} quick={[total]} />
        {!locked && <div className="mt-1 text-[11px] text-slate-400">廠商金額與系統一致時，按 {total} 一鍵帶入</div>}
      </Field>
      {diff && !diff.isZero() && (
        <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          差額：{currency} {diff.toFixed(2)}（{diff.gt(0) ? '廠商金額較高' : '廠商金額較低'}）。請確認原因，必要時新增「金額調整」。
        </div>
      )}
      {diff && diff.isZero() && <div className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">金額相符</div>}
      <Field label="對帳說明"><Textarea rows={2} disabled={locked} value={f.reconcile_note} onChange={(e) => setF({ ...f, reconcile_note: e.target.value })} /></Field>
      <ErrorText error={error} />
      {!locked && <div className="flex justify-end"><Button type="submit" disabled={pending}>{pending ? '儲存中…' : '儲存對帳結果'}</Button></div>}
    </form>
  );
}

export function AdjustmentButton({ id, items, currency }: { id: string; items: { id: string; label: string }[]; currency: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [sign, setSign] = useState<'+' | '-'>('-');
  const [f, setF] = useState({ amount: '', reason: '', settlement_item_id: '' });
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>＋ 金額調整</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="新增金額調整">
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          const amount = f.amount ? `${sign === '-' ? '-' : ''}${f.amount.replace(/^[-+]/, '')}` : '';
          run(() => addAdjustment(id, { ...f, amount }), { onOk: () => { setOpen(false); setF({ amount: '', reason: '', settlement_item_id: '' }); } });
        }}>
          <p className="text-sm text-slate-600">調整紀錄只能新增、不能修改或刪除；輸入錯誤時請再加一筆反向調整。</p>
          <Field label="調整方向"><Segmented name="調整方向" options={[['-', '減少應付（折讓、多算）'], ['+', '增加應付（漏算、加收）']]} value={sign} onChange={(v) => setSign(v as '+' | '-')} /></Field>
          <Field label={`金額（${currency}）`} required><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="針對哪一筆明細（可不選）">
            <Segmented name="明細" size="sm" options={[['', '整張結帳單'], ...items.map((i) => [i.id, i.label] as [string, string])]} value={f.settlement_item_id} onChange={(v) => setF({ ...f, settlement_item_id: v })} />
          </Field>
          <Field label="原因" required>
            <Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            <div className="mt-1.5 flex flex-wrap gap-1">{['廠商對帳差異', '尾數折讓', '漏算額外費用', '重量更正', '匯率差'].map((x) => (
              <button key={x} type="button" onClick={() => setF({ ...f, reason: x })} className="h-6 rounded-full border border-slate-200 bg-slate-50 px-2 text-xs text-slate-600 hover:bg-teal-50">{x}</button>
            ))}</div>
          </Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" disabled={pending}>{pending ? '儲存中…' : '新增調整'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function RemoveItemButton({ id, itemId }: { id: string; itemId: string }) {
  return <ActionButton variant="ghost" className="!h-7 text-xs text-red-600" prompt="從這張結帳單移除這筆？（會回到待結帳）請輸入原因" action={(r) => removeItem(id, itemId, r)}>移除</ActionButton>;
}

export function LockButton({ id, reconcileStatus }: { id: string; reconcileStatus: string }) {
  const warn = reconcileStatus === 'matched' ? '' : reconcileStatus === 'difference' ? '注意：對帳仍有差異。\n' : '注意：尚未和廠商對帳。\n';
  return <ActionButton size="md" variant="primary" confirm={`${warn}鎖定後金額不能再修改（管理者可解除）。確定鎖定結帳？`} action={() => lockSettlement(id)}>鎖定結帳</ActionButton>;
}

export function UnlockButton({ id }: { id: string }) {
  return <ActionButton size="md" prompt="解除鎖定？請輸入原因（會記錄在修改紀錄）" action={(r) => unlockSettlement(id, r)}>解除鎖定</ActionButton>;
}

export function DeleteDraftButton({ id }: { id: string }) {
  const router = useRouter();
  return <ActionButton size="md" variant="dangerOutline" prompt="刪除這張草稿？明細會回到待結帳。請輸入原因" action={(r) => deleteDraftSettlement(id, r)} onDone={() => router.push('/settlements')}>刪除草稿</ActionButton>;
}

export function PaySettlementButton({ id, unpaid, currency }: { id: string; unpaid: string; currency: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ amount: unpaid, paid_date: todayTaipei(), method: '匯款', reference: '', notes: '' });
  return (
    <>
      <Button variant="teal" onClick={() => { setF({ ...f, amount: unpaid }); setOpen(true); }}>記錄付款</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="記錄付款給廠商">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => recordSettlementPayment(id, f), { onOk: () => setOpen(false) }); }}>
          <Field label={`付款金額（${currency}）`} required hint={`未付金額 ${currency} ${unpaid}；可部分付款`}>
            <NumberQuick ariaLabel="付款金額" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} quick={[unpaid]} />
          </Field>
          <Field label="付款日期" required><DateQuick ariaLabel="付款日期" value={f.paid_date} onChange={(v) => setF({ ...f, paid_date: v })} quick={[['今天', 0], ['昨天', -1]]} /></Field>
          <Field label="付款方式"><Segmented name="付款方式" size="sm" options={PAY_METHODS} value={f.method} onChange={(v) => setF({ ...f, method: v })} /></Field>
          <Field label="參考號碼"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="備註"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <ErrorText error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>取消</Button>
            <Button type="submit" variant="teal" disabled={pending}>{pending ? '儲存中…' : '確認付款'}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function SettlementInfoButton({ id, due, notes }: { id: string; due: string; notes: string }) {
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ due_date: due, notes });
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>付款期限／備註</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="付款期限與備註">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => updateSettlementInfo(id, f), { onOk: () => setOpen(false) }); }}>
          <Field label="付款期限"><DateQuick ariaLabel="付款期限" value={f.due_date} onChange={(v) => setF({ ...f, due_date: v })} quick={[['今天', 0], ['+7天', 7], ['+15天', 15], ['+30天', 30]]} clear /></Field>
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
