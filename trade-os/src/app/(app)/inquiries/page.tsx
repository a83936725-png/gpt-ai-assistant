import Link from 'next/link';
import { Download, Image as ImageIcon } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { DIRECTIONS, INQUIRY_STATUS } from '@/lib/constants';
import { fmtCbm, fmtKg } from '@/lib/format';
import { getSettings } from '@/lib/settings';
import { listInquiries } from '@/lib/queries/inquiries';
import {
  Card, Empty, FilterBar, FilterInput, FilterSelect, LinkButton, PageHeader, Pager, StatusBadge, TableWrap, btnClass,
} from '@/components/ui';

export const metadata = { title: '詢價管理' };

export default async function InquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const [{ rows, total }, settings, suppliers] = await Promise.all([
    listInquiries(sp, 50, (page - 1) * 50),
    getSettings(),
    db.q<any>('select id, name from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
  ]);
  const qs = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'page') as [string, string][]).toString();
  return (
    <>
      <PageHeader
        title="詢價管理"
        sub={`共 ${total} 筆詢價`}
        actions={(
          <>
            <a className={btnClass('secondary')} href={`/api/export/inquiries?${qs}`}><Download size={15} />匯出 Excel</a>
            <LinkButton href="/inquiries/new">＋ 新增詢價</LinkButton>
          </>
        )}
      />
      <FilterBar>
        <FilterInput name="q" label="關鍵字" value={sp.q} placeholder="編號、客戶、品名、起運地、目的地" />
        <FilterSelect name="status" label="狀態" value={sp.status} options={Object.entries(INQUIRY_STATUS).map(([k, v]) => [k, v.label])} />
        <FilterSelect name="deal" label="成交" value={sp.deal} options={[['yes', '已成交'], ['no', '未成交／詢價中']]} />
        <FilterSelect name="direction" label="進出口" value={sp.direction} options={Object.entries(DIRECTIONS)} />
        <FilterSelect name="transport" label="運輸方式" value={sp.transport} options={settings.transport_modes.map((m) => [m, m])} />
        <FilterSelect name="supplier" label="詢價廠商" value={sp.supplier} options={suppliers.map((s) => [s.id, s.name])} />
        <FilterInput name="from" label="日期從" type="date" value={sp.from} />
        <FilterInput name="to" label="日期到" type="date" value={sp.to} />
      </FilterBar>
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>詢價編號</th><th>日期</th><th>客戶</th><th>品名</th><th>方向／運輸</th><th>路線</th><th className="num">件數</th><th className="num">重量 KG</th><th className="num">材積 CBM</th><th>廠商成本</th><th>狀態</th><th>建檔</th></tr></thead>
            <tbody>{rows.map((i) => (
              <tr key={i.id}>
                <td className="whitespace-nowrap"><Link className="link font-medium" href={`/inquiries/${i.id}`}>{i.inquiry_no}</Link>{i.photo_count > 0 && <ImageIcon size={13} className="ml-1 inline text-slate-400" />}</td>
                <td className="whitespace-nowrap">{i.inquiry_date}</td>
                <td>{i.customer_name}</td>
                <td className="max-w-56 truncate">{i.product_name}</td>
                <td className="whitespace-nowrap">{DIRECTIONS[i.direction]}・{i.transport_mode}</td>
                <td>{i.origin ?? '—'} → {i.destination ?? '—'}</td>
                <td className="num">{i.pieces}</td>
                <td className="num">{fmtKg(i.total_weight_kg)}</td>
                <td className="num">{fmtCbm(i.total_cbm)}</td>
                <td>{i.supplier_names ?? <span className="text-slate-400">尚未詢價</span>}</td>
                <td><StatusBadge map={INQUIRY_STATUS} value={i.status} /></td>
                <td className="whitespace-nowrap text-slate-500">{i.created_by_name}</td>
              </tr>
            ))}</tbody>
          </table>
          {!rows.length && <Empty>沒有符合的詢價</Empty>}
        </TableWrap>
        <Pager page={page} pages={Math.ceil(total / 50)} params={sp} />
      </Card>
    </>
  );
}
