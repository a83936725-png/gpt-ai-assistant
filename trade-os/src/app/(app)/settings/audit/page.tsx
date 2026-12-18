import { requireAdminPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { isDate } from '@/lib/dates';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { Card, Empty, FilterBar, FilterInput, FilterSelect, PageHeader, Pager, TableWrap } from '@/components/ui';

export const metadata = { title: '操作紀錄' };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireAdminPage();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where: string[] = [];
  if (sp.q?.trim()) { const k = p(`%${sp.q.trim()}%`); where.push(`(summary ilike ${k} or user_name ilike ${k})`); }
  if (sp.entity && AUDIT_ENTITIES[sp.entity]) where.push(`entity_type = ${p(sp.entity)}`);
  if (sp.action && AUDIT_ACTIONS[sp.action]) where.push(`action = ${p(sp.action)}`);
  if (sp.user) where.push(`user_id::text = ${p(sp.user)}`);
  if (isDate(sp.from)) where.push(`created_at >= (${p(sp.from)}::date::timestamp at time zone 'Asia/Taipei')`);
  if (isDate(sp.to)) where.push(`created_at < ((${p(sp.to)}::date + 1)::timestamp at time zone 'Asia/Taipei')`);
  const w = where.length ? `where ${where.join(' and ')}` : '';
  const [rows, count, users] = await Promise.all([
    db.q<any>(`select * from audit_logs ${w} order by created_at desc, id desc limit 100 offset ${(page - 1) * 100}`, params),
    db.one<{ n: number }>(`select count(*)::int as n from audit_logs ${w}`, params),
    db.q<any>('select id, display_name from users order by display_name'),
  ]);
  return (
    <>
      <PageHeader title="操作紀錄" back={{ href: '/settings', label: '系統設定' }} sub={`共 ${count?.n ?? 0} 筆；紀錄只能新增，不能修改或刪除`} />
      <FilterBar>
        <FilterInput name="q" label="關鍵字" value={sp.q} placeholder="內容、人員" />
        <FilterSelect name="entity" label="資料類型" value={sp.entity} options={Object.entries(AUDIT_ENTITIES)} />
        <FilterSelect name="action" label="動作" value={sp.action} options={Object.entries(AUDIT_ACTIONS)} />
        <FilterSelect name="user" label="人員" value={sp.user} options={users.map((u) => [u.id, u.display_name])} />
        <FilterInput name="from" label="從" type="date" value={sp.from} />
        <FilterInput name="to" label="到" type="date" value={sp.to} />
      </FilterBar>
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>時間</th><th>人員</th><th>動作</th><th>資料</th><th>內容</th><th>修改前 → 修改後</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at)}</td>
                <td className="whitespace-nowrap">{r.user_name ?? '系統'}</td>
                <td className="whitespace-nowrap">{AUDIT_ACTIONS[r.action] ?? r.action}</td>
                <td className="whitespace-nowrap">{AUDIT_ENTITIES[r.entity_type] ?? r.entity_type}</td>
                <td>{r.summary}{r.ip && <div className="text-[11px] text-slate-400">IP {r.ip}</div>}</td>
                <td className="max-w-96 text-[11px] text-slate-500">
                  {r.before && r.after && typeof r.before === 'object' && !Array.isArray(r.before)
                    ? Object.keys(r.after).slice(0, 8).map((k) => <div key={k} className="truncate">{k}：{JSON.stringify(r.before[k] ?? null)} → {JSON.stringify(r.after[k] ?? null)}</div>)
                    : null}
                </td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <Empty>沒有紀錄</Empty>}
        </TableWrap>
        <Pager page={page} pages={Math.ceil((count?.n ?? 0) / 100)} params={sp} />
      </Card>
    </>
  );
}
