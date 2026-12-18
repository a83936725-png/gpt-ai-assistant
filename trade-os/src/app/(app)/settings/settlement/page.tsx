import Link from 'next/link';
import { requireAdminPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { currentMonth, settlementPeriod } from '@/lib/dates';
import { SETTLEMENT_BASIS } from '@/lib/constants';
import { getSettings } from '@/lib/settings';
import { Card, CardHeader, PageHeader, TableWrap } from '@/components/ui';
import { SettlementConfigForm } from '@/components/settings-client';

export const metadata = { title: '結帳規則' };

export default async function SettlementSettingsPage() {
  await requireAdminPage();
  const [s, suppliers] = await Promise.all([
    getSettings(),
    db.q<any>('select id, name, settlement_cutoff_day, settlement_basis, payment_terms_days from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
  ]);
  const m = currentMonth();
  return (
    <>
      <PageHeader title="結帳規則" back={{ href: '/settings', label: '系統設定' }} sub="「每月 25 日結帳」是否以 25 日為截止日尚未確認，所以這裡都可以調整" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="系統預設" />
          <div className="p-4"><SettlementConfigForm value={s.settlement} /></div>
        </Card>
        <Card>
          <CardHeader title="各廠商實際套用" sub={`以 ${m} 為例；要讓某家廠商不同，請到廠商資料修改`} />
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>廠商</th><th>截止日</th><th>依據</th><th>{m} 結帳期間</th><th>付款天數</th></tr></thead>
              <tbody>{suppliers.map((x) => {
                const cut = x.settlement_cutoff_day ?? s.settlement.cutoff_day;
                const p = settlementPeriod(m, cut);
                return (
                  <tr key={x.id}>
                    <td><Link className="link" href={`/suppliers/${x.id}/edit`}>{x.name}</Link></td>
                    <td>{cut ? `${cut} 日` : '月底'}{x.settlement_cutoff_day ? '（廠商自訂）' : ''}</td>
                    <td>{SETTLEMENT_BASIS[x.settlement_basis ?? s.settlement.basis]}{x.settlement_basis ? '（廠商自訂）' : ''}</td>
                    <td className="whitespace-nowrap text-xs">{p.start} ~ {p.end}</td>
                    <td>{x.payment_terms_days} 天</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </TableWrap>
        </Card>
      </div>
    </>
  );
}
