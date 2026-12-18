import Link from 'next/link';
import { Download } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { DIRECTIONS, INQUIRY_STATUS } from '@/lib/constants';
import { getSettings } from '@/lib/settings';
import { listOrders } from '@/lib/queries/orders';
import {
  Badge, Card, Empty, FilterBar, FilterInput, FilterSelect, PageHeader, Pager, QuickTabs, StatusBadge, TableWrap, btnClass,
} from '@/components/ui';

export const metadata = { title: '出貨管理' };

const ORDER_BY: Record<string, string> = {
  pending: 'sh.expected_ship_date asc nulls last, o.confirmed_date',
  transit: 'sh.expected_arrival_date asc nulls last, sh.actual_ship_date',
  arrived: 'sh.actual_arrival_date desc',
};

export default async function ShipmentsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const stage = sp.stage ?? 'pending';
  const page = Math.max(1, Number(sp.page) || 1);
  const t = today();
  const [{ rows, total }, suppliers, settings, counts] = await Promise.all([
    listOrders({ ...sp, stage: stage === 'all' ? undefined : stage }, t, 50, (page - 1) * 50, ORDER_BY[stage] ?? 'coalesce(sh.actual_ship_date, sh.expected_ship_date) desc nulls last'),
    db.q<any>('select id, name from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
    getSettings(),
    db.one<any>(`select
        count(*) filter (where sh.actual_ship_date is null and i.status not in ('cancelled', 'closed'))::int as pending,
        count(*) filter (where sh.actual_ship_date is not null and sh.actual_arrival_date is null and i.status <> 'cancelled')::int as transit
      from orders o join inquiries i on i.id = o.inquiry_id join shipments sh on sh.order_id = o.id where o.deleted_at is null`),
  ]);
  const qs = new URLSearchParams(Object.entries({ ...sp, stage }).filter(([k, v]) => v && k !== 'page') as [string, string][]).toString();
  return (
    <>
      <PageHeader
        title="出貨管理"
        sub="點案件編號進入出貨資料：填寫實際出貨日、實際尺寸重量與實際費用。出貨不會自動標記已請款或已收款。"
        actions={<a className={btnClass('secondary')} href={`/api/export/shipments?${qs}`}><Download size={15} />匯出 Excel</a>}
      />
      <QuickTabs param="stage" value={stage} params={sp} allLabel={null} options={[
        ['pending', <>待出貨 <Badge tone="orange">{counts?.pending ?? 0}</Badge></>],
        ['transit', <>已出貨・運送中 <Badge tone="blue">{counts?.transit ?? 0}</Badge></>],
        ['arrived', '已到貨'],
        ['all', '全部'],
      ]} />
      <FilterBar>
        <input type="hidden" name="stage" value={stage} />
        <FilterInput name="q" label="關鍵字" value={sp.q} placeholder="案件編號、客戶、品名、物流單號" />
        <FilterSelect name="transport" label="運輸方式" value={sp.transport} options={settings.transport_modes.map((m) => [m, m])} />
        <FilterSelect name="supplier" label="合作廠商" value={sp.supplier} options={suppliers.map((s) => [s.id, s.name])} />
        <FilterInput name="from" label="出貨日從" type="date" value={sp.from} />
        <FilterInput name="to" label="出貨日到" type="date" value={sp.to} />
      </FilterBar>
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>案件編號</th><th>客戶</th><th>品名</th><th>方向／運輸</th><th>廠商</th><th>預計出貨</th><th>實際出貨</th><th>預計到貨</th><th>實際到貨</th><th>物流單號</th><th>報關</th><th>狀態</th></tr></thead>
            <tbody>{rows.map((o) => {
              const late = !o.actual_ship_date && o.expected_ship_date && o.expected_ship_date < t;
              return (
                <tr key={o.id}>
                  <td className="whitespace-nowrap"><Link className="link font-medium" href={`/orders/${o.id}`}>{o.order_no}</Link></td>
                  <td>{o.customer_name}</td>
                  <td className="max-w-48 truncate">{o.product_name}</td>
                  <td className="whitespace-nowrap">{DIRECTIONS[o.direction]}・{o.transport_mode}</td>
                  <td>{o.supplier_name}</td>
                  <td className={late ? 'whitespace-nowrap font-medium text-red-600' : 'whitespace-nowrap'}>{o.expected_ship_date ?? '—'}{late && '（已過）'}</td>
                  <td className="whitespace-nowrap">{o.actual_ship_date ?? '—'}</td>
                  <td className="whitespace-nowrap">{o.expected_arrival_date ?? '—'}</td>
                  <td className="whitespace-nowrap">{o.actual_arrival_date ?? '—'}</td>
                  <td>{o.tracking_no ?? '—'}</td>
                  <td>{o.customs_status ?? '—'}</td>
                  <td><StatusBadge map={INQUIRY_STATUS} value={o.status} /></td>
                </tr>
              );
            })}</tbody>
          </table>
          {!rows.length && <Empty>沒有符合的出貨</Empty>}
        </TableWrap>
        <Pager page={page} pages={Math.ceil(total / 50)} params={{ ...sp, stage }} />
      </Card>
    </>
  );
}
