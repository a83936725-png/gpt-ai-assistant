import Link from 'next/link';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { likeAny } from '@/lib/validate';
import { today } from '@/lib/dates';
import { AR_STATUS, INQUIRY_STATUS, QUOTATION_STATUS } from '@/lib/constants';
import { fmtMoney } from '@/lib/format';
import { AR_SELECT } from '@/lib/domain/accounting';
import { Card, CardHeader, Empty, PageHeader, StatusBadge } from '@/components/ui';

export const metadata = { title: '搜尋' };

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const cost = canViewCost(user);
  const sp = await searchParams;
  const q = (sp.q ?? '').trim().slice(0, 100);
  if (!q) {
    return (
      <>
        <PageHeader title="搜尋" />
        <Empty>請在上方搜尋框輸入詢價編號、報價單號、案件編號、客戶、品名、廠商或物流單號</Empty>
      </>
    );
  }
  const { features } = await getSettings();
  // 詢價管理關掉時，貨物打開快速報價表那一列（不進隱藏的詢價畫面）
  const rowHref = (r: { id: string; inquiry_no: string }) => (features.inquiries ? `/inquiries/${r.id}` : `/quick?month=all&q=${encodeURIComponent(r.inquiry_no)}`);
  const k = likeAny(q);
  // 編號不打「-」也找得到（ORD202612 → ORD-202612-…）
  const kn = likeAny(q.replace(/-/g, ''));
  const [inquiries, quotations, orders, customers, suppliers, ars, sts, cargo] = await Promise.all([
    db.q<any>(`select i.id, i.inquiry_no, i.inquiry_date, i.status, i.product_name, c.name as customer_name from inquiries i join customers c on c.id = i.customer_id
      where i.deleted_at is null and (i.inquiry_no ilike $1 or replace(i.inquiry_no, '-', '') ilike $2 or i.product_name ilike $1 or c.name ilike $1 or i.origin ilike $1 or i.destination ilike $1 or i.notes ilike $1)
      order by i.inquiry_date desc limit 20`, [k, kn]),
    db.q<any>(`select q.id, q.quotation_no, q.status, v.customer_name, v.product_name, v.total_amount, v.currency, q.current_version from quotations q
      join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
      where q.deleted_at is null and (q.quotation_no ilike $1 or replace(q.quotation_no, '-', '') ilike $2 or v.customer_name ilike $1 or v.product_name ilike $1) order by q.created_at desc limit 20`, [k, kn]),
    db.q<any>(`select o.id, o.order_no, o.confirmed_date, i.status, i.product_name, c.name as customer_name, sh.tracking_no from orders o
      join inquiries i on i.id = o.inquiry_id join customers c on c.id = o.customer_id left join shipments sh on sh.order_id = o.id
      left join suppliers sup on sup.id = o.supplier_id
      where o.deleted_at is null and (o.order_no ilike $1 or replace(o.order_no, '-', '') ilike $2 or i.product_name ilike $1 or c.name ilike $1 or sh.tracking_no ilike $1 or sup.name ilike $1)
      order by o.confirmed_date desc limit 20`, [k, kn]),
    db.q<any>(`select id, name, contact_name, phone from customers where deleted_at is null and (name ilike $1 or contact_name ilike $1 or phone ilike $1 or email ilike $1 or line_id ilike $1 or tax_id ilike $1) order by name limit 20`, [k]),
    db.q<any>(`select id, name, contact_name from suppliers where deleted_at is null and (name ilike $1 or contact_name ilike $1 or contact_info ilike $1) order by name limit 20`, [k]),
    db.q<any>(`${AR_SELECT('$2')} and (r.receivable_no ilike $1 or replace(r.receivable_no, '-', '') ilike $3 or c.name ilike $1 or o.order_no ilike $1 or replace(o.order_no, '-', '') ilike $3) order by r.created_at desc limit 20`, [k, today(), kn]),
    cost ? db.q<any>(`select s.id, s.settlement_no, s.period, s.currency, s.total_amount, sup.name as supplier_name from settlements s join suppliers sup on sup.id = s.supplier_id
      where s.deleted_at is null and (s.settlement_no ilike $1 or replace(s.settlement_no, '-', '') ilike $2 or sup.name ilike $1) order by s.period desc limit 20`, [k, kn]) : Promise.resolve([]),
    db.q<any>(`select distinct on (i.id) i.id, i.inquiry_no, ci.name from cargo_items ci join inquiries i on i.id = ci.inquiry_id
      where i.deleted_at is null and ci.name ilike $1 limit 20`, [k]),
  ]);
  const total = inquiries.length + quotations.length + orders.length + customers.length + suppliers.length + ars.length + sts.length + cargo.length;
  const Section = ({ title, n, children }: { title: string; n: number; children: React.ReactNode }) => (n ? (
    <Card className="mb-3"><CardHeader title={`${title}（${n}）`} /><div className="divide-y divide-slate-100 text-sm">{children}</div></Card>
  ) : null);
  const Row = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="flex flex-wrap items-center gap-2 px-4 py-2 hover:bg-blue-50">{children}</Link>;
  return (
    <>
      <PageHeader title={`搜尋「${q}」`} sub={`共找到 ${total} 筆`} />
      {!total && <Empty>找不到符合的資料</Empty>}
      <Section title={features.inquiries ? '詢價' : '快速報價表的貨'} n={inquiries.length}>{inquiries.map((r) => <Row key={r.id} href={rowHref(r)}><b className="text-blue-700">{r.inquiry_no}</b>{r.inquiry_date}・{r.customer_name}・{r.product_name}<StatusBadge map={INQUIRY_STATUS} value={r.status} /></Row>)}</Section>
      <Section title="貨物品名" n={cargo.length}>{cargo.map((r) => <Row key={r.id} href={rowHref(r)}><b className="text-blue-700">{r.inquiry_no}</b>{r.name}</Row>)}</Section>
      <Section title="報價單" n={quotations.length}>{quotations.map((r) => <Row key={r.id} href={`/quotations/${r.id}`}><b className="text-blue-700">{r.quotation_no} v{r.current_version}</b>{r.customer_name}・{r.product_name}・{fmtMoney(r.total_amount, r.currency)}<StatusBadge map={QUOTATION_STATUS} value={r.status} /></Row>)}</Section>
      <Section title="成交案件／出貨" n={orders.length}>{orders.map((r) => <Row key={r.id} href={`/orders/${r.id}`}><b className="text-blue-700">{r.order_no}</b>{r.confirmed_date}・{r.customer_name}・{r.product_name}{r.tracking_no && `・單號 ${r.tracking_no}`}<StatusBadge map={INQUIRY_STATUS} value={r.status} /></Row>)}</Section>
      <Section title="客戶請款" n={ars.length}>{ars.map((r) => <Row key={r.id} href={`/receivables/${r.id}`}><b className="text-blue-700">{r.receivable_no}</b>{r.customer_name}・{r.order_no}・{fmtMoney(r.amount, r.currency)}<StatusBadge map={AR_STATUS} value={r.status} /></Row>)}</Section>
      <Section title="廠商結帳單" n={sts.length}>{sts.map((r) => <Row key={r.id} href={`/settlements/${r.id}`}><b className="text-blue-700">{r.settlement_no}</b>{r.supplier_name}・{r.period}・{fmtMoney(r.total_amount, r.currency)}</Row>)}</Section>
      <Section title="客戶" n={customers.length}>{customers.map((r) => <Row key={r.id} href={`/customers/${r.id}`}><b className="text-blue-700">{r.name}</b>{[r.contact_name, r.phone].filter(Boolean).join('・')}</Row>)}</Section>
      <Section title="廠商" n={suppliers.length}>{suppliers.map((r) => <Row key={r.id} href={`/suppliers/${r.id}`}><b className="text-blue-700">{r.name}</b>{r.contact_name}</Row>)}</Section>
    </>
  );
}
