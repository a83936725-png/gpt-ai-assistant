/** 快速報價表匯出：版面跟「小三通報價.xlsx」一樣（第一列廠商名稱置中、欄位與欄寬相同） */
import ExcelJS from 'exceljs';
import { canViewCost } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { contentDisposition } from '@/lib/http';
import { exportGuard, logExport } from '@/lib/export-guard';
import { quickSheet } from '@/lib/queries/quick';
import { isUuid } from '@/lib/validate';

export const dynamic = 'force-dynamic';

const HEAD = ['客戶', '品名', '詢價時間', '提貨時間', '貨重 / 材積', '進口', '出口', 'ETA', '賣價'];
const WIDTH = [13.6, 36, 12, 12, 22, 31.9, 34, 21, 20];
const moneyFmt = (cur: string | null | undefined) => (cur === 'TWD' || !cur ? '"TWD "#,##0' : `"${cur} "#,##0.00`);
const asDate = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const showCost = canViewCost(g.user);
  const tab = g.sp.tab || 'all';
  const sup = isUuid(tab) ? await db.one<{ name: string }>('select name from suppliers where id = $1', [tab]) : null;
  const title = sup?.name ?? ({ other: '其他廠商', none: '未指定廠商', all: '全部' } as Record<string, string>)[tab] ?? '全部';
  const { rows, month } = await quickSheet({ tab, month: g.sp.month, q: g.sp.q, showCost, limit: 5000 });

  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet(title.slice(0, 31).replace(/[\\/*?:[\]]/g, '_'));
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
    const costCol = x.direction === 'import' ? 6 : 7;
    const cc = row.getCell(costCol);
    if (showCost && x.cost_total != null) { cc.value = Number(x.cost_total); cc.numFmt = moneyFmt(x.cost_currency); } else cc.value = '✓';
    cc.alignment = { horizontal: 'center' };
    row.getCell(8).value = asDate(x.eta_date);
    const sell = x.quote_total ?? x.sell_price;
    if (sell != null) { row.getCell(9).value = Number(sell); row.getCell(9).numFmt = moneyFmt(x.quote_total != null ? x.quote_currency : x.sell_currency); }
    for (const c of [3, 4, 8]) row.getCell(c).numFmt = 'm/d';
    r += 1;
  }
  ws.views = [{ state: 'frozen', ySplit: 2 }];

  await logExport(g.user, 'inquiry', `匯出快速報價表「${title}」${rows.length} 筆`);
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': contentDisposition('attachment', `小三通報價_${title}_${month ?? today()}.xlsx`),
      'Cache-Control': 'no-store',
    },
  });
}
