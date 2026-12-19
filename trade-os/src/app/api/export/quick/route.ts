/** 快速報價表匯出：一列一筆，范范、小小價格並排（一公斤多少錢；比較便宜的標綠色），第一列標題合併置中 */
import ExcelJS from 'exceljs';
import { canViewCost } from '@/lib/auth';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { contentDisposition } from '@/lib/http';
import { exportGuard, logExport } from '@/lib/export-guard';
import { quickSheet } from '@/lib/queries/quick';
import { D } from '@/lib/calc';
import { cheapestOf, dimsText } from '@/lib/quick-cost';

export const dynamic = 'force-dynamic';

const SYM: Record<string, string> = { TWD: 'NT$', CNY: 'RMB ', USD: 'US$' };
const sym = (cur: string | null | undefined) => SYM[cur ?? 'TWD'] ?? `${cur} `;
const moneyFmt = (cur: string | null | undefined, suffix = '') => `"${sym(cur)}"#,##0${cur === 'TWD' || !cur ? '' : '.00'}${suffix ? `"${suffix}"` : ''}`;
/** NT$55/kg：小數有幾位就顯示幾位（最多 4 位），數字仍然可以計算 */
function perKgFmt(v: string, cur: string) {
  const dp = Math.min(4, D(v).decimalPlaces());
  return `"${sym(cur)}"#,##0${dp ? `.${'0'.repeat(dp)}` : ''}"/kg"`;
}
const asDate = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

export async function GET(req: Request) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const showCost = canViewCost(g.user);
  const suppliers = await db.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name');
  const { rows, month } = await quickSheet({ month: g.sp.month, q: g.sp.q, showCost, limit: 5000 });
  const title = `${suppliers.map((s) => s.name).join('／') || '廠商'} 價格`;
  const HEAD = ['客戶', '品名', '詢價時間', '提貨時間', '尺寸（公分）', '貨重 / 材積', '計費重量 KG', '進／出口', '海運／海快', ...suppliers.map((s) => `${s.name}（每公斤）`), 'ETA', '賣價', '賣價約合'];
  const WIDTH = [13.6, 30, 12, 12, 26, 22, 12, 9, 10, ...suppliers.map(() => 18), 12, 16, 16];
  const supCol = (i: number) => 10 + i;
  const etaCol = 10 + suppliers.length;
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
    row.getCell(5).value = dimsText(x.bulk_dims) || null;
    row.getCell(6).value = cargo || null;
    row.getCell(7).value = D(x.charge_kg).gt(0) ? Number(x.charge_kg) : null;
    row.getCell(8).value = x.direction === 'import' ? '進口' : '出口';
    row.getCell(9).value = x.transport_mode;
    const best = showCost && x.costs ? cheapestOf(x.costs, suppliers.map((s) => s.id)) : null;
    suppliers.forEach((s, i) => {
      const cc = row.getCell(supCol(i));
      const c = x.costs?.[s.id];
      if (showCost && c) {
        if (c.method === 'per_kg') {
          cc.value = Number(c.unit);
          cc.numFmt = perKgFmt(c.unit, c.currency);
        } else {
          cc.value = Number(c.total);
          cc.numFmt = moneyFmt(c.currency, ' 整筆');
        }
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
    if (x.quote_total != null) {
      row.getCell(sellCol).value = Number(x.quote_total);
      row.getCell(sellCol).numFmt = moneyFmt(x.quote_currency);
    } else if (x.sell_pricing === 'per_kg' && x.sell_unit_price != null) {
      row.getCell(sellCol).value = Number(x.sell_unit_price);
      row.getCell(sellCol).numFmt = perKgFmt(x.sell_unit_price, x.sell_currency);
      if (x.sell_price != null) { row.getCell(sellCol + 1).value = Number(x.sell_price); row.getCell(sellCol + 1).numFmt = moneyFmt(x.sell_currency); }
    } else if (x.sell_price != null) {
      row.getCell(sellCol).value = Number(x.sell_price);
      row.getCell(sellCol).numFmt = moneyFmt(x.sell_currency, ' 整筆');
    }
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
