import Link from 'next/link';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { DIRECTIONS } from '@/lib/constants';
import { fmtMoney } from '@/lib/format';
import { Badge, Card, Empty, LinkButton, PageHeader, TableWrap } from '@/components/ui';

export const metadata = { title: '廠商管理' };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const other = sp.group === 'other';
  const cost = canViewCost(user);
  const rows = await db.q<any>(
    `select s.*,
       (select count(distinct inquiry_id)::int from supplier_quotes q where q.supplier_id = s.id and q.deleted_at is null) as quote_count,
       (select count(*)::int from orders o where o.supplier_id = s.id and o.deleted_at is null) as order_count,
       (select json_agg(json_build_object('currency', x.currency, 'amount', x.amt)) from (
          select p.currency, sum(p.amount) as amt from payables p
           where p.supplier_id = s.id and p.deleted_at is null and not exists (select 1 from settlement_items si where si.payable_id = p.id)
           group by p.currency) x) as unsettled
      from suppliers s where s.deleted_at is null ${other ? 'and not s.is_core' : ''}
     order by s.is_core desc, s.sort_order, s.name`,
  );
  return (
    <>
      <PageHeader title={other ? '其他廠商' : '廠商管理'} sub="范范、小小等固定廠商的成本與結帳各自獨立管理" actions={cost && <LinkButton href="/suppliers/new">＋ 新增廠商</LinkButton>} />
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>廠商</th><th>聯絡人</th><th>運輸服務</th><th>進出口</th><th>幣別</th><th className="num">詢價案件</th><th className="num">成交</th>{cost && <th className="num">待結帳金額</th>}</tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.id}>
                <td><Link className="link font-medium" href={`/suppliers/${s.id}`}>{s.name}</Link> {s.is_core && <Badge tone="teal">固定</Badge>}</td>
                <td>{s.contact_name ?? '—'}</td>
                <td>{s.services.join('、') || '—'}</td>
                <td>{s.trade_types.map((t: string) => DIRECTIONS[t]).join('、') || '—'}</td>
                <td>{s.default_currency}</td>
                <td className="num">{s.quote_count}</td>
                <td className="num">{s.order_count}</td>
                {cost && <td className="num">{(s.unsettled ?? []).map((u: any) => <div key={u.currency}>{fmtMoney(u.amount, u.currency)}</div>)}{!s.unsettled && '—'}</td>}
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <Empty />}
        </TableWrap>
      </Card>
    </>
  );
}
