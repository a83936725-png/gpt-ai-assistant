import { canViewCost } from '@/lib/auth';
import { AR_STATUS, DIRECTIONS, INQUIRY_STATUS } from '@/lib/constants';
import { today } from '@/lib/dates';
import { excelResponse, type Col } from '@/lib/excel';
import { exportGuard, logExport } from '@/lib/export-guard';
import { listOrders } from '@/lib/queries/orders';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const cost = canViewCost(g.user);
  const { rows } = await listOrders(g.sp, today(), 10000, 0);
  await logExport(g.user, 'order', `匯出成交案件 ${rows.length} 筆`);
  const columns: Col[] = [
    { header: '案件編號', key: 'order_no', width: 18 },
    { header: '詢價編號', key: 'inquiry_no', width: 18 },
    { header: '成交日期', key: 'confirmed_date', width: 12 },
    { header: '客戶', key: 'customer_name', width: 20 },
    { header: '品名', key: 'product_name', width: 24 },
    { header: '進出口', key: 'direction' },
    { header: '運輸方式', key: 'transport_mode' },
    { header: '合作廠商', key: 'supplier_name', width: 14 },
    { header: '報價單', key: 'quotation', width: 18 },
    { header: '銷售幣別', key: 'sales_currency' },
    { header: '銷售金額', key: 'sales', type: 'money', width: 14 },
    ...(cost ? [
      { header: '預估成本幣別', key: 'est_cost_currency' },
      { header: '預估成本', key: 'est_cost', type: 'money' as const, width: 14 },
      { header: '預估毛利', key: 'est_profit', type: 'money' as const, width: 14 },
      { header: '預估毛利率 %', key: 'est_margin', type: 'num' as const },
    ] : []),
    { header: '預計出貨', key: 'expected_ship_date', width: 12 },
    { header: '實際出貨', key: 'actual_ship_date', width: 12 },
    { header: '實際到貨', key: 'actual_arrival_date', width: 12 },
    { header: '請款狀態', key: 'ar_status' },
    { header: '案件狀態', key: 'status' },
  ];
  return excelResponse(`成交案件_${today()}`, [{
    name: '成交案件',
    title: '成交案件',
    meta: [`匯出時間：${today()}`, '金額依各自幣別列示，不同幣別請勿直接相加'],
    columns,
    rows: rows.map((r) => ({
      ...r,
      direction: DIRECTIONS[r.direction],
      quotation: `${r.quotation_no} v${r.version_no}`,
      sales: r.actual_sales_amount ?? r.sales_amount,
      ar_status: r.ar_status ? AR_STATUS[r.ar_status]?.label : '尚未出貨',
      status: INQUIRY_STATUS[r.status]?.label ?? r.status,
    })),
  }]);
}
