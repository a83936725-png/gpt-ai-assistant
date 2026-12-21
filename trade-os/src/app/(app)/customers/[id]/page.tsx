import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { AR_STATUS, BILLING_CYCLES, DIRECTIONS, INQUIRY_STATUS, QUOTATION_STATUS } from '@/lib/constants';
import { fmtMoney, fmtNum, fmtPct } from '@/lib/format';
import { today } from '@/lib/dates';
import { AR_SELECT } from '@/lib/domain/accounting';
import { isUuid } from '@/lib/validate';
import { softDelete } from '@/actions/master';
import { Card, CardHeader, DL, Empty, LinkButton, PageHeader, StatusBadge, TableWrap, Stat } from '@/components/ui';
import { ActionButton } from '@/components/client';
import { AuditTrail } from '@/components/audit-trail';

export const metadata = { title: '客戶資料' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const c = await db.one<any>('select * from customers where id = $1', [id]);
  if (!c) notFound();
  const cost = canViewCost(user);
  const { features } = await getSettings();
  const [inquiries, quotes, shipments, ars] = await Promise.all([
    db.q<any>(`select * from inquiries where customer_id = $1 and deleted_at is null order by inquiry_date desc, inquiry_no desc limit 100`, [id]),
    db.q<any>(
      `select q.*, v.quote_date, v.total_amount, v.currency, v.product_name, v.est_margin, v.version_no
         from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
        where q.customer_id = $1 and q.deleted_at is null order by v.quote_date desc, q.quotation_no desc limit 100`, [id]),
    db.q<any>(
      `select o.order_no, o.id as order_id, i.product_name, i.direction, i.transport_mode, sh.actual_ship_date, sh.expected_ship_date, sh.actual_arrival_date, i.status
         from orders o join inquiries i on i.id = o.inquiry_id left join shipments sh on sh.order_id = o.id
        where o.customer_id = $1 and o.deleted_at is null order by coalesce(sh.actual_ship_date, sh.expected_ship_date, o.confirmed_date) desc limit 100`, [id]),
    db.q<any>(`${AR_SELECT('$2')} and r.customer_id = $1 order by r.created_at desc limit 100`, [id, today()]),
  ]);
  const totals = await db.q<any>(
    `select r.currency, sum(r.outstanding) as outstanding from (${AR_SELECT('$2')} and r.customer_id = $1) r group by r.currency`, [id, today()],
  );

  return (
    <>
      <PageHeader
        title={c.name}
        sub={c.deleted_at ? <span className="text-red-600">此客戶已刪除</span> : `${c.contact_name ?? ''} ${c.phone ?? ''}`}
        back={{ href: '/customers', label: '客戶管理' }}
        actions={!c.deleted_at && (
          <>
            {features.inquiries
              ? <LinkButton href={`/inquiries/new?customer=${id}`}>＋ 新增詢價</LinkButton>
              : <LinkButton href="/quick?new=1">＋ 新增一列（快速報價表）</LinkButton>}
            <LinkButton variant="secondary" href={`/customers/${id}/edit`}>編輯</LinkButton>
            <ActionButton variant="dangerOutline" confirm={`確定刪除客戶「${c.name}」？（可在資源回收筒復原）`} action={softDelete.bind(null, 'customer', id)}>刪除</ActionButton>
          </>
        )}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="歷史詢價" value={inquiries.length} />
        <Stat label="成交案件" value={shipments.length} />
        <Stat label="報價單" value={quotes.length} />
        <Stat label="未收款金額" tone="red" value={totals.filter((t) => Number(t.outstanding) !== 0).map((t) => fmtMoney(t.outstanding, t.currency)).join(' / ') || '0'} href={`/receivables?customer=${id}`} />
      </div>
      <Card className="mb-4">
        <CardHeader title="基本資料" />
        <div className="p-4">
          <DL items={[
            ['聯絡人', c.contact_name], ['電話', c.phone], ['Email', c.email], ['LINE', c.line_id], ['統一編號', c.tax_id], ['地址', c.address],
            ['請款週期', `${BILLING_CYCLES[c.billing_cycle]}${c.billing_cycle === 'monthly' ? `（每月 ${c.billing_day ?? '月底'} 日）` : ''}`],
            ['付款期限', `請款後 ${c.payment_terms_days} 天`], ['常用運輸方式', c.preferred_transport], ['常用路線', c.preferred_routes],
            ['備註', c.notes],
          ]} />
        </div>
      </Card>

      <Card className="mb-4">
        <CardHeader title="歷史詢價" />
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>詢價編號</th><th>日期</th><th>品名</th><th>方向</th><th>運輸</th><th>路線</th><th>狀態</th></tr></thead>
            <tbody>{inquiries.map((i) => (
              <tr key={i.id}>
                <td><Link className="link" href={features.inquiries ? `/inquiries/${i.id}` : `/quick?month=all&q=${encodeURIComponent(i.inquiry_no)}`}>{i.inquiry_no}</Link></td><td>{i.inquiry_date}</td><td>{i.product_name}</td>
                <td>{DIRECTIONS[i.direction]}</td><td>{i.transport_mode}</td><td>{i.origin ?? '—'} → {i.destination ?? '—'}</td>
                <td><StatusBadge map={INQUIRY_STATUS} value={i.status} /></td>
              </tr>
            ))}</tbody>
          </table>
          {!inquiries.length && <Empty />}
        </TableWrap>
      </Card>

      <Card className="mb-4">
        <CardHeader title="歷史報價" sub="每張報價的所有版本都保存在報價單內" />
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>報價編號</th><th>日期</th><th>品名</th><th>版本</th><th className="num">報價金額</th>{cost && <th className="num">毛利率</th>}<th>狀態</th></tr></thead>
            <tbody>{quotes.map((q) => (
              <tr key={q.id}>
                <td><Link className="link" href={`/quotations/${q.id}`}>{q.quotation_no}</Link></td><td>{q.quote_date}</td><td>{q.product_name}</td>
                <td>v{q.version_no}</td><td className="num">{fmtMoney(q.total_amount, q.currency)}</td>
                {cost && <td className="num">{fmtPct(q.est_margin)}</td>}
                <td><StatusBadge map={QUOTATION_STATUS} value={q.status} /></td>
              </tr>
            ))}</tbody>
          </table>
          {!quotes.length && <Empty />}
        </TableWrap>
      </Card>

      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="歷史出貨" />
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>訂單</th><th>品名</th><th>運輸</th><th>出貨日</th><th>狀態</th></tr></thead>
              <tbody>{shipments.map((s) => (
                <tr key={s.order_no}>
                  <td><Link className="link" href={`/orders/${s.order_id}`}>{s.order_no}</Link></td><td>{s.product_name}</td>
                  <td>{DIRECTIONS[s.direction]}・{s.transport_mode}</td><td>{s.actual_ship_date ?? `預計 ${s.expected_ship_date ?? '—'}`}</td>
                  <td><StatusBadge map={INQUIRY_STATUS} value={s.status} /></td>
                </tr>
              ))}</tbody>
            </table>
            {!shipments.length && <Empty />}
          </TableWrap>
        </Card>
        <Card>
          <CardHeader title="歷史請款" actions={totals.some((t) => Number(t.outstanding) > 0) ? <LinkButton size="sm" variant="secondary" href={`/print/billing?customer=${id}`}>請款單（沒收清的）</LinkButton> : undefined} />
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>請款編號</th><th>訂單</th><th className="num">應收</th><th className="num">未收</th><th>付款期限</th><th>狀態</th></tr></thead>
              <tbody>{ars.map((r) => (
                <tr key={r.id}>
                  <td><Link className="link" href={`/receivables/${r.id}`}>{r.receivable_no}</Link></td><td>{r.order_no}</td>
                  <td className="num">{fmtMoney(r.amount, r.currency)}</td><td className="num">{fmtNum(r.outstanding, 2)}</td>
                  <td>{r.due_date ?? '—'}</td><td><StatusBadge map={AR_STATUS} value={r.status} /></td>
                </tr>
              ))}</tbody>
            </table>
            {!ars.length && <Empty />}
          </TableWrap>
        </Card>
      </div>
      <AuditTrail entity="customer" ids={[id]} cost={cost} />
    </>
  );
}
