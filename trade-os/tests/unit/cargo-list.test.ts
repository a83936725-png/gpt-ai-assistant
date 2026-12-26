import { describe, expect, it } from 'vitest';
import { cellNumber, findTotalWeight, pdfItemsToRows, textToRows, type Cell } from '@/lib/cargo-list';

// 全部是測試用的假資料
const grid = (rows: (string | number | null)[][]): Cell[][] =>
  rows.map((r) => r.map((t, i) => ({ text: t == null ? '' : String(t), x0: i, x1: i + 1 })).filter((c) => c.text !== ''));

describe('格子裡的數字', () => {
  it('認得 266.8、1,234.5、266.8KG、全形數字', () => {
    expect(cellNumber('266.8')).toEqual({ n: '266.8', kg: false, ton: false });
    expect(cellNumber('1,234.5')?.n).toBe('1234.5');
    expect(cellNumber('266.8 KGS')).toEqual({ n: '266.8', kg: true, ton: false });
    expect(cellNumber('２６６．８ｋｇ')?.n).toBe('266.8');
    expect(cellNumber('1.2t')?.ton).toBe(true);
    expect(cellNumber('A-01')).toBeNull();
    expect(cellNumber('50×40×30')).toBeNull();
  });
});

describe('從明細表找總重', () => {
  it('合計列的「毛重」：毛重優先、淨重放在其他可能', () => {
    const r = findTotalWeight(grid([
      ['貨物明細表'],
      ['序號', '品名', '數量', '箱數', '毛重(KG)', '淨重(KG)', '體積(CBM)'],
      [1, '測試杯子', 100, 5, 120.5, 110, 0.6],
      [2, '測試盤子', 50, 5, 146.3, 140, 0.6],
      ['合計', null, 150, 10, 266.8, 250, 1.2],
    ]));
    expect(r.best).toMatchObject({ kg: '266.8', how: '合計列「毛重(KG)」' });
    expect(r.others.map((o) => o.kg)).toContain('250');
  });
  it('簡體字、合计在中間欄、表頭兩行（毛重 / KG）', () => {
    const r = findTotalWeight(grid([
      ['序号', '货号', '品名', '数量', '总毛重', '体积'],
      [null, null, null, null, '(KG)', '(CBM)'],
      [1, 'T-001', '测试零件', 10, 30, 0.1],
      [2, 'T-002', '测试零件', 10, 40.25, 0.1],
      [null, null, '合计', 20, 70.25, 0.2],
    ]));
    expect(r.best?.kg).toBe('70.25');
    expect(r.best?.how).toContain('合計列');
  });
  it('沒有合計列：「重量」欄每一列加總', () => {
    const r = findTotalWeight(grid([
      ['品名', '件數', '重量(KG)'],
      ['測試A', 2, '10.5'],
      ['測試B', 1, '1,200'],
    ]));
    expect(r.best).toMatchObject({ kg: '1210.5', how: '「重量(KG)」欄 2 列加總' });
  });
  it('只有單重：單重 × 數量加總', () => {
    const r = findTotalWeight(grid([
      ['品名', '數量', '單重(KG)'],
      ['測試A', 10, 2.5],
      ['測試B', 4, 3],
    ]));
    expect(r.best).toMatchObject({ kg: '37' });
    expect(r.best?.how).toContain('×');
  });
  it('文字寫著「總重量：266.8KG」', () => {
    const r = findTotalWeight(grid([['出貨明細'], ['總件數：12 箱'], ['總重量：266.8KG'], ['總體積：1.2 CBM']]));
    expect(r.best).toMatchObject({ kg: '266.8' });
    expect(r.best?.how).toContain('總重量');
  });
  it('英文 packing list：TOTAL 列的 G.W.', () => {
    const r = findTotalWeight(grid([
      ['ITEM', 'DESCRIPTION', 'CTNS', 'N.W. (KGS)', 'G.W. (KGS)', 'MEAS (CBM)'],
      ['1', 'TEST PARTS', '8', '90', '100', '0.5'],
      ['2', 'TEST PARTS', '8', '150', '166.8', '0.7'],
      ['TOTAL', '', '16', '240', '266.8', '1.2'],
    ]));
    expect(r.best?.kg).toBe('266.8');
  });
  it('有小計和總計：用總計', () => {
    const r = findTotalWeight(grid([
      ['品名', '毛重'],
      ['A', 10], ['小計', 10],
      ['B', 20], ['小計', 20],
      ['總計', 30],
    ]));
    expect(r.best?.kg).toBe('30');
  });
  it('噸換成公斤', () => {
    expect(findTotalWeight(grid([['品名', '毛重(T)'], ['A', 1.2], ['合計', 1.2]])).best?.kg).toBe('1200');
  });
  it('找不到就不猜：沒有重量欄、只有金額或材積', () => {
    expect(findTotalWeight(grid([['品名', '單價', '金額'], ['A', 10, 100], ['合計', null, 100]])).best).toBeNull();
    expect(findTotalWeight(grid([['品名', '體積(CBM)'], ['A', 1.2], ['合計', 1.2]])).best).toBeNull();
    expect(findTotalWeight([]).best).toBeNull();
  });
  it('CSV 文字（有引號、千分位）', () => {
    const r = findTotalWeight(textToRows('\uFEFF品名,數量,毛重(KG)\r\n測試A,1,"1,000.5"\r\n合計,1,"1,000.5"\r\n'));
    expect(r.best?.kg).toBe('1000.5');
  });
  it('PDF 文字依位置排成表格（數字靠右，也對得到表頭）', () => {
    const it = (str: string, x: number, y: number, w = 30) => ({ str, x, y, w, h: 10, page: 1 });
    const rows = pdfItemsToRows([
      it('品名', 50, 700), it('數量', 200, 700), it('毛重(KG)', 300, 700, 45), it('體積', 400, 700),
      it('測試A', 50, 680), it('10', 215, 680, 12), it('120.5', 318, 680, 25), it('0.6', 410, 680, 15),
      it('測試B', 50, 660), it('5', 221, 660, 6), it('146.3', 318, 660, 25), it('0.6', 410, 660, 15),
      it('合計', 50, 640), it('15', 215, 640, 12), it('266.8', 318, 640, 25), it('1.2', 410, 640, 15),
    ]);
    expect(rows).toHaveLength(4);
    expect(findTotalWeight(rows, { tol: 10 }).best).toMatchObject({ kg: '266.8', how: '合計列「毛重(KG)」' });
  });
  it('PDF 同一格被切成好幾段字：靠很近的併成一格', () => {
    const rows = pdfItemsToRows([
      { str: '毛', x: 300, y: 700, w: 10, h: 10, page: 1 }, { str: '重', x: 310, y: 700, w: 10, h: 10, page: 1 },
      { str: '合計', x: 50, y: 680, w: 20, h: 10, page: 1 }, { str: '88.5', x: 302, y: 680, w: 20, h: 10, page: 1 },
    ]);
    expect(rows[0].map((c) => c.text)).toEqual(['毛重']);
    expect(findTotalWeight(rows, { tol: 10 }).best?.kg).toBe('88.5');
  });
});
