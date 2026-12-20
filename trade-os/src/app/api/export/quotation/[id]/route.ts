import { canViewCost } from '@/lib/auth';
import { D } from '@/lib/calc';
import { DIRECTIONS, PRICING_METHODS, PRICING_UNITS } from '@/lib/constants';
import { db } from '@/lib/db';
import { excelResponse, type SheetSpec } from '@/lib/excel';
import { exportGuard, logExport } from '@/lib/export-guard';
import { appName, getSettings, quoteBrand } from '@/lib/settings';
import { normalizeStyle } from '@/lib/quote-style';
import { isUuid } from '@/lib/validate';
import { KIND_LABELS, isKind, normalizeFreightDetail, normalizeRateLines, pricedContainers, rateText, type QuoteKind } from '@/lib/quote-kind';

export const dynamic = 'force-dynamic';

/** 報價單 Excel。預設客戶版本（不含廠商名稱、成本、毛利）；mode=internal 需成本權限 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await exportGuard(req);
  if (g instanceof Response) return g;
  const { id } = await params;
  if (!isUuid(id)) return new Response('找不到', { status: 404 });
  const q = await db.one<any>('select * from quotations where id = $1', [id]);
  if (!q) return new Response('找不到', { status: 404 });
  const v = await db.one<any>('select v.*, (select st.style from quotation_version_styles st where st.version_id = v.id) as style from quotation_versions v where v.quotation_id = $1 and v.version_no = $2', [id, Number(g.sp.v) || q.current_version]);
  if (!v) return new Response('找不到', { status: 404 });
  const internal = g.sp.mode === 'internal' && canViewCost(g.user);
  const settings = await getSettings();
  const style = normalizeStyle(v.style, settings.quotation.style);
  const brand = quoteBrand(settings);
  const cur = v.currency;
  const freight = v.pricing_method === 'fixed' ? D(v.unit_price) : D(v.unit_price).mul(D(v.charge_qty));
  const cargo = (v.cargo_snapshot ?? []) as any[];
  const kind: QuoteKind = isKind(v.quote_kind) ? v.quote_kind : 'mini';
  const fd = normalizeFreightDetail(v.freight_detail);
  const rates = normalizeRateLines(v.rate_lines);
  const sea = [fd.carrier && `船公司：${fd.carrier}`, fd.cutoff && `結關日：${fd.cutoff}`, fd.transit && `航程：${fd.transit}`, fd.remark && `Remark：${fd.remark}`].filter(Boolean) as string[];
  const freightRows = kind === 'fcl'
    ? pricedContainers(fd.containers).map((c) => ({
      item: `海運費 ${c.type}`, desc: '每櫃', qty: Number(c.qty) > 0 ? c.qty : null, unit: '櫃', price: c.price,
      amount: Number(c.qty) > 0 ? D(c.price).mul(c.qty).toFixed(2) : null,
    }))
    : [{ item: kind === 'lcl' ? '海運費' : '運費', desc: PRICING_METHODS[v.pricing_method], qty: v.pricing_method === 'fixed' ? 1 : v.charge_qty, unit: PRICING_UNITS[v.pricing_method], price: v.unit_price, amount: freight.toFixed(2) }];
  const meta = [
    ...(brand.company_line ? [brand.company_line.replace(/\n+/g, '　')] : []),
    `報價單號：${q.quotation_no}${v.version_no > 1 ? ` (v${v.version_no})` : ''}　報價日期：${v.quote_date}${v.valid_until ? `　有效期限：${v.valid_until}` : ''}`,
    `客戶：${v.customer_name}${v.customer_contact ? `（${v.customer_contact}）` : ''}　品名：${v.product_name}`,
    `${KIND_LABELS[kind]}　${DIRECTIONS[v.direction]}・${v.transport_mode}　${v.origin ?? '—'} → ${v.destination ?? '—'}`,
    ...(kind !== 'mini' && sea.length ? [sea.join('　')] : []),
  ];
  const sheets: SheetSpec[] = [
    {
      name: style.title,
      title: `${appName(settings)} ${style.title}${internal ? '（內部版本）' : ''}`,
      meta,
      columns: [
        { header: '項目', key: 'item', width: 28 }, { header: '說明', key: 'desc', width: 34 },
        { header: '數量', key: 'qty', type: 'num' }, { header: '單位', key: 'unit' }, { header: '單價', key: 'price', type: 'money', width: 13 },
        { header: `金額 (${cur})`, key: 'amount', type: 'money', width: 15 },
      ],
      rows: [
        ...freightRows,
        ...((v.extra_charges ?? []) as any[]).map((x) => ({ item: x.name, amount: x.amount })),
        ...(D(v.discount).gt(0) ? [{ item: '優惠折扣', amount: D(v.discount).neg().toFixed(2) }] : []),
      ],
      totals: [{ item: '報價總額', amount: v.total_amount, unit: cur }],
    },
    {
      name: '貨物明細',
      meta: [`總件數 ${v.pieces}　總重量 ${v.total_weight_kg} KG　總材積 ${v.total_cbm} CBM${v.chargeable_weight_kg ? `　計費重量 ${v.chargeable_weight_kg} KG` : ''}`],
      columns: [
        { header: '貨物品名', key: 'name', width: 22 }, { header: '包裝', key: 'packaging' }, { header: '長 cm', key: 'length_cm', type: 'num' },
        { header: '寬 cm', key: 'width_cm', type: 'num' }, { header: '高 cm', key: 'height_cm', type: 'num' }, { header: '單件重 KG', key: 'unit_weight_kg', type: 'kg' },
        { header: '件數', key: 'quantity', type: 'int' }, { header: '總重 KG', key: 'total_weight_kg', type: 'kg' }, { header: '材積 CBM', key: 'total_cbm', type: 'cbm' },
      ],
      rows: cargo,
    },
  ];
  const terms = style.show_terms ? v.terms : null;
  const bank = style.show_bank ? brand.bank_info : '';
  if (rates.length) sheets[0].meta!.push(`${fd.charge_title || 'LOCAL CHARGE'}：${rates.map((l, i) => `${i + 1}.${l.name}：${rateText(l)}`).join('　')}`);
  if (terms || v.customer_notes || bank) {
    sheets[0].meta!.push(...[terms && `條款：${terms}`, v.customer_notes && `備註：${v.customer_notes}`, bank && `匯款資訊：${bank}`].filter(Boolean) as string[]);
  }
  if (internal) {
    const costs = (v.cost_snapshot ?? []) as any[];
    sheets.push({
      name: '內部成本',
      meta: [`預估成本（${cur}）：${v.est_cost ?? '—'}　預估毛利：${v.est_profit ?? '—'}　毛利率：${v.est_margin ?? '—'}%`, ...(v.internal_notes ? [`內部備註：${v.internal_notes}`] : [])],
      columns: [
        { header: '廠商', key: 'supplier_name', width: 14 }, { header: '計價', key: 'pricing' },
        { header: '單價', key: 'unit_price', type: 'money' }, { header: '計費數量', key: 'charge_qty', type: 'num' },
        { header: '預估總成本', key: 'estimated_total', type: 'money', width: 14 }, { header: '幣別', key: 'currency' },
        { header: '匯率', key: 'exchange_rate', type: 'rate' }, { header: '採用', key: 'selected' },
      ],
      rows: costs.map((c) => ({ ...c, pricing: PRICING_METHODS[c.pricing_method] ?? c.pricing_method, selected: c.id === v.selected_supplier_quote_id ? '✔' : '' })),
    });
  }
  await logExport(g.user, 'quotation', `匯出報價單 ${q.quotation_no} v${v.version_no}（${internal ? '內部' : '客戶'}版本）`, id);
  return excelResponse(`報價單_${q.quotation_no}_v${v.version_no}${internal ? '_內部' : ''}`, sheets);
}
