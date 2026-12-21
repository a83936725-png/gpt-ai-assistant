import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Download, Printer } from 'lucide-react';
import { requireCostPage } from '@/lib/auth';
import { PAY_STATUS, RECONCILE_STATUS, SETTLEMENT_BASIS, SETTLEMENT_STATUS } from '@/lib/constants';
import { fmtDateTime, fmtMoney } from '@/lib/format';
import { D } from '@/lib/calc';
import { isUuid } from '@/lib/validate';
import { settlementDetail } from '@/lib/queries/settlements';
import { Alert, Card, CardHeader, DL, Empty, PageHeader, StatusBadge, TableWrap, btnClass } from '@/components/ui';
import { AttachmentsCard } from '@/components/attachments';
import { AuditTrail } from '@/components/audit-trail';
import { SettlementTable } from '@/components/settlement-document';
import { VoidPaymentButton } from '@/components/payment-client';
import {
  AdjustmentButton, DeleteDraftButton, LockButton, PaySettlementButton, ReconcileForm, RefreshDraftButton, RemoveItemButton, SettlementInfoButton, UnlockButton,
} from '@/components/settlement-client';

export const metadata = { title: '結帳單' };

export default async function SettlementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireCostPage();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const d = await settlementDetail(id);
  if (!d) notFound();
  const { s, lines, adjustments, payments } = d;
  const locked = s.status === 'locked';
  const unpaid = D(s.unpaid).toFixed(2);
  return (
    <>
      <PageHeader
        title={<>{s.settlement_no} <StatusBadge map={SETTLEMENT_STATUS} value={s.status} /> <StatusBadge map={PAY_STATUS} value={s.pay_status} /></>}
        sub={`${s.supplier_name}・${s.period} 結帳單（${s.currency}）・期間 ${s.period_start} ~ ${s.period_end}・依${SETTLEMENT_BASIS[s.basis]}`}
        back={{ href: `/settlements?supplier=${s.supplier_id}`, label: '廠商結帳' }}
        actions={(
          <>
            <a className={btnClass('secondary')} href={`/print/settlement/${id}`} target="_blank" rel="noreferrer"><Printer size={15} />列印／PDF</a>
            <a className={btnClass('secondary')} href={`/api/export/settlement/${id}`}><Download size={15} />Excel</a>
            {!locked && <RefreshDraftButton supplierId={s.supplier_id} period={s.period} />}
            {!locked && <LockButton id={id} reconcileStatus={s.reconcile_status} />}
            {locked && user.role === 'admin' && D(s.paid).isZero() && <UnlockButton id={id} />}
            {locked && D(s.unpaid).gt(0) && <PaySettlementButton id={id} unpaid={unpaid} currency={s.currency} />}
            <SettlementInfoButton id={id} due={s.due_date ?? ''} notes={s.notes ?? ''} />
            {!locked && <DeleteDraftButton id={id} />}
          </>
        )}
      />
      {locked
        ? <Alert tone="blue" className="mb-3">已於 {fmtDateTime(s.locked_at)} 由 {s.locked_by_name} 鎖定，明細不能再修改；有差額請按「金額調整」記錄（只能新增、會留紀錄）。{D(s.unpaid).gt(0) ? `尚未付款 ${fmtMoney(s.unpaid, s.currency)}，付款後按「記錄付款」。` : '已全額付清。'}</Alert>
        : <Alert className="mb-3">草稿：可以先和廠商對帳、調整金額，確認無誤後按「鎖定結帳」，鎖定後才能記錄付款。</Alert>}
      <Card className="mb-4">
        <CardHeader title="結帳明細" sub="每筆出貨只會出現在一張結帳單，避免重複結帳" actions={<AdjustmentButton id={id} currency={s.currency} items={lines.map((l) => ({ id: l.id, label: l.snapshot?.order_no ?? '' }))} />} />
        <div className="p-2">
          {lines.length ? <SettlementTable d={d} actions={locked ? undefined : (itemId) => <RemoveItemButton id={id} itemId={itemId} />} /> : <Empty>沒有明細</Empty>}
        </div>
      </Card>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={<>對帳 <StatusBadge map={RECONCILE_STATUS} value={s.reconcile_status} /></>} sub="輸入廠商提供的對帳金額，系統會自動比對差額" />
          <div className="p-4">
            <ReconcileForm id={id} total={D(s.total_amount).toFixed(2)} stated={s.supplier_stated_amount === null ? '' : D(s.supplier_stated_amount).toFixed(2)} note={s.reconcile_note ?? ''} currency={s.currency} locked={locked} />
          </div>
        </Card>
        <Card>
          <CardHeader title="結帳資訊" />
          <div className="p-4">
            <DL cols={2} items={[
              ['廠商', <Link key="s" className="link" href={`/suppliers/${s.supplier_id}`}>{s.supplier_name}</Link>],
              ['結帳月份', s.period],
              ['結帳期間', `${s.period_start} ~ ${s.period_end}`],
              ['判斷依據', SETTLEMENT_BASIS[s.basis]],
              ['付款期限', s.due_date],
              ['最後付款日', s.last_paid_date],
              ['備註', s.notes],
            ]} />
          </div>
        </Card>
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="金額調整紀錄" sub="只能新增，不能修改或刪除" />
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>時間</th><th>明細</th><th className="num">金額</th><th>原因</th><th>人員</th></tr></thead>
              <tbody>{adjustments.map((a) => (
                <tr key={a.id}><td className="whitespace-nowrap text-xs">{fmtDateTime(a.created_at)}</td><td>{a.order_no ?? '整張'}</td><td className="num">{fmtMoney(a.amount, s.currency)}</td><td>{a.reason}</td><td>{a.by_name}</td></tr>
              ))}</tbody>
            </table>
            {!adjustments.length && <Empty>沒有調整</Empty>}
          </TableWrap>
        </Card>
        <Card>
          <CardHeader title="付款紀錄" sub="可分次付款；作廢的紀錄會保留" />
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>付款日</th><th className="num">金額</th><th>方式</th><th>參考</th><th>人員</th><th /></tr></thead>
              <tbody>{payments.map((p) => (
                <tr key={p.id} className={p.voided_at ? 'text-slate-400 line-through' : ''}>
                  <td>{p.paid_date}</td><td className="num">{fmtMoney(p.amount, p.currency)}</td><td>{p.method ?? '—'}</td>
                  <td>{p.reference ?? ''}{p.notes && <div className="text-xs">{p.notes}</div>}{p.voided_at && <div className="text-xs">作廢：{p.void_reason}</div>}</td>
                  <td className="whitespace-nowrap text-xs">{p.by_name}</td>
                  <td>{!p.voided_at && <VoidPaymentButton id={p.id} />}</td>
                </tr>
              ))}</tbody>
            </table>
            {!payments.length && <Empty>尚未付款</Empty>}
          </TableWrap>
        </Card>
      </div>
      <div className="mb-4"><AttachmentsCard title="廠商對帳單與付款證明" refCol="settlement_id" id={id} category="document" sub="廠商寄來的對帳單、匯款證明等" /></div>
      <AuditTrail entity="settlement" ids={[id]} cost />
    </>
  );
}
