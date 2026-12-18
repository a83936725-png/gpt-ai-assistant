import Link from 'next/link';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { DIRECTIONS, QUOTATION_STATUS } from '@/lib/constants';
import { fmtMoney, fmtPct } from '@/lib/format';
import { isDate } from '@/lib/dates';
import { getSettings } from '@/lib/settings';
import {
  Card, Empty, FilterBar, FilterInput, FilterSelect, LinkButton, PageHeader, StatusBadge, TableWrap, Pager,
} from '@/components/ui';

export const metadata = { title: '報價管理' };

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser();
  const cost = canViewCost(user);
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = ['q.deleted_at is null'];
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (sp.q?.trim()) { const k = p(`%${sp.q.trim()}%`); where.push(`(q.quotation_no ilike ${k} or v.customer_name ilike ${k} or v.product_name ilike ${k} or v.origin ilike ${k} or v.destination ilike ${k} or i.inquiry_no ilike ${k})`); }
  if (sp.status && QUOTATION_STATUS[sp.status]) where.push(`q.status = ${p(sp.status)}`);
  if (sp.direction) where.push(`v.direction = ${p(sp.direction)}`);
  if (sp.transport) where.push(`v.transport_mode = ${p(sp.transport)}`);
  if (isDate(sp.from)) where.push(`v.quote_date >= ${p(sp.from)}`);
  if (isDate(sp.to)) where.push(`v.quote_date <= ${p(sp.to)}`);
  const base = `from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
    join inquiries i on i.id = q.inquiry_id left join suppliers s on s.id = v.selected_supplier_id where ${where.join(' and ')}`;
  const [rows, count, settings] = await Promise.all([
    db.q<any>(`select q.*, v.quote_date, v.valid_until, v.customer_name, v.product_name, v.direction, v.transport_mode, v.origin, v.destination,
        v.total_amount, v.currency, v.est_profit, v.est_margin, s.name as supplier_name, i.inquiry_no ${base}
        order by v.quote_date desc, q.quotation_no desc limit 50 offset ${(page - 1) * 50}`, params),
    db.one<{ n: number }>(`select count(*)::int as n ${base}`, params),
    getSettings(),
  ]);
  return (
    <>
      <PageHeader title="報價管理" sub={`共 ${count?.n ?? 0} 張報價單（可查詢所有歷史報價）`} actions={<LinkButton href="/quotations/new" variant="teal">＋ 新增報價</LinkButton>} />
      <FilterBar>
        <FilterInput name="q" label="關鍵字" value={sp.q} placeholder="報價/詢價編號、客戶、品名、地點" />
        <FilterSelect name="status" label="狀態" value={sp.status} options={Object.entries(QUOTATION_STATUS).map(([k, v]) => [k, v.label])} />
        <FilterSelect name="direction" label="進出口" value={sp.direction} options={Object.entries(DIRECTIONS)} />
        <FilterSelect name="transport" label="運輸方式" value={sp.transport} options={settings.transport_modes.map((m) => [m, m])} />
        <FilterInput name="from" label="日期從" type="date" value={sp.from} />
        <FilterInput name="to" label="日期到" type="date" value={sp.to} />
      </FilterBar>
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>報價單號</th><th>報價日期</th><th>有效期限</th><th>客戶</th><th>品名</th><th>方向／運輸</th><th>版本</th><th className="num">報價金額</th>{cost && <th>採用廠商</th>}{cost && <th className="num">毛利率</th>}<th>狀態</th></tr></thead>
            <tbody>{rows.map((q) => (
              <tr key={q.id}>
                <td><Link className="link font-medium" href={`/quotations/${q.id}`}>{q.quotation_no}</Link></td>
                <td>{q.quote_date}</td><td>{q.valid_until ?? '—'}</td><td>{q.customer_name}</td><td className="max-w-56 truncate">{q.product_name}</td>
                <td className="whitespace-nowrap">{DIRECTIONS[q.direction]}・{q.transport_mode}</td><td>v{q.current_version}</td>
                <td className="num">{fmtMoney(q.total_amount, q.currency)}</td>
                {cost && <td>{q.supplier_name ?? '—'}</td>}
                {cost && <td className="num">{fmtPct(q.est_margin)}</td>}
                <td><StatusBadge map={QUOTATION_STATUS} value={q.status} /></td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <Empty>沒有符合的報價</Empty>}
        </TableWrap>
        <Pager page={page} pages={Math.ceil((count?.n ?? 0) / 50)} params={sp} />
      </Card>
    </>
  );
}
