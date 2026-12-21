/**
 * 「從 LINE 貼上」：把客戶傳來的訊息拆成快速報價表的欄位。
 * 只是幫忙填，不會自動儲存；認不出來的就留空，讓人自己補。
 */
import { D } from './calc';
import type { Dim } from './quick-cost';

export interface LineParseResult {
  customer_name?: string;
  product_name?: string;
  direction?: 'import' | 'export';
  transport_mode?: string;
  dims?: { l: string; w: string; h: string; qty: string }[];
  bulk_weight_kg?: string;
  bulk_cbm?: string;
  bulk_pieces?: string;
  pickup_date?: string;
  eta_date?: string;
  /** 認出來的項目（顯示給使用者看） */
  found: string[];
}

const NUM = '(\\d+(?:\\.\\d+)?)';
const X = '\\s*[*xX×✕]\\s*';
const PIECE_UNIT = '(?:件|箱|ctns?|CTNS?|Ctns?|包|板|托|個|pcs|PCS|pkgs?)';
const WEEK: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };

const clean = (v: number | string) => D(v).toString();

function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 1＝週一 … 7＝週日 */
const dow = (ymd: string) => ((new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

function ymd(today: string, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  let y = Number(today.slice(0, 4));
  const s = (yy: number) => `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  // 已經過了兩個月以上，當作明年（例如 12 月說「1/5」）
  if (s(y) < addDays(today, -60)) y += 1;
  const out = s(y);
  const chk = new Date(`${out}T00:00:00Z`);
  return Number.isNaN(chk.getTime()) || chk.toISOString().slice(0, 10) !== out ? null : out;
}

const ETA_WORDS = /(到港|到貨|到達|抵達|送達|到台|到廈|到金|到|ETA|eta|預計到)/;
const PICK_WORDS = /(提貨|提|取貨|收貨|出貨|裝櫃|交貨|送倉|進倉|pickup|Pickup)/;

/** 找出日期，依前後的字判斷是提貨還是到貨 */
function findDates(text: string, today: string) {
  const hits: { at: number; len: number; date: string }[] = [];
  const push = (at: number, len: number, date: string | null) => { if (date) hits.push({ at, len, date }); };
  for (const m of text.matchAll(/大後天|後天|明天|明日|今天|今日/g)) {
    const n = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 後天: 2, 大後天: 3 }[m[0]] ?? 0;
    // 「大後天」裡面的「後天」不要重複算
    if (m[0] === '後天' && text[m.index! - 1] === '大') continue;
    push(m.index!, m[0].length, addDays(today, n));
  }
  for (const m of text.matchAll(/(下下|下)?(?:週|周|星期|禮拜)([一二三四五六日天])/g)) {
    const want = WEEK[m[2]];
    const cur = dow(today);
    let date: string;
    if (m[1]) {
      const nextMon = addDays(today, 8 - cur);
      date = addDays(nextMon, want - 1 + (m[1] === '下下' ? 7 : 0));
    } else {
      date = addDays(today, (want - cur + 7) % 7);
    }
    push(m.index!, m[0].length, date);
  }
  for (const m of text.matchAll(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日號号]?/g)) push(m.index!, m[0].length, ymd(today, Number(m[1]), Number(m[2])));
  for (const m of text.matchAll(/(?<![\d./])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) push(m.index!, m[0].length, ymd(today, Number(m[1]), Number(m[2])));
  hits.sort((a, b) => a.at - b.at);
  let pickup: string | undefined;
  let eta: string | undefined;
  const rest: string[] = [];
  for (const h of hits) {
    const before = text.slice(Math.max(0, h.at - 4), h.at);
    const after = text.slice(h.at + h.len, h.at + h.len + 3);
    const isEta = ETA_WORDS.test(after) || /ETA|eta|到/.test(before);
    const isPick = PICK_WORDS.test(after) || PICK_WORDS.test(before);
    if (isEta && !isPick && !eta) eta = h.date;
    else if (isPick && !pickup) pickup = h.date;
    else rest.push(h.date);
  }
  for (const d of rest) {
    if (!pickup) pickup = d;
    else if (!eta && d >= pickup) eta = d;
  }
  return { pickup, eta };
}

export function parseLineMessage(
  raw: string,
  opts: { today: string; customers: string[]; products: string[]; transportModes: string[] },
): LineParseResult {
  const out: LineParseResult = { found: [] };
  let text = (raw ?? '').replace(/\r/g, '').replace(/[０-９Ａ-Ｚａ-ｚ＊／]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/．/g, '.').replace(/，/g, ',');
  if (!text.trim()) return out;

  // 客戶、品名：比對系統裡已經有的（名稱最長的優先；括號裡的字，例如「（示範）」，不用打）
  const base = (s: string) => s.replace(/[（(][^）)]*[）)]/g, '').trim();
  const lower = text.toLowerCase();
  const pick = (list: string[]) => [...list]
    .map((name) => ({ name, key: base(name).toLowerCase() }))
    .filter((x) => x.key.length >= 2 && lower.includes(x.key))
    .sort((a, b) => b.key.length - a.key.length)[0]?.name;
  const customer = pick(opts.customers);
  if (customer) { out.customer_name = customer; out.found.push(`客戶：${customer}`); }
  let product = pick(opts.products);
  if (!product) {
    const m = text.match(/(?:品名|貨物|產品|貨品|貨)\s*[:：]\s*([^\s,，。;；\n]{1,30})/);
    if (m) product = m[1];
  }
  if (product) { out.product_name = product; out.found.push(`品名：${product}`); }

  if (/進口/.test(text) && !/出口/.test(text)) out.direction = 'import';
  else if (/出口/.test(text) && !/進口/.test(text)) out.direction = 'export';
  if (out.direction) out.found.push(out.direction === 'import' ? '進口' : '出口');

  const mode = [...opts.transportModes].sort((a, b) => b.length - a.length).find((m) => text.includes(m));
  if (mode) { out.transport_mode = mode; out.found.push(mode); }

  // 尺寸：60*40*50、60x40x50cm、1.2×0.8×1m（公尺會換成公分），後面可以接「×12箱」
  const dims: Dim[] = [];
  const dimRe = new RegExp(`${NUM}${X}${NUM}${X}${NUM}\\s*(cm|CM|公分|m|M|米|公尺)?(?:(?:${X}|\\s*)(\\d+)\\s*${PIECE_UNIT})?(?:${X}(\\d+)(?![\\d.]))?`, 'g');
  text = text.replace(dimRe, (_all, l, w, h, unit, q1, q2) => {
    const k = unit && /^(m|M|米|公尺)$/.test(unit) ? 100 : 1;
    dims.push({ l: clean(D(l).mul(k).toString()), w: clean(D(w).mul(k).toString()), h: clean(D(h).mul(k).toString()), qty: q1 ?? q2 ?? '' });
    return ' ';
  });

  const ton = text.match(new RegExp(`${NUM}\\s*(?:噸|公噸|頓)`));
  const kg = text.match(new RegExp(`${NUM}\\s*(?:kgs?|KGS?|Kgs?|公斤|千克)`));
  if (kg) out.bulk_weight_kg = clean(kg[1]);
  else if (ton) out.bulk_weight_kg = clean(D(ton[1]).mul(1000).toString());
  // 「每箱15kg」「單件 15kg」「15kg/箱」「@15kg」：寫的是一件的重量，下面有件數時乘上去
  const wm = kg ?? ton;
  const perUnit = !!wm && (
    /(?:每|單)\s*(?:一)?\s*(?:件|箱|個|包|板|托|ctn|CTN|pc|PC)?\s*(?:重|約|大約)?\s*$|(?:each|EACH|Each|@)\s*$/.test(text.slice(Math.max(0, (wm.index ?? 0) - 8), wm.index))
    || /^[^\n\d]{0,6}?\s*[/／]\s*(?:件|箱|個|包|板|托|ctn|CTN|pc|PC)/.test(text.slice((wm.index ?? 0) + wm[0].length))
  );

  const cbm = text.match(new RegExp(`${NUM}\\s*(?:cbm|CBM|Cbm|立方米|立方|方|m3|M3|m³)`));
  if (cbm) out.bulk_cbm = clean(cbm[1]);

  const pcs = text.match(new RegExp(`(\\d+)\\s*${PIECE_UNIT}`));
  if (pcs) out.bulk_pieces = String(Number(pcs[1]));

  if (dims.length) {
    // 只有一種尺寸、件數另外寫（例如「60*40*50 共12箱」）
    if (dims.length === 1 && !dims[0].qty && out.bulk_pieces) dims[0].qty = out.bulk_pieces;
    for (const d of dims) if (!d.qty) d.qty = '1';
  }
  const pieceCount = dims.length ? dims.reduce((a, d) => a + Number(d.qty || 1), 0) : Number(out.bulk_pieces || 0);
  if (out.bulk_weight_kg) {
    if (perUnit && pieceCount > 1) {
      const each = out.bulk_weight_kg;
      out.bulk_weight_kg = clean(D(each).mul(pieceCount).toString());
      out.found.push(`貨重 ${out.bulk_weight_kg} kg（每件 ${each} kg × ${pieceCount}）`);
    } else if (perUnit) {
      out.found.push(`貨重 ${out.bulk_weight_kg} kg（訊息寫的是每件重量，沒寫件數，請確認）`);
    } else {
      out.found.push(`貨重 ${out.bulk_weight_kg} kg`);
    }
  }

  if (dims.length) {
    out.dims = dims.map((d) => ({ l: String(d.l), w: String(d.w), h: String(d.h), qty: String(d.qty) }));
    out.found.push(`尺寸 ${out.dims.map((d) => `${d.l}×${d.w}×${d.h}${d.qty !== '1' ? ` ×${d.qty}` : ''}`).join('、')}`);
    delete out.bulk_cbm;
    delete out.bulk_pieces;
  } else {
    if (out.bulk_cbm) out.found.push(`材積 ${out.bulk_cbm} CBM`);
    if (out.bulk_pieces) out.found.push(`${out.bulk_pieces} 件`);
  }

  const { pickup, eta } = findDates(text, opts.today);
  if (pickup) { out.pickup_date = pickup; out.found.push(`提貨 ${Number(pickup.slice(5, 7))}/${Number(pickup.slice(8))}`); }
  if (eta) { out.eta_date = eta; out.found.push(`ETA ${Number(eta.slice(5, 7))}/${Number(eta.slice(8))}`); }
  return out;
}
