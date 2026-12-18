import { DIRECTIONS, INQUIRY_STATUS, SOURCES } from '@/lib/constants';
import { today } from '@/lib/dates';
import { excelResponse } from '@/lib/excel';
import { exportGuard, logExport } from '@/lib/export-guard';
import { listInquiries } from '@/lib/queries/inquiries';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const { rows } = await listInquiries(g.sp, 10000, 0);
  await logExport(g.user, 'inquiry', `匯出詢價清單 ${rows.length} 筆`);
  return excelResponse(`詢價清單_${today()}`, [{
    name: '詢價清單',
    title: '詢價清單',
    meta: [`匯出時間：${today()}`, `共 ${rows.length} 筆`],
    columns: [
      { header: '詢價編號', key: 'inquiry_no', width: 18 },
      { header: '詢價日期', key: 'inquiry_date', width: 12 },
      { header: '客戶', key: 'customer_name', width: 20 },
      { header: '品名', key: 'product_name', width: 24 },
      { header: '來源', key: 'source' },
      { header: '進出口', key: 'direction' },
      { header: '運輸方式', key: 'transport_mode' },
      { header: '起運地', key: 'origin', width: 14 },
      { header: '目的地', key: 'destination', width: 14 },
      { header: '件數', key: 'pieces', type: 'int' },
      { header: '總重量 KG', key: 'total_weight_kg', type: 'kg' },
      { header: '總材積 CBM', key: 'total_cbm', type: 'cbm' },
      { header: '詢價廠商', key: 'supplier_names', width: 16 },
      { header: '狀態', key: 'status', width: 12 },
      { header: '建檔人', key: 'created_by_name' },
    ],
    rows: rows.map((r) => ({
      ...r, source: SOURCES[r.source] ?? r.source, direction: DIRECTIONS[r.direction] ?? r.direction, status: INQUIRY_STATUS[r.status]?.label ?? r.status,
    })),
  }]);
}
