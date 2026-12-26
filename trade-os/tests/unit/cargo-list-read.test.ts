import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { readCargoWeight } from '@/lib/cargo-list-read';

// 測試用的假檔案（現做，不放真的明細表）

/** 做一個最小的 PDF：每段字放在指定位置（只用英文字型） */
function makePdf(texts: [string, number, number][]): Buffer {
  const content = texts.length
    ? `BT /F1 10 Tf\n${texts.map(([s, x, y]) => `1 0 0 1 ${x} ${y} Tm (${s.replace(/[()\\]/g, '\\$&')}) Tj`).join('\n')}\nET`
    : '';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

describe('讀檔案裡的總重', () => {
  it('Excel：合併的標題列、合計是公式（用算好的結果）', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('明細');
    ws.addRow(['測試出貨明細表']);
    ws.mergeCells('A1:F1');
    ws.addRow(['序號', '品名', '數量', { richText: [{ text: '毛重' }, { text: '(KG)' }] }, '淨重(KG)', '體積(CBM)']);
    ws.addRow([1, '測試杯', 100, 120.5, 110, 0.6]);
    ws.addRow([2, '測試盤', 50, 146.3, 140, 0.6]);
    ws.addRow(['合計', null, { formula: 'SUM(C3:C4)', result: 150 }, { formula: 'SUM(D3:D4)', result: 266.8 }, { formula: 'SUM(E3:E4)', result: 250 }, 1.2]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const r = await readCargoWeight(buf, '明細.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(r.ok && r.kind).toBe('excel');
    if (r.ok) {
      expect(r.result.best).toMatchObject({ kg: '266.8', how: '合計列「毛重(KG)」' });
      expect(r.result.others[0]?.kg).toBe('250');
      expect(r.result.cbm).toMatchObject({ v: '1.2', how: '合計列「體積(CBM)」' });
      expect(r.result.pieces).toBeNull(); // 只有「數量」，沒有箱數
    }
  });
  it('Excel：第一張工作表沒有，第二張有', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('說明').addRow(['這張只是說明']);
    const ws = wb.addWorksheet('Packing');
    ws.addRow(['DESCRIPTION', 'G.W.(KGS)']);
    ws.addRow(['TEST', 88]);
    ws.addRow(['TOTAL', 88]);
    const r = await readCargoWeight(Buffer.from(await wb.xlsx.writeBuffer()), 'p.xlsx', '');
    expect(r.ok && r.result.best?.kg).toBe('88');
  });
  it('PDF：依文字位置對到「G.W.」欄的 TOTAL', async () => {
    const pdf = makePdf([
      ['ITEM', 50, 700], ['QTY', 200, 700], ['N.W.(KG)', 280, 700], ['G.W.(KG)', 360, 700], ['CBM', 440, 700],
      ['TEST A', 50, 680], ['10', 205, 680], ['110', 290, 680], ['120.5', 368, 680], ['0.6', 445, 680],
      ['TEST B', 50, 660], ['5', 208, 660], ['140', 290, 660], ['146.3', 368, 660], ['0.6', 445, 660],
      ['TOTAL', 50, 640], ['15', 205, 640], ['250', 290, 640], ['266.8', 368, 640], ['1.2', 445, 640],
    ]);
    const r = await readCargoWeight(pdf, 'list.pdf', 'application/pdf');
    expect(r.ok && r.kind).toBe('pdf');
    if (r.ok) expect(r.result.best).toMatchObject({ kg: '266.8', how: '合計列「G.W.(KG)」' });
  });
  it('PDF 沒有文字（掃描圖片）：說讀不到', async () => {
    const r = await readCargoWeight(makePdf([]), 'scan.pdf', 'application/pdf');
    expect(r).toEqual({ ok: false, error: expect.stringContaining('掃描') });
  });
  it('CSV 是 GBK 編碼（簡體 Excel 存的）也讀得到', async () => {
    // "品,毛重\r\nA,10.5\r\n合计,10.5\r\n"：毛 C3AB、重 D6D8、合 BACF、计 BCC6、品 C6B7
    const gbk = Buffer.concat([
      Buffer.from([0xc6, 0xb7]), Buffer.from(','), Buffer.from([0xc3, 0xab, 0xd6, 0xd8]), Buffer.from('\r\nA,10.5\r\n'),
      Buffer.from([0xba, 0xcf, 0xbc, 0xc6]), Buffer.from(',10.5\r\n'),
    ]);
    const r = await readCargoWeight(gbk, 'list.csv', 'text/csv');
    expect(r.ok && r.result.best?.kg).toBe('10.5');
  });
  it('舊版 .xls、照片、其他檔案：說清楚讀不到', async () => {
    const xls = Buffer.from('d0cf11e0a1b11ae1000000000000', 'hex');
    expect(await readCargoWeight(xls, 'old.xls', 'application/vnd.ms-excel')).toEqual({ ok: false, error: expect.stringContaining('.xlsx') });
    expect(await readCargoWeight(Buffer.from([0xff, 0xd8, 0xff]), 'a.jpg', 'image/jpeg')).toEqual({ ok: false, error: expect.stringContaining('照片') });
    expect(await readCargoWeight(Buffer.from('xx'), 'a.docx', 'application/zip')).toEqual({ ok: false, error: expect.stringContaining('讀不到') });
  });
  it('壞掉的 PDF：不會當掉，說打不開', async () => {
    const r = await readCargoWeight(Buffer.from('%PDF-1.4\ngarbage'), 'bad.pdf', 'application/pdf');
    expect(r.ok).toBe(false);
  });
});
