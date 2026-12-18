import { DIRECTIONS, INQUIRY_STATUS } from '@/lib/constants';
import { today } from '@/lib/dates';
import { excelResponse } from '@/lib/excel';
import { exportGuard, logExport } from '@/lib/export-guard';
import { listOrders } from '@/lib/queries/orders';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const stage = g.sp.stage === 'all' ? undefined : g.sp.stage;
  const { rows } = await listOrders({ ...g.sp, stage }, today(), 10000, 0, 'coalesce(sh.actual_ship_date, sh.expected_ship_date) desc nulls last');
  await logExport(g.user, 'shipment', `匯出出貨清單 ${rows.length} 筆`);
  return excelResponse(`出貨清單_${today()}`, [{
    name: '出貨清單',
    title: '出貨清單',
    meta: [`匯出時間：${today()}`],
    columns: [
      { header: '案件編號', key: 'order_no', width: 18 },
      { header: '客戶', key: 'customer_name', width: 20 },
      { header: '品名', key: 'product_name', width: 24 },
      { header: '進出口', key: 'direction' },
      { header: '運輸方式', key: 'transport_mode' },
      { header: '起運地', key: 'origin', width: 14 },
      { header: '目的地', key: 'destination', width: 14 },
      { header: '合作廠商', key: 'supplier_name', width: 14 },
      { header: '預計出貨', key: 'expected_ship_date', width: 12 },
      { header: '實際出貨', key: 'actual_ship_date', width: 12 },
      { header: '預計到貨', key: 'expected_arrival_date', width: 12 },
      { header: '實際到貨', key: 'actual_arrival_date', width: 12 },
      { header: '物流單號', key: 'tracking_no', width: 18 },
      { header: '報關進度', key: 'customs_status', width: 14 },
      { header: '狀態', key: 'status' },
    ],
    rows: rows.map((r) => ({ ...r, direction: DIRECTIONS[r.direction], status: INQUIRY_STATUS[r.status]?.label ?? r.status })),
  }]);
}
