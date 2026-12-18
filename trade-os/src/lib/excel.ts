import 'server-only';
import ExcelJS from 'exceljs';
import { contentDisposition } from './http';

export type ColType = 'text' | 'money' | 'num' | 'int' | 'cbm' | 'kg' | 'rate' | 'pct' | 'date';
export interface Col { header: string; key: string; width?: number; type?: ColType }
export interface SheetSpec {
  name: string;
  title?: string;
  meta?: string[];
  columns: Col[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown>[];
}

const FMT: Partial<Record<ColType, string>> = {
  money: '#,##0.00', num: '#,##0.##', int: '#,##0', cbm: '#,##0.0000', kg: '#,##0.00', rate: '0.0000##', pct: '0.0%',
};

function cell(v: unknown, type?: ColType) {
  if (v === null || v === undefined || v === '') return null;
  if (type && type !== 'text' && type !== 'date') {
    const n = Number(v);
    return Number.isFinite(n) ? n : String(v);
  }
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

export async function buildWorkbook(sheets: SheetSpec[]) {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31).replace(/[\\/*?:[\]]/g, '_'));
    let r = 1;
    if (s.title) {
      ws.getCell(r, 1).value = s.title;
      ws.getCell(r, 1).font = { bold: true, size: 14 };
      r += 1;
    }
    for (const m of s.meta ?? []) { ws.getCell(r, 1).value = m; ws.getCell(r, 1).font = { color: { argb: 'FF475569' } }; r += 1; }
    if (s.title || s.meta?.length) r += 1;
    const head = ws.getRow(r);
    s.columns.forEach((c, i) => {
      const x = head.getCell(i + 1);
      x.value = c.header;
      x.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
      x.alignment = { vertical: 'middle', wrapText: true };
      ws.getColumn(i + 1).width = c.width ?? Math.max(10, c.header.length * 2 + 2);
    });
    const headerRow = r;
    r += 1;
    const write = (row: Record<string, unknown>, bold = false) => {
      const xr = ws.getRow(r);
      s.columns.forEach((c, i) => {
        const x = xr.getCell(i + 1);
        x.value = cell(row[c.key], c.type) as ExcelJS.CellValue;
        if (c.type && FMT[c.type]) x.numFmt = FMT[c.type]!;
        if (bold) { x.font = { bold: true }; x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }; }
      });
      r += 1;
    };
    s.rows.forEach((row) => write(row));
    (s.totals ?? []).forEach((row) => write(row, true));
    ws.views = [{ state: 'frozen', ySplit: headerRow }];
    if (s.rows.length) ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + s.rows.length, column: s.columns.length } };
  }
  return wb;
}

export async function excelResponse(filename: string, sheets: SheetSpec[]) {
  const wb = await buildWorkbook(sheets);
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': contentDisposition('attachment', filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`),
      'Cache-Control': 'no-store',
    },
  });
}
