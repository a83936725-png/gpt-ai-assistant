import { D } from './calc';

/**
 * 從貨物明細表（出貨電子檔）讀出總重量。
 * 輸入是一列一列的格子（Excel 的儲存格，或 PDF 依位置排好的文字），每格有左右位置 x0～x1：
 *   Excel：第幾欄（x0 = 欄號，x1 = 欄號 + 1）；PDF：文字在頁面上的橫向座標。
 * 找法（由可靠到不可靠）：
 *   1. 「合計／總計」那一列，在「總重／毛重」欄下面的數字
 *   2. 文字寫著「總重量：266.8KG」「G.W. 266.8 KGS」
 *   3. 「重量」欄每一列加總；只有「單重」就「單重 × 數量」加總
 * 找不到就回傳 null，不猜。
 */
export interface Cell { text: string; x0: number; x1: number }
export interface WeightFind { kg: string; how: string; rank: number }
export interface WeightResult { best: WeightFind | null; others: WeightFind[] }

const MAX_KG = 500_000;

export const normText = (s: string) => String(s ?? '').normalize('NFKC').replace(/[\u00a0\u3000\s]+/g, ' ').trim();

/** 一格是不是數字（可以帶 KG）；回傳數字字串與有沒有寫單位 */
export function cellNumber(text: string): { n: string; kg: boolean; ton: boolean } | null {
  const t = normText(text).replace(/(\d),(?=\d{3}\b)/g, '$1');
  const m = /^(?:約|约|≈|~)?\s*(\d+(?:\.\d+)?)\s*(kgs?\.?|公斤|千克|t|tons?|噸|吨)?$/i.exec(t);
  if (!m) return null;
  const unit = (m[2] ?? '').toLowerCase();
  return { n: m[1], kg: /kg|公斤|千克/.test(unit), ton: /^t$|ton|噸|吨/.test(unit) };
}

const WEIGHT = /重|weight|\bg\.?\s*w\b|\bn\.?\s*w\b|\bkgs?\b|公斤|千克/i;
const NOT_WEIGHT = /單價|单价|價格|价格|price|金額|金额|amount|體積|体积|材積|材积|\bcbm\b|\bm3\b|m³|立方|尺寸|規格|规格|\bsize\b|dimension|長|长|寬|宽|高|貨號|货号|編號|编号|日期|date/i;
const UNIT_WEIGHT = /單|单|每|\bunit\b|\bper\b|@|\/\s*(?:pc|pcs|件|箱|個|个)/i;
const QTY = /數量|数量|件數|件数|箱數|箱数|包數|包数|板數|板数|托數|托数|\bqty\b|quantity|\bctns?\b|cartons?|\bpcs\b|\bpkgs?\b|packages/i;
const TOTAL = /合\s*計|合\s*计|總\s*計|总\s*计|共\s*計|共\s*计|小\s*計|小\s*计|總\s*和|总\s*和|\btotal\b|\bsum\b/i;
const SUBTOTAL = /小\s*計|小\s*计|sub\s*-?\s*total/i;

interface Head { cell: Cell; row: number; score: number; unit: boolean; ton: boolean; label: string }

function headerOf(c: Cell, row: number): Head | null {
  const t = normText(c.text);
  if (!t || t.length > 40 || cellNumber(t) || !WEIGHT.test(t) || NOT_WEIGHT.test(t) || TOTAL.test(t) && !/重|weight/i.test(t)) return null;
  let score = 1;
  if (/毛重|gross|\bg\.?\s*w\b/i.test(t)) score += 3;
  if (/總|总|total/i.test(t)) score += 2;
  if (/淨重|净重|\bnet\b|\bn\.?\s*w\b/i.test(t)) score -= 2;
  return { cell: c, row, score, unit: UNIT_WEIGHT.test(t), ton: /\(t\)|\bt\b|噸|吨|\btons?\b|\bmt\b/i.test(t) && !/kg|公斤|千克/i.test(t), label: t };
}

const center = (c: Cell) => (c.x0 + c.x1) / 2;

/** 這一列在某個表頭欄位下面的數字 */
function under(h: Cell, row: Cell[], tol: number): { n: string; kg: boolean; ton: boolean } | null {
  let best: { v: { n: string; kg: boolean; ton: boolean }; d: number } | null = null;
  for (const c of row) {
    const v = cellNumber(c.text);
    if (!v) continue;
    if (!(c.x1 > h.x0 - tol && c.x0 < h.x1 + tol)) continue;
    const d = Math.abs(center(c) - center(h));
    if (!best || d < best.d) best = { v, d };
  }
  return best?.v ?? null;
}

const toKg = (n: string, ton: boolean) => {
  const v = ton ? D(n).mul(1000) : D(n);
  return v.gt(0) && v.lte(MAX_KG) ? v.toDecimalPlaces(3).toString() : null;
};

const TOTAL_KG_RE = /(合\s*計|合\s*计|總\s*計|总\s*计|共\s*計|共\s*计|\btotal\b)[^\d\n]{0,12}?(\d[\d,]*(?:\.\d+)?)\s*(kgs?|公斤|千克)/gi;
const LABEL_RE = /(總毛重|总毛重|毛重合計|毛重合计|總重量|总重量|總重|总重|毛重|gross\s*weight|total\s*g\.?\s*w\.?|total\s*weight|\bg\.?\s*w\.?)\s*(?:\((?:kgs?|公斤)\))?\s*[:：=]?\s*(?:約|约)?\s*(\d[\d,]*(?:\.\d+)?)\s*(kgs?|公斤|千克)?/gi;

export function findTotalWeight(rows: Cell[][], opts: { tol?: number } = {}): WeightResult {
  const tol = opts.tol ?? 0;
  const found: WeightFind[] = [];
  const add = (kg: string | null, how: string, rank: number) => { if (kg) found.push({ kg, how, rank }); };

  // 表頭：最上面那一列有「重量」字樣的（兩行表頭：下一列也一起看）
  let heads: Head[] = [];
  for (let r = 0; r < rows.length && !heads.length; r++) {
    const hs = rows[r].map((c) => headerOf(c, r)).filter((h): h is Head => !!h);
    if (!hs.length) continue;
    const extra = (rows[r + 1] ?? []).map((c) => headerOf(c, r + 1)).filter((h): h is Head => !!h)
      .filter((h) => !hs.some((x) => x.cell.x1 > h.cell.x0 && x.cell.x0 < h.cell.x1));
    heads = [...hs, ...extra];
  }
  const headRow = heads.length ? Math.max(...heads.map((h) => h.row)) : -1;
  const qtyHead = headRow >= 0 ? rows.slice(Math.max(0, headRow - 1), headRow + 1).flat().find((c) => QTY.test(normText(c.text)) && !cellNumber(c.text)) : undefined;

  // 合計列（最後一個；有「總計」就不用「小計」）
  const totalRows = rows.map((row, i) => ({ row, i })).filter(({ row, i }) => i > headRow && row.some((c) => !cellNumber(c.text) && TOTAL.test(normText(c.text))));
  const grand = totalRows.filter(({ row }) => !row.some((c) => SUBTOTAL.test(normText(c.text))));
  const totalRow = (grand.length ? grand : totalRows).at(-1);

  const ranked = [...heads].sort((a, b) => b.score - a.score);
  for (const h of ranked) {
    if (h.unit || !totalRow) continue;
    const v = under(h.cell, totalRow.row, tol);
    if (v) add(toKg(v.n, h.ton || v.ton), `合計列「${h.label}」`, 10 + h.score);
  }

  // 文字寫著「總重量：266.8KG」
  const text = rows.map((r) => r.map((c) => normText(c.text)).join(' ')).join('\n');
  for (const m of text.matchAll(LABEL_RE)) {
    const label = m[1];
    const strong = /總|总|total|gross|毛/i.test(label);
    add(toKg(m[2].replace(/,/g, ''), false), `文字「${normText(m[0])}」`, strong ? 9.5 : 4);
  }
  for (const m of text.matchAll(TOTAL_KG_RE)) add(toKg(m[2].replace(/,/g, ''), false), `文字「${normText(m[0])}」`, 6);

  // 合計列裡直接寫了 KG 的數字（沒有對到表頭）
  if (totalRow) {
    for (const c of totalRow.row) {
      const v = cellNumber(c.text);
      if (v?.kg) add(toKg(v.n, false), `合計列「${normText(c.text)}」`, 5);
    }
  }

  // 每一列加總
  const end = totalRows.length ? totalRows[0].i : rows.length;
  const dataRows = rows.slice(headRow + 1, end);
  for (const h of ranked) {
    if (h.unit) continue;
    const vals = dataRows.map((row) => under(h.cell, row, tol)).filter((v): v is NonNullable<typeof v> => !!v);
    if (vals.length) add(toKg(vals.reduce((s, v) => s.plus(D(v.n)), D(0)).toString(), h.ton), `「${h.label}」欄 ${vals.length} 列加總`, 3 + Math.max(0, h.score) / 10);
  }
  if (qtyHead) {
    for (const h of ranked) {
      if (!h.unit) continue;
      let sum = D(0); let k = 0;
      for (const row of dataRows) {
        const w = under(h.cell, row, tol);
        const q = under(qtyHead, row, tol);
        if (w && q) { sum = sum.plus(D(w.n).mul(D(q.n))); k++; }
      }
      if (k) add(toKg(sum.toString(), h.ton), `「${h.label}」×「${normText(qtyHead.text)}」${k} 列加總`, 2 + Math.max(0, h.score) / 10);
    }
  }

  found.sort((a, b) => b.rank - a.rank);
  const best = found[0] ?? null;
  const others: WeightFind[] = [];
  for (const f of found.slice(1)) {
    if (best && D(f.kg).eq(D(best.kg))) continue;
    if (others.some((o) => D(o.kg).eq(D(f.kg)))) continue;
    others.push(f);
    if (others.length >= 2) break;
  }
  return { best, others };
}

/** 純文字（CSV、TXT）切成格子：逗號／Tab 分隔，x 用欄號 */
export function textToRows(text: string): Cell[][] {
  return String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).map((line) => {
    const cells: string[] = [];
    let cur = ''; let q = false;
    const sep = line.includes('\t') && !line.includes(',') ? '\t' : ',';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === sep && !q) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells.map((t, i) => ({ text: t, x0: i, x1: i + 1 }));
  });
}

/** PDF 文字（每段字有座標）排成一列一列：同一條水平線的字放同一列，靠很近的字併成一格 */
export interface PdfItem { str: string; x: number; y: number; w: number; h: number; page: number }
export function pdfItemsToRows(items: PdfItem[]): Cell[][] {
  const rows: Cell[][] = [];
  const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
  for (const p of pages) {
    const list = items.filter((i) => i.page === p && i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: PdfItem[][] = [];
    for (const it of list) {
      const line = lines.at(-1);
      const tolY = Math.max(2, (it.h || 10) * 0.45);
      if (line && Math.abs(line[0].y - it.y) <= tolY) line.push(it); else lines.push([it]);
    }
    for (const line of lines) {
      line.sort((a, b) => a.x - b.x);
      const cells: Cell[] = [];
      for (const it of line) {
        const last = cells.at(-1);
        const gap = Math.max(1.5, (it.h || 10) * 0.35);
        if (last && it.x - last.x1 <= gap) { last.text += it.str; last.x1 = Math.max(last.x1, it.x + it.w); }
        else cells.push({ text: it.str, x0: it.x, x1: it.x + Math.max(it.w, 1) });
      }
      rows.push(cells);
    }
  }
  return rows;
}
