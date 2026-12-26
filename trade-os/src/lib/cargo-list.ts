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

const WEIGHT = /重|weight|\bwt\b|\bg\.?\s*wt?\b|\bn\.?\s*wt?\b|\bkgs?\b|公斤|千克/i;
const NOT_WEIGHT = /單價|单价|價格|价格|price|金額|金额|amount|體積|体积|材積|材积|\bcbm\b|\bm3\b|m³|立方|尺寸|規格|规格|\bsize\b|dimension|長|长|寬|宽|高|貨號|货号|編號|编号|日期|date/i;
const UNIT_WEIGHT = /單|单|每|\bunit\b|\bper\b|@|\/\s*(?:pc|pcs|件|箱|個|个)/i;
const QTY = /數量|数量|件數|件数|箱數|箱数|包數|包数|板數|板数|托數|托数|\bqty\b|quantity|\bctns?\b|cartons?|\bpcs\b|\bpkgs?\b|packages/i;
const TOTAL = /合\s*計|合\s*计|總\s*計|总\s*计|共\s*計|共\s*计|小\s*計|小\s*计|總\s*和|总\s*和|\btotal\b|\bttl\b|\bsum\b/i;
const SUBTOTAL = /小\s*計|小\s*计|sub\s*-?\s*total/i;

interface Head { cell: Cell; row: number; score: number; unit: boolean; ton: boolean; label: string }

function headerOf(c: Cell, row: number): Head | null {
  const t = normText(c.text);
  if (!t || t.length > 40 || cellNumber(t) || !WEIGHT.test(t) || NOT_WEIGHT.test(t) || TOTAL.test(t) && !/重|weight/i.test(t)) return null;
  let score = 1;
  if (/毛重|gross|\bg\.?\s*wt?\b/i.test(t)) score += 3;
  if (/總|总|total|\bttl\b/i.test(t)) score += 2;
  if (/淨重|净重|\bnet\b|\bn\.?\s*wt?\b/i.test(t)) score -= 2;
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

// 這兩個只在同一行裡找（[ \t] 不跨行），免得把表頭最後一欄跟下一列的序號湊在一起
const TOTAL_KG_RE = /(合[ \t]*計|合[ \t]*计|總[ \t]*計|总[ \t]*计|共[ \t]*計|共[ \t]*计|\btotal\b|\bttl\b)[^\d\n]{0,12}?(\d[\d,]*(?:\.\d+)?)[ \t]*(kgs?|公斤|千克)/gi;
const LABEL_RE = /(總毛重|总毛重|毛重合計|毛重合计|總重量|总重量|總重|总重|毛重|gross[ \t]*(?:weight|wt\.?)|total[ \t]*g\.?[ \t]*wt?\.?|total[ \t]*weight|\bg\.?[ \t]*wt?\.?)[ \t]*(?:\((?:kgs?|公斤)\))?[ \t]*[:：=]?[ \t]*(?:約|约)?[ \t]*(\d[\d,]*(?:\.\d+)?)[ \t]*(kgs?|公斤|千克)?/gi;

export function findTotalWeight(rows: Cell[][], opts: { tol?: number } = {}): WeightResult {
  const tol = opts.tol ?? 0;
  const found: WeightFind[] = [];
  const add = (kg: string | null, how: string, rank: number) => { if (kg) found.push({ kg, how, rank }); };

  // 表頭：最上面那一列有「重量」字樣的。兩行表頭（上面「重量(KG)」、下面「毛重｜淨重」）：用下面比較細的那格
  let heads: Head[] = [];
  for (let r = 0; r < rows.length && !heads.length; r++) {
    const hs = rows[r].map((c) => headerOf(c, r)).filter((h): h is Head => !!h);
    if (!hs.length) continue;
    // 往下看兩列（PDF 裡跨兩行的「品名」「數量」會排在中間那一列），遇到有數字的列就停
    const subs: Head[] = [];
    for (let k = r + 1; k <= r + 2 && k < rows.length && !rows[k].some((c) => cellNumber(c.text)); k++) {
      subs.push(...rows[k].map((c) => headerOf(c, k)).filter((h): h is Head => !!h));
    }
    const overlaps = (a: Cell, b: Cell) => a.x1 > b.x0 && a.x0 < b.x1;
    heads = [
      ...hs.flatMap((top) => {
        const mine = subs.filter((sub) => overlaps(sub.cell, top.cell));
        if (!mine.length) return [top];
        return mine.map((sub) => ({ ...sub, score: sub.score + (/總|总|total/i.test(top.label) ? 2 : 0), ton: sub.ton || top.ton, unit: sub.unit || top.unit, label: `${top.label} ${sub.label}` }));
      }),
      ...subs.filter((sub) => !hs.some((top) => overlaps(sub.cell, top.cell))),
    ];
  }
  const headRow = heads.length ? Math.max(...heads.map((h) => h.row)) : -1;
  const qtyHeads = headRow >= 0 ? rows.slice(Math.max(0, headRow - 1), headRow + 1).flat().filter((c) => QTY.test(normText(c.text)) && !cellNumber(c.text) && !WEIGHT.test(normText(c.text))) : [];
  /** 單重要乘哪一欄：「每箱」乘箱數、「每件」乘件數；看不出來又有好幾欄數量就不猜 */
  const qtyFor = (h: Head): Cell | undefined => {
    const box = /箱|ctn|carton|包|pkg|package|板|托|pallet/i;
    const piece = /件|個|个|pc|pcs|piece|只|支/i;
    const want = box.test(h.label) ? box : piece.test(h.label) ? piece : null;
    if (want) {
      const m = qtyHeads.filter((c) => want.test(normText(c.text)));
      if (m.length === 1) return m[0];
    }
    return qtyHeads.length === 1 ? qtyHeads[0] : undefined;
  };

  // 合計列：從最後一個「總計」往上找（表格下面常常還有「TOTAL 20 CARTONS」這種沒有重量的行）；有總計就不用小計
  const totalRows = rows.map((row, i) => ({ row, i })).filter(({ row, i }) => i > headRow && row.some((c) => !cellNumber(c.text) && TOTAL.test(normText(c.text))));
  const isSub = (row: Cell[]) => row.some((c) => SUBTOTAL.test(normText(c.text)));
  const grand = totalRows.filter(({ row }) => !isSub(row));
  const totalOrder = [...grand].reverse().concat([...totalRows.filter(({ row }) => isSub(row))].reverse());
  const totalRow = totalOrder[0];

  const ranked = [...heads].sort((a, b) => b.score - a.score);
  for (const h of ranked) {
    if (h.unit) continue;
    for (const t of totalOrder) {
      const v = under(h.cell, t.row, tol);
      if (v) { add(toKg(v.n, h.ton || v.ton), `合計列「${h.label}」`, 10 + h.score - (isSub(t.row) ? 1 : 0)); break; }
    }
  }

  // 文字寫著「總重量：266.8KG」
  const text = rows.map((r) => r.map((c) => normText(c.text)).join(' ')).join('\n');
  const labels = [...text.matchAll(LABEL_RE)].map((m) => ({ m, kg: toKg(m[2].replace(/,/g, ''), false), total: /總|总|total/i.test(m[1]) }));
  const perItem = new Set(labels.filter((l) => !l.total).map((l) => l.kg)).size > 1;
  for (const { m, kg, total } of labels) {
    const strong = total || /gross|毛/i.test(m[1]);
    // 每一列都寫「毛重 10KG」→ 那是每件的重量，不是總重
    add(kg, `文字「${normText(m[0])}」`, total ? 9.5 : strong && !perItem ? 9 : 2);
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
  const end = grand.length ? grand[0].i : rows.length;
  const totalIdx = new Set(totalRows.map((t) => t.i));
  const dataRows = rows.slice(headRow + 1, end).filter((_, k) => !totalIdx.has(headRow + 1 + k));
  for (const h of ranked) {
    if (h.unit) continue;
    const vals = dataRows.map((row) => under(h.cell, row, tol)).filter((v): v is NonNullable<typeof v> => !!v);
    if (vals.length) add(toKg(vals.reduce((s, v) => s.plus(D(v.n)), D(0)).toString(), h.ton), `「${h.label}」欄 ${vals.length} 列加總`, 3 + Math.max(0, h.score) / 10);
  }
  for (const h of ranked) {
    const qtyHead = h.unit ? qtyFor(h) : undefined;
    if (!qtyHead) continue;
    {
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
    if (best && best.rank >= 9 && f.rank < 5) continue;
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
