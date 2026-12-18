import { DIRECTIONS, PRICING_METHODS, SETTLEMENT_BASIS } from '@/lib/constants';
import { excelResponse } from '@/lib/excel';
import { exportGuard, logExport } from '@/lib/export-guard';
import { settlementDetail } from '@/lib/queries/settlements';
import { isUuid } from '@/lib/validate';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await exportGuard(req, { cost: true });
  if (g instanceof Response) return g;
  const { id } = await params;
  if (!isUuid(id)) return new Response('找不到', { status: 404 });
  const d = await settlementDetail(id);
  if (!d) return new Response('找不到', { status: 404 });
  const { s, lines, totals, adjustments, payments } = d;
  await logExport(g.user, 'settlement', `匯出結帳單 ${s.settlement_no}`, id);
  return excelResponse(`${s.supplier_name}_${s.period}_結帳單_${s.settlement_no}`, [
    {
      name: '結帳明細',
      title: `${s.supplier_name} ${s.period} 對帳／結帳單（${s.currency}）`,
      meta: [
        `單號：${s.settlement_no}　期間：${s.period_start} ~ ${s.period_end}（依${SETTLEMENT_BASIS[s.basis]}）`,
        `狀態：${s.status === 'locked' ? '已鎖定' : '草稿'}　付款期限：${s.due_date ?? '—'}`,
      ],
      columns: [
        { header: '出貨日期', key: 'ship_date', width: 12 },
        { header: '案件編號', key: 'order_no', width: 18 },
        { header: '客戶名稱', key: 'customer_name', width: 18 },
        { header: '品名', key: 'product_name', width: 22 },
        { header: '進／出口', key: 'direction' },
        { header: '運輸方式', key: 'transport_mode' },
        { header: '尺寸 (cm)', key: 'dims', width: 22 },
        { header: '件數', key: 'pieces', type: 'int' },
        { header: '重量 KG', key: 'weight_kg', type: 'kg' },
        { header: '材積 CBM', key: 'cbm', type: 'cbm' },
        { header: '計價方式', key: 'pricing_method' },
        { header: '單價', key: 'unit_price', type: 'money' },
        { header: '運費', key: 'freight_amount', type: 'money', width: 13 },
        { header: '額外費用', key: 'extra_amount', type: 'money', width: 13 },
        { header: '調整', key: 'adj', type: 'money' },
        { header: '金額', key: 'line_total', type: 'money', width: 14 },
        { header: '幣別', key: 'currency' },
        { header: '已付', key: 'paid', type: 'money', width: 13 },
        { header: '未付', key: 'unpaid', type: 'money', width: 13 },
      ],
      rows: lines.map((l) => ({
        ...l.snapshot,
        direction: DIRECTIONS[l.snapshot?.direction] ?? '',
        pricing_method: PRICING_METHODS[l.snapshot?.pricing_method] ?? '',
        freight_amount: l.freight_amount, extra_amount: l.extra_amount, adj: l.adj, line_total: l.line_total, currency: l.currency, paid: l.paid, unpaid: l.unpaid,
      })),
      totals: [
        { ship_date: `合計 ${lines.length} 筆`, pieces: totals.pieces, weight_kg: totals.weight, cbm: totals.cbm, freight_amount: totals.freight, extra_amount: totals.extra, line_total: totals.items, currency: s.currency },
        { ship_date: '金額調整', line_total: totals.adjustments, currency: s.currency },
        { ship_date: '本期應付總額', line_total: totals.total, currency: s.currency, paid: s.paid, unpaid: s.unpaid },
        ...(s.supplier_stated_amount !== null ? [{ ship_date: '廠商對帳金額', line_total: s.supplier_stated_amount, currency: s.currency }] : []),
      ],
    },
    {
      name: '調整與付款',
      columns: [
        { header: '類型', key: 'type' }, { header: '日期', key: 'date', width: 12 }, { header: '明細', key: 'order_no', width: 18 },
        { header: '金額', key: 'amount', type: 'money', width: 14 }, { header: '說明', key: 'note', width: 30 }, { header: '人員', key: 'by' },
      ],
      rows: [
        ...adjustments.map((a) => ({ type: '金額調整', date: String(a.created_at).slice(0, 10), order_no: a.order_no ?? '整張', amount: a.amount, note: a.reason, by: a.by_name })),
        ...payments.map((p) => ({ type: p.voided_at ? '付款（已作廢）' : '付款', date: p.paid_date, amount: p.amount, note: [p.method, p.reference, p.notes, p.void_reason].filter(Boolean).join('／'), by: p.by_name })),
      ],
    },
  ]);
}
