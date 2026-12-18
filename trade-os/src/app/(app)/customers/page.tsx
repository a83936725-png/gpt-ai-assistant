import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { BILLING_CYCLES } from '@/lib/constants';
import { fmtMoney } from '@/lib/format';
import { today } from '@/lib/dates';
import { AR_RECEIVED_JOIN } from '@/lib/domain/accounting';
import { Card, Empty, FilterBar, FilterInput, LinkButton, PageHeader, TableWrap } from '@/components/ui';

export const metadata = { title: '客戶管理' };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const q = (sp.q || '').trim();
  const rows = await db.q<any>(
    `select c.*,
        (select count(*)::int from inquiries i where i.customer_id = c.id and i.deleted_at is null) as inquiry_count,
        (select count(*)::int from orders o where o.customer_id = c.id and o.deleted_at is null) as order_count,
        (select max(inquiry_date) from inquiries i where i.customer_id = c.id and i.deleted_at is null) as last_inquiry,
        (select json_agg(json_build_object('currency', x.currency, 'amount', x.amt)) from (
           select r.currency, sum(r.amount - coalesce(rp.received, 0)) as amt from receivables r ${AR_RECEIVED_JOIN}
            where r.customer_id = c.id and r.deleted_at is null group by r.currency having sum(r.amount - coalesce(rp.received, 0)) <> 0) x) as outstanding
       from customers c
      where c.deleted_at is null and ($1 = '' or c.name ilike '%' || $1 || '%' or c.contact_name ilike '%' || $1 || '%' or c.phone ilike '%' || $1 || '%' or c.tax_id ilike '%' || $1 || '%')
      order by last_inquiry desc nulls last, c.name`,
    [q],
  );
  return (
    <>
      <PageHeader title="客戶管理" sub={`共 ${rows.length} 位客戶（${today()}）`} actions={<LinkButton href="/customers/new">＋ 新增客戶</LinkButton>} />
      <FilterBar><FilterInput name="q" label="關鍵字" value={q} placeholder="公司、聯絡人、電話、統編" /></FilterBar>
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>公司名稱</th><th>聯絡人</th><th>電話</th><th>請款週期</th><th className="num">付款期限</th><th className="num">詢價</th><th className="num">成交</th><th>最近詢價</th><th className="num">未收款</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td><Link className="link font-medium" href={`/customers/${c.id}`}>{c.name}</Link></td>
                  <td>{c.contact_name ?? '—'}</td>
                  <td>{c.phone ?? '—'}</td>
                  <td>{BILLING_CYCLES[c.billing_cycle]}{c.billing_cycle === 'monthly' && c.billing_day ? `（${c.billing_day}日）` : ''}</td>
                  <td className="num">{c.payment_terms_days} 天</td>
                  <td className="num">{c.inquiry_count}</td>
                  <td className="num">{c.order_count}</td>
                  <td>{c.last_inquiry ?? '—'}</td>
                  <td className="num">{(c.outstanding ?? []).map((o: any) => <div key={o.currency} className="text-red-600">{fmtMoney(o.amount, o.currency)}</div>)}{!c.outstanding && '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <Empty>{q ? '找不到符合的客戶' : '還沒有客戶，先新增一位吧'}</Empty>}
        </TableWrap>
      </Card>
    </>
  );
}
