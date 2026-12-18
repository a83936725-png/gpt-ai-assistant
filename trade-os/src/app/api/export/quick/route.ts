/** 快速報價表匯出：一列一筆，范范、小小價格並排（比較便宜的標綠色），第一列標題合併置中 */
import ExcelJS from 'exceljs';
import { canViewCost } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { contentDisposition } from '@/lib/http';
import { exportGuard, logExport } from '@/lib/export-guard';
import { quickSheet } from '@/lib/queries/quick';
import { cheapestOf } from '@/lib/quick-cost';

export const dynamic = 'force-dynamic';

const moneyFmt = (cur: string | null | undefined) => (cur === 'TWD' || !cur ? '"TWD "#,##0' : `"${cur} "#,##0.00`);
const asDate = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const showCost = canViewCost(g.user);
  const suppliers = await db.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name');
  const { rows, month } = await quickSheet({ month: g.sp.month, q: g.sp.q, showCost, limit: 5000 });
  const title = `${suppliers.map((s) => s.name).join('／') || '廠商'} 價格`;
  const HEAD = ['客戶', '品名', '詢價時間', '提貨時間', '貨重 / 材積', '進／出口', ...suppliers.map((s) => s.name), 'ETA', '賣價'];
  const WIDTH = [13.6, 36, 12, 12, 22, 9, ...suppliers.map(() => 18), 12, 16];
  const supCol = (i: number) => 7 + i;
  const etaCol = 7 + suppliers.length;
  const sellCol = etaCol + 1;

  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet('快速報價表');
  ws.mergeCells(1, 1, 1, HEAD.length);
  const t = ws.getCell(1, 1);
  t.value = month ? `${title}（${month}）` : title;
  t.font = { bold: true, size: 14 };
  t.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 24;
  HEAD.forEach((h, i) => {
    const c = ws.getCell(2, i + 1);
    c.value = h;
    c.font = { bold: true };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.border = { bottom: { style: 'thin', color: { argb: 'FF94A3B8' } } };
    ws.getColumn(i + 1).width = WIDTH[i];
  });

  let r = 3;
  for (const x of rows) {
    const cargo = [
      x.weight_kg != null && Number(x.weight_kg) > 0 ? `${Number(x.weight_kg)} KG` : '',
      x.cbm != null && Number(x.cbm) > 0 ? `${Number(x.cbm)} CBM` : '',
    ].filter(Boolean).join(' / ') + (x.pieces ? `（${x.pieces} 件）` : '');
    const row = ws.getRow(r);
    row.getCell(1).value = x.customer_name;
    row.getCell(2).value = x.product_name;
    row.getCell(3).value = asDate(x.inquiry_date);
    row.getCell(4).value = asDate(x.pickup_date);
    row.getCell(5).value = cargo || null;
    row.getCell(6).value = x.direction === 'import' ? '進口' : '出口';
    const best = showCost && x.costs ? cheapestOf(x.costs, suppliers.map((s) => s.id)) : null;
    suppliers.forEach((s, i) => {
      const cc = row.getCell(supCol(i));
      const c = x.costs?.[s.id];
      if (showCost && c) {
        cc.value = Number(c.total);
        cc.numFmt = moneyFmt(c.currency);
        if (best === s.id) {
          cc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
          cc.font = { bold: true, color: { argb: 'FF15803D' } };
        }
      } else if (x.quoted.includes(s.id)) {
        cc.value = '✓';
        cc.alignment = { horizontal: 'center' };
      }
    });
    row.getCell(etaCol).value = asDate(x.eta_date);
    const sell = x.quote_total ?? x.sell_price;
    if (sell != null) { row.getCell(sellCol).value = Number(sell); row.getCell(sellCol).numFmt = moneyFmt(x.quote_total != null ? x.quote_currency : x.sell_currency); }
    for (const c of [3, 4, etaCol]) row.getCell(c).numFmt = 'm/d';
    r += 1;
  }
  ws.views = [{ state: 'frozen', ySplit: 2 }];

  await logExport(g.user, 'inquiry', `匯出快速報價表 ${month ?? '全部月份'} ${rows.length} 筆`);
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': contentDisposition('attachment', `小三通報價_${month ?? today()}.xlsx`),
      'Cache-Control': 'no-store',
    },
  });
}
