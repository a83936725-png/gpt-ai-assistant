import { AR_STATUS } from '@/lib/constants';
import { today } from '@/lib/dates';
import { excelResponse } from '@/lib/excel';
import { exportGuard, logExport } from '@/lib/export-guard';
import { listReceivables } from '@/lib/queries/receivables';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const { rows, totals } = await listReceivables(g.sp, today(), 20000, 0);
  await logExport(g.user, 'receivable', `匯出客戶請款 ${rows.length} 筆`);
  return excelResponse(`客戶請款_${today()}`, [{
    name: '客戶請款',
    title: '客戶請款清單',
    meta: [`匯出時間：${today()}`, '不同幣別分開加總，不直接相加'],
    columns: [
      { header: '請款編號', key: 'receivable_no', width: 18 },
      { header: '客戶', key: 'customer_name', width: 20 },
      { header: '案件編號', key: 'order_no', width: 18 },
      { header: '品名', key: 'product_name', width: 24 },
      { header: '出貨日', key: 'actual_ship_date', width: 12 },
      { header: '建議請款日', key: 'planned_bill_date', width: 12 },
      { header: '請款日', key: 'billed_date', width: 12 },
      { header: '付款期限', key: 'due_date', width: 12 },
      { header: '幣別', key: 'currency' },
      { header: '應收金額', key: 'amount', type: 'money', width: 14 },
      { header: '已收金額', key: 'received', type: 'money', width: 14 },
      { header: '未收金額', key: 'outstanding', type: 'money', width: 14 },
      { header: '最後收款日', key: 'last_paid_date', width: 12 },
      { header: '狀態', key: 'status' },
    ],
    rows: rows.map((r) => ({ ...r, status: AR_STATUS[r.status]?.label ?? r.status })),
    totals: totals.map((t) => ({ receivable_no: `${t.currency} 合計（${t.n} 筆）`, currency: t.currency, amount: t.amount, received: t.received, outstanding: t.outstanding })),
  }]);
}
