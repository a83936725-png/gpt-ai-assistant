import Link from 'next/link';
import { requireCostPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { currentMonth, dayInMonth, settlementPeriod } from '@/lib/dates';
import { PAY_STATUS, RECONCILE_STATUS, SETTLEMENT_BASIS, SETTLEMENT_STATUS } from '@/lib/constants';
import { fmtMoney } from '@/lib/format';
import { getSettings } from '@/lib/settings';
import { listSettlements, unsettledBySupplier } from '@/lib/queries/settlements';
import { Alert, Card, CardHeader, Empty, MobileCard, MobileList, PageHeader, QuickTabs, StatusBadge, TableWrap } from '@/components/ui';
import { GeneratePanel } from '@/components/settlement-client';

export const metadata = { title: '廠商結帳' };

export default async function SettlementsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireCostPage();
  const sp = await searchParams;
  const month = currentMonth();
  const [suppliers, rows, pending, settings] = await Promise.all([
    db.q<any>('select id, name, is_core, settlement_cutoff_day, settlement_basis from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
    listSettlements(sp),
    unsettledBySupplier(),
    getSettings(),
  ]);
  const st = settings.settlement;
  const core = suppliers.filter((s) => s.is_core);
  const period = settlementPeriod(month, st.cutoff_day);
  return (
    <>
      <PageHeader title="廠商結帳" sub="范范、小小等各家廠商分開結帳；每月一張（不同幣別分開），鎖定後不能修改，可部分付款。" />
      {!st.confirmed && (
        <Alert className="mb-3">
          結帳規則尚未確認：目前每月 {st.reminder_day} 日提醒結帳，結帳期間{st.cutoff_day ? `為上月 ${st.cutoff_day + 1} 日到本月 ${st.cutoff_day} 日` : '為整個月份（1 日到月底）'}，
          依「{SETTLEMENT_BASIS[st.basis]}」判斷屬於哪個月份{st.include_prior_unsettled ? '，前期未結的也會一起帶入' : ''}。
          如需調整請到 <Link className="link" href="/settings/settlement">系統設定 → 結帳規則</Link>（也可以在廠商資料設定各自的截止日）。
        </Alert>
      )}
      <div className="mb-4 grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="產生每月結帳單" sub={`本月（${month}）預設期間：${period.start} ~ ${period.end}；結帳提醒日 ${dayInMonth(month, st.reminder_day)}`} />
          <div className="p-4">
            <GeneratePanel suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))} defaultSupplier={core[0]?.id} currentMonth={month} />
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="待結帳（已出貨、尚未放進結帳單）" />
          <div className="divide-y divide-slate-100">
            {pending.map((p) => (
              <div key={`${p.supplier_id}-${p.currency}`} className="flex items-center justify-between px-4 py-2 text-sm">
                <Link className="link" href={`/suppliers/${p.supplier_id}`}>{p.supplier_name}</Link>
                <span>{p.n} 筆・<b>{fmtMoney(p.amount, p.currency)}</b><span className="ml-1 text-xs text-slate-400">最早 {p.first_ship}</span></span>
              </div>
            ))}
            {!pending.length && <Empty>目前沒有待結帳的項目</Empty>}
          </div>
        </Card>
      </div>
      <QuickTabs param="supplier" value={sp.supplier} params={sp} label="廠商" options={[
        ...core.map((s) => [s.id, s.name] as [string, string]),
        ...suppliers.filter((s) => !s.is_core && rows.some((r) => r.supplier_id === s.id)).map((s) => [s.id, s.name] as [string, string]),
      ]} />
      <QuickTabs param="pay" value={sp.pay} params={sp} label="付款" options={[['open', '未付清'], ['unpaid', '未付款'], ['partial', '部分付款'], ['paid', '已付款']]} />
      <QuickTabs param="status" value={sp.status} params={sp} label="結帳" options={[['draft', '草稿'], ['locked', '已鎖定']]} />
      <Card>
        <MobileList>
          {rows.map((s) => (
            <MobileCard key={s.id} href={`/settlements/${s.id}`} title={s.settlement_no}
              badge={<><StatusBadge map={SETTLEMENT_STATUS} value={s.status} /><StatusBadge map={PAY_STATUS} value={s.pay_status} /></>}
              sub={`${s.supplier_name}・${s.period}（${s.period_start} ~ ${s.period_end}）`}
              fields={[
                ['未付', <b key="u" className="text-orange-700">{fmtMoney(s.unpaid, s.currency)}</b>],
                ['應付／已付', `${fmtMoney(s.total_amount, s.currency)}／${fmtMoney(s.paid, s.currency)}`],
                ['付款期限', s.due_date ?? '—'],
                ['對帳', <StatusBadge key="r" map={RECONCILE_STATUS} value={s.reconcile_status} />],
                ['筆數', `${s.item_count} 筆`],
              ]} />
          ))}
        </MobileList>
        <TableWrap className="hidden sm:block">
          <table className="tbl">
            <thead><tr><th>結帳單號</th><th>廠商</th><th>月份</th><th>期間</th><th>幣別</th><th className="num">筆數</th><th className="num">應付總額</th><th className="num">已付</th><th className="num">未付</th><th>付款期限</th><th>對帳</th><th>結帳</th><th>付款</th></tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.id}>
                <td className="whitespace-nowrap"><Link className="link font-medium" href={`/settlements/${s.id}`}>{s.settlement_no}</Link></td>
                <td>{s.supplier_name}</td>
                <td>{s.period}</td>
                <td className="whitespace-nowrap text-xs">{s.period_start} ~ {s.period_end}</td>
                <td>{s.currency}</td>
                <td className="num">{s.item_count}</td>
                <td className="num font-medium">{fmtMoney(s.total_amount, s.currency)}</td>
                <td className="num">{fmtMoney(s.paid, s.currency)}</td>
                <td className="num">{fmtMoney(s.unpaid, s.currency)}</td>
                <td className="whitespace-nowrap">{s.due_date ?? '—'}</td>
                <td><StatusBadge map={RECONCILE_STATUS} value={s.reconcile_status} /></td>
                <td><StatusBadge map={SETTLEMENT_STATUS} value={s.status} /></td>
                <td><StatusBadge map={PAY_STATUS} value={s.pay_status} /></td>
              </tr>
            ))}</tbody>
          </table>
        </TableWrap>
        {!rows.length && <Empty>沒有符合的結帳單。上方選擇廠商與月份後按「產生／更新結帳單」。</Empty>}
      </Card>
    </>
  );
}
