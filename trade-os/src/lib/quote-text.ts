/** 文字版報價（給客戶看的內容；不含廠商、成本、毛利） */
import { DIRECTIONS, PRICING_METHODS, PRICING_UNITS } from './constants';
import { dims, fmtCbm, fmtKg, fmtMoney, fmtNum } from './format';
import { DEFAULT_QUOTE_STYLE, normalizeStyle, type QuoteBrand, type QuoteStyle } from './quote-style';
import { fmtRate, isKind, normalizeFreightDetail, normalizeRateLines, pricedContainers, rateText } from './quote-kind';

export function quoteText(q: { quotation_no: string }, v: any, company?: string, opts: { style?: QuoteStyle; brand?: QuoteBrand } = {}): string {
  const cur = v.currency;
  const style = opts.style ?? normalizeStyle(v.style, DEFAULT_QUOTE_STYLE);
  const lines: string[] = [];
  lines.push(`【${style.title} ${q.quotation_no}${v.version_no > 1 ? `（第 ${v.version_no} 版）` : ''}】${company ? ` ${company}` : ''}`);
  lines.push(`客戶：${v.customer_name}${v.customer_contact ? `（${v.customer_contact}）` : ''}`);
  lines.push(`報價日期：${v.quote_date}${v.valid_until ? `　有效期限：${v.valid_until}` : ''}`);
  lines.push(`品名：${v.product_name}`);
  lines.push(`方式：${DIRECTIONS[v.direction] ?? v.direction}・${v.transport_mode}`);
  const kind = isKind(v.quote_kind) ? v.quote_kind : 'mini';
  const fd = normalizeFreightDetail(v.freight_detail);
  if (v.origin || v.destination) lines.push(`路線：${v.origin ?? ''} → ${v.destination ?? ''}`);
  const sea = [fd.carrier && `船公司：${fd.carrier}`, fd.cutoff && `結關日：${fd.cutoff}`, fd.transit && `航程：${fd.transit}`, fd.remark && `Remark：${fd.remark}`].filter(Boolean);
  if (kind !== 'mini' && sea.length) lines.push(sea.join('　'));
  const cargo = (v.cargo_snapshot ?? []) as any[];
  if (cargo.length) {
    lines.push('貨物：');
    cargo.forEach((c) => lines.push(`・${c.name} ${dims(c.length_cm, c.width_cm, c.height_cm)} cm × ${c.quantity} 件，單件 ${fmtKg(c.unit_weight_kg)} KG`));
  }
  lines.push(`合計：${v.pieces} 件／${fmtKg(v.total_weight_kg)} KG／${fmtCbm(v.total_cbm)} CBM${v.chargeable_weight_kg ? `（計費重量 ${fmtKg(v.chargeable_weight_kg)} KG）` : ''}`);
  if (kind === 'fcl') {
    const boxes = pricedContainers(fd.containers);
    lines.push(`海運費（${cur}）：${boxes.map((c) => `${c.type} ${fmtRate(c.price)}${Number(c.qty) > 0 ? ` × ${c.qty} 櫃` : ''}`).join('／') || '—'}`);
  } else if (v.pricing_method === 'fixed') lines.push(`${kind === 'lcl' ? '海運費' : '運費'}：${fmtMoney(v.unit_price, cur)}（固定價格）`);
  else lines.push(`${kind === 'lcl' ? '海運費' : '運費'}：${PRICING_METHODS[v.pricing_method]} ${fmtNum(v.charge_qty, 3, true)} ${PRICING_UNITS[v.pricing_method]} × ${fmtMoney(v.unit_price, cur, 2)}`);
  (v.extra_charges ?? []).forEach((x: any) => lines.push(`${x.name}：${fmtMoney(x.amount, cur)}`));
  if (Number(v.discount)) lines.push(`優惠折扣：−${fmtMoney(v.discount, cur)}`);
  if (kind === 'mini' || Number(v.total_amount) > 0) lines.push(`報價總金額：${fmtMoney(v.total_amount, cur)}`);
  const rates = normalizeRateLines(v.rate_lines);
  if (rates.length) {
    lines.push('', `${fd.charge_title || 'LOCAL CHARGE'}：`);
    rates.forEach((l, i) => lines.push(`${i + 1}.${l.name}：${rateText(l)}`));
  }
  if (style.show_terms && v.terms) lines.push('', '報價條款：', v.terms);
  if (v.customer_notes) lines.push('', `備註：${v.customer_notes}`);
  if (style.show_bank && opts.brand?.bank_info) lines.push('', '匯款資訊：', opts.brand.bank_info);
  return lines.join('\n');
}
