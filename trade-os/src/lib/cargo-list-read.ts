import 'server-only';
import { findTotalWeight, pdfItemsToRows, textToRows, type Cell, type WeightResult } from './cargo-list';

export type ReadOutcome = { ok: true; kind: 'pdf' | 'excel' | 'csv'; result: WeightResult } | { ok: false; error: string };

const MAX_PAGES = 20;
const MAX_SHEETS = 5;
const MAX_ROWS = 3000;

/** 讀貨物明細表（PDF／Excel .xlsx／CSV）裡的總重量。只讀，不存檔。 */
export async function readCargoWeight(data: Buffer, name: string, mime: string): Promise<ReadOutcome> {
  const head = data.subarray(0, 8);
  const isPdf = head.subarray(0, 5).toString('latin1') === '%PDF-';
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  const isOle = head.toString('hex') === 'd0cf11e0a1b11ae1';
  try {
    if (isPdf) return await readPdf(data);
    if (isZip && (/\.xlsx$/i.test(name) || mime.includes('spreadsheet'))) return await readXlsx(data);
    if (isOle && (/\.xls$/i.test(name) || mime === 'application/vnd.ms-excel')) {
      return { ok: false, error: '舊版 Excel（.xls）讀不到。請在 Excel「另存新檔」成 .xlsx，或直接手動填貨重' };
    }
    if (/\.(csv|txt)$/i.test(name) || /^text\//.test(mime)) return { ok: true, kind: 'csv', result: findTotalWeight(textToRows(decodeText(data)).slice(0, MAX_ROWS)) };
    if (mime.startsWith('image/')) return { ok: false, error: '照片讀不到文字，請看照片手動填貨重' };
    return { ok: false, error: '這種檔案讀不到總重（可以讀 PDF、Excel .xlsx、CSV），請手動填貨重' };
  } catch (e) {
    const n = (e as { name?: string })?.name;
    if (n === 'PasswordException') return { ok: false, error: '這個 PDF 有密碼，讀不到總重，請手動填貨重' };
    if (n !== 'InvalidPDFException' && n !== 'FormatError') console.error('[cargo-list]', e);
    return { ok: false, error: '這個檔案打不開或格式特殊，讀不到總重，請手動填貨重' };
  }
}

function decodeText(data: Buffer): string {
  const utf8 = new TextDecoder('utf-8').decode(data);
  if (!utf8.includes('\uFFFD')) return utf8;
  // 中文 Excel 存的 CSV 常常是 GBK（簡體）或 Big5（繁體）
  for (const enc of ['gb18030', 'big5']) {
    try {
      const t = new TextDecoder(enc, { fatal: true }).decode(data);
      return t;
    } catch { /* 換下一種 */ }
  }
  return utf8;
}

async function readPdf(data: Buffer): Promise<ReadOutcome> {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const items: { str: string; x: number; y: number; w: number; h: number; page: number }[] = [];
  const pages = Math.min(pdf.numPages, MAX_PAGES);
  for (let p = 1; p <= pages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    for (const it of tc.items as { str?: string; transform?: number[]; width?: number; height?: number }[]) {
      if (!it.str || !it.transform) continue;
      items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0, h: it.height || Math.abs(it.transform[3]) || 10, page: p });
    }
  }
  await pdf.cleanup?.().catch?.(() => {});
  if (!items.some((i) => i.str.trim())) return { ok: false, error: '這個 PDF 是掃描的圖片，讀不到文字，請看檔案手動填貨重' };
  return { ok: true, kind: 'pdf', result: findTotalWeight(pdfItemsToRows(items).slice(0, MAX_ROWS), { tol: 8 }) };
}

function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v;
  if (v instanceof Date) return '';
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; result?: unknown; text?: string; error?: string };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join('');
    if ('result' in o) return cellText(o.result);
    if (typeof o.text === 'string') return o.text;
  }
  return '';
}

async function readXlsx(data: Buffer): Promise<ReadOutcome> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as unknown as ArrayBuffer);
  let best: WeightResult = { best: null, others: [] };
  for (const ws of wb.worksheets.slice(0, MAX_SHEETS)) {
    const rows: Cell[][] = [];
    // 合併儲存格：只算左上那格，寬度涵蓋整個合併範圍（兩行表頭「重量(KG)」跨在「毛重｜淨重」上面）
    const merges = (ws as unknown as { _merges?: Record<string, { model?: { right?: number } }> })._merges ?? {};
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (rows.length >= MAX_ROWS) return;
      const cells: Cell[] = [];
      row.eachCell({ includeEmpty: false }, (cell, col) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        const t = cellText(cell.value).trim();
        const right = merges[cell.address]?.model?.right;
        if (t) cells.push({ text: t, x0: col, x1: (right && right > col ? right : col) + 1 });
      });
      if (cells.length) rows.push(cells);
    });
    const r = findTotalWeight(rows);
    if (r.best && (!best.best || r.best.rank > best.best.rank)) best = r;
  }
  return { ok: true, kind: 'excel', result: best };
}
