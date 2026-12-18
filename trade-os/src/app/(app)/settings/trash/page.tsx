import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { fmtDateTime } from '@/lib/format';
import { restoreDeleted } from '@/actions/master';
import { Card, Empty, PageHeader, TableWrap } from '@/components/ui';
import { ActionButton } from '@/components/client';

export const metadata = { title: '資源回收筒' };

export default async function TrashPage() {
  const user = await requireUser();
  const cost = canViewCost(user);
  const parts = [
    `select 'customer' as entity, '客戶' as label, id, name as title, deleted_at from customers where deleted_at is not null`,
    `select 'inquiry', '詢價', id, inquiry_no || ' ' || product_name, deleted_at from inquiries where deleted_at is not null`,
    `select 'quotation', '報價單', id, quotation_no, deleted_at from quotations where deleted_at is not null`,
    `select 'calendar_event', '行事曆', id, title, deleted_at from calendar_events where deleted_at is not null`,
    `select 'attachment', '附件', id, file_name, deleted_at from cargo_attachments where deleted_at is not null`,
    ...(cost ? [
      `select 'supplier', '廠商', id, name, deleted_at from suppliers where deleted_at is not null`,
      `select 'charge_rule', '計費規則', id, name, deleted_at from charge_rules where deleted_at is not null`,
      `select 'supplier_quote', '廠商成本', sq.id, s.name || ' ' || sq.quote_date || ' ' || sq.currency || ' ' || sq.estimated_total, sq.deleted_at
         from supplier_quotes sq join suppliers s on s.id = sq.supplier_id where sq.deleted_at is not null`,
    ] : []),
  ];
  const rows = await db.q<any>(`select * from (${parts.join(' union all ')}) x order by deleted_at desc limit 300`);
  return (
    <>
      <PageHeader title="資源回收筒" back={{ href: '/settings', label: '系統設定' }} sub="刪除的資料不會真的消失，可以在這裡復原" />
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>類型</th><th>內容</th><th>刪除時間</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={`${r.entity}-${r.id}`}>
                <td>{r.label}</td>
                <td>{r.title}</td>
                <td className="whitespace-nowrap text-xs">{fmtDateTime(r.deleted_at)}</td>
                <td><ActionButton confirm={`復原「${r.title}」？`} action={restoreDeleted.bind(null, r.entity, r.id)}>復原</ActionButton></td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <Empty>資源回收筒是空的</Empty>}
        </TableWrap>
      </Card>
    </>
  );
}
