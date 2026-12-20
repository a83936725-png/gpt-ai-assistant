import { DIRECTIONS, PRICING_METHODS, PRICING_UNITS } from '@/lib/constants';
import { dims, fmtCbm, fmtDate, fmtKg, fmtMoney, fmtNum, fmtPct } from '@/lib/format';
import { D } from '@/lib/calc';
import { DEFAULT_QUOTE_STYLE, QUOTE_TITLES, colorHex, normalizeStyle, starLines, type QuoteBrand, type QuoteStyle } from '@/lib/quote-style';
import { fmtRate, isKind, normalizeFreightDetail, normalizeRateLines, pricedContainers, rateText, type QuoteKind } from '@/lib/quote-kind';

/** 報價類型相關的資料（以前的報價單沒有＝小三通） */
function kindInfo(v: any) {
  const kind: QuoteKind = isKind(v.quote_kind) ? v.quote_kind : 'mini';
  const fd = normalizeFreightDetail(v.freight_detail);
  const boxes = kind === 'fcl' ? pricedContainers(fd.containers) : [];
  const counted = boxes.filter((c) => Number(c.qty) > 0);
  const rates = normalizeRateLines(v.rate_lines);
  // 散貨、整櫃表格右邊的欄位：整櫃固定有船公司、結關日、航程（跟 Excel 一樣），其他有填才顯示
  const extra = ([['船公司', fd.carrier], ['結關日', fd.cutoff], ['航程', fd.transit], ['Remark', fd.remark]] as [string, string][])
    .filter(([k, x]) => (kind === 'fcl' && k !== 'Remark') || (kind !== 'mini' && x));
  const showTotal = kind === 'mini' || D(v.total_amount).gt(0);
  return { kind, sea: kind !== 'mini', fd, boxes, counted, rates, extra, showTotal, title: fd.charge_title || 'LOCAL CHARGE' };
}

/**
 * 報價單文件。mode="customer" 只顯示客戶應看到的資訊（不含廠商名稱、成本、毛利）；
 * mode="internal" 另外顯示各家廠商成本、採用廠商、毛利與內部備註。
 * style：標題、主色、要顯示哪些區塊；brand：抬頭下方的公司資訊與匯款資訊。
 * hints=true 時（填寫畫面的預覽），沒填的匯款資訊會提示去哪裡填；列印時不會出現。
 */
export function QuoteDocument({ q, v, company, mode, style: styleProp, brand, hints }: {
  q: any; v: any; company: string; mode: 'customer' | 'internal'; style?: QuoteStyle; brand?: QuoteBrand; hints?: boolean;
}) {
  const style = styleProp ?? normalizeStyle(v.style, DEFAULT_QUOTE_STYLE);
  const props = { q, v, company, mode, style, brand, hints };
  return style.layout === 'freight' ? <FreightDoc {...props} /> : <StandardDoc {...props} />;
}

type DocProps = { q: any; v: any; company: string; mode: 'customer' | 'internal'; style: QuoteStyle; brand?: QuoteBrand; hints?: boolean };

/** 一般報價單 */
function StandardDoc({ q, v, company, mode, style, brand, hints }: DocProps) {
  const cur = v.currency;
  const cargo = (v.cargo_snapshot ?? []) as any[];
  const freight = v.pricing_method === 'fixed' ? D(v.unit_price) : D(v.unit_price).mul(D(v.charge_qty));
  const hex = colorHex(style);
  const head = { backgroundColor: `${hex}14` };
  const k = kindInfo(v);
  const td = 'border border-slate-300 px-2 py-1';
  return (
    <div className="bg-white text-[13px] leading-relaxed text-slate-800">
      <div className="flex items-start justify-between border-b-2 pb-3" style={{ borderColor: hex }}>
        <div>
          <div className="text-lg font-bold" style={{ color: hex }}>{company}</div>
          {brand?.company_line && <div className="whitespace-pre-line text-[11px] text-slate-500">{brand.company_line}</div>}
          <div className="mt-0.5 text-xs text-slate-500">{mode === 'internal' ? `${style.title}（內部版本，請勿提供給客戶）` : `${style.title} ${QUOTE_TITLES[style.title] ?? ''}`}</div>
        </div>
        <div className="text-right text-xs">
          <div className="text-base font-bold">{q.quotation_no}{v.version_no > 1 ? ` (v${v.version_no})` : ''}</div>
          <div>報價日期：{v.quote_date}</div>
          {v.valid_until && <div>有效期限：{v.valid_until}</div>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 py-3">
        <div><span className="text-slate-500">客戶：</span>{v.customer_name}</div>
        <div><span className="text-slate-500">聯絡人：</span>{v.customer_contact ?? '—'}</div>
        <div><span className="text-slate-500">品名：</span>{v.product_name}</div>
        <div><span className="text-slate-500">進出口／運輸：</span>{DIRECTIONS[v.direction]}・{v.transport_mode}</div>
        <div className="col-span-2"><span className="text-slate-500">{k.sea ? '起運港 → 目的港：' : '起運地 → 目的地：'}</span>{v.origin ?? '—'} → {v.destination ?? '—'}</div>
        {k.extra.filter(([, x]) => x).length > 0 && (
          <div className="col-span-2">{k.extra.filter(([, x]) => x).map(([l, x]) => <span key={l} className="mr-4"><span className="text-slate-500">{l}：</span>{x}</span>)}</div>
        )}
      </div>
      {style.show_cargo && <table className="w-full border-collapse text-xs">
        <thead>
          <tr style={head}>
            <th className="border border-slate-300 px-2 py-1 text-left">貨物品名</th><th className="border border-slate-300 px-2 py-1">尺寸 (cm)</th>
            <th className="border border-slate-300 px-2 py-1 text-right">件數</th><th className="border border-slate-300 px-2 py-1 text-right">重量 KG</th>
            <th className="border border-slate-300 px-2 py-1 text-right">材積 CBM</th>
          </tr>
        </thead>
        <tbody>
          {cargo.map((c, i) => (
            <tr key={i}>
              <td className="border border-slate-300 px-2 py-1">{c.name}{c.packaging ? `（${c.packaging}）` : ''}</td>
              <td className="border border-slate-300 px-2 py-1 text-center">{dims(c.length_cm, c.width_cm, c.height_cm)}</td>
              <td className="border border-slate-300 px-2 py-1 text-right">{c.quantity}</td>
              <td className="border border-slate-300 px-2 py-1 text-right">{fmtKg(c.total_weight_kg)}</td>
              <td className="border border-slate-300 px-2 py-1 text-right">{fmtCbm(c.total_cbm)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="border border-slate-300 px-2 py-1" colSpan={2}>合計{v.chargeable_weight_kg ? `（計費重量 ${fmtKg(v.chargeable_weight_kg)} KG）` : ''}</td>
            <td className="border border-slate-300 px-2 py-1 text-right">{v.pieces}</td>
            <td className="border border-slate-300 px-2 py-1 text-right">{fmtKg(v.total_weight_kg)}</td>
            <td className="border border-slate-300 px-2 py-1 text-right">{fmtCbm(v.total_cbm)}</td>
          </tr>
        </tbody>
      </table>}
      <table className={style.show_cargo ? 'mt-3 w-full border-collapse text-xs' : 'w-full border-collapse text-xs'}>
        <thead>
          <tr style={head}>
            <th className="border border-slate-300 px-2 py-1 text-left">費用項目</th><th className="border border-slate-300 px-2 py-1">計費方式</th>
            <th className="border border-slate-300 px-2 py-1 text-right">數量</th><th className="border border-slate-300 px-2 py-1 text-right">單價</th>
            <th className="border border-slate-300 px-2 py-1 text-right">金額 ({cur})</th>
          </tr>
        </thead>
        <tbody>
          {k.kind === 'fcl' ? k.boxes.map((c) => (
            <tr key={c.type}>
              <td className={td}>海運費 {c.type}</td>
              <td className={`${td} text-center`}>每櫃</td>
              <td className={`${td} text-right`}>{Number(c.qty) > 0 ? c.qty : '—'}</td>
              <td className={`${td} text-right`}>{fmtNum(c.price, 2)}</td>
              <td className={`${td} text-right`}>{Number(c.qty) > 0 ? fmtNum(D(c.price).mul(c.qty).toFixed(2), 2) : '—'}</td>
            </tr>
          )) : (
            <tr>
              <td className={td}>{k.sea ? '海運費' : '運費'}</td>
              <td className={`${td} text-center`}>{PRICING_METHODS[v.pricing_method]}</td>
              <td className={`${td} text-right`}>{v.pricing_method === 'fixed' ? '1' : `${fmtNum(v.charge_qty, 3, true)} ${PRICING_UNITS[v.pricing_method]}`}</td>
              <td className={`${td} text-right`}>{fmtNum(v.unit_price, 2)}</td>
              <td className={`${td} text-right`}>{fmtNum(freight.toFixed(2), 2)}</td>
            </tr>
          )}
          {(v.extra_charges ?? []).map((x: any, i: number) => (
            <tr key={i}>
              <td className="border border-slate-300 px-2 py-1" colSpan={4}>{x.name}</td>
              <td className="border border-slate-300 px-2 py-1 text-right">{fmtNum(x.amount, 2)}</td>
            </tr>
          ))}
          {D(v.discount).gt(0) && (
            <tr>
              <td className="border border-slate-300 px-2 py-1" colSpan={4}>優惠折扣</td>
              <td className="border border-slate-300 px-2 py-1 text-right">−{fmtNum(v.discount, 2)}</td>
            </tr>
          )}
          {k.showTotal ? (
            <tr className="bg-slate-50 text-sm font-bold">
              <td className="border border-slate-300 px-2 py-1.5" colSpan={4}>報價總金額</td>
              <td className="border border-slate-300 px-2 py-1.5 text-right" style={{ color: hex }}>{fmtMoney(v.total_amount, cur, 2)}</td>
            </tr>
          ) : (
            <tr><td className={`${td} text-xs text-slate-500`} colSpan={5}>以上為每櫃運費，依實際櫃數計收</td></tr>
          )}
        </tbody>
      </table>
      {k.rates.length > 0 && (
        <div className="mt-3 rounded border border-slate-200 p-2">
          <div className="font-semibold">{k.title}</div>
          {k.rates.map((l, i) => <div key={i} className="text-xs">{i + 1}.{l.name}：{rateText(l)}</div>)}
        </div>
      )}
      {style.show_terms && v.terms && <div className="mt-3"><div className="font-semibold">報價條款</div><div className="whitespace-pre-line text-xs">{v.terms}</div></div>}
      {v.customer_notes && <div className="mt-2"><div className="font-semibold">備註</div><div className="whitespace-pre-line text-xs">{v.customer_notes}</div></div>}
      <DocFooter v={v} mode={mode} style={style} brand={brand} hints={hints} />
    </div>
  );
}

/** 匯款資訊、簽章欄、內部資訊（兩種版型共用） */
function DocFooter({ v, mode, style, brand, hints }: { v: any; mode: 'customer' | 'internal'; style: QuoteStyle; brand?: QuoteBrand; hints?: boolean }) {
  const cur = v.currency;
  return (
    <>
      {style.show_bank && (brand?.bank_info
        ? <div className="mt-3 rounded border border-slate-200 p-2"><div className="font-semibold">匯款資訊</div><div className="whitespace-pre-line text-xs">{brand.bank_info}</div></div>
        : hints && <div className="mt-3 rounded border border-dashed border-slate-300 p-2 text-xs text-slate-400">匯款資訊還沒填：到「系統設定 → 一般設定 → 報價預設值」填一次，之後每張都會帶入（沒填就不會印出來）</div>)}

      {mode === 'customer' && style.show_signature && (
        <div className="mt-10 grid grid-cols-[2fr_1fr] gap-8 text-xs text-slate-500">
          <div className="border-t border-slate-400 pt-1">客戶確認簽章</div>
          <div className="border-t border-slate-400 pt-1">日期</div>
        </div>
      )}

      {mode === 'internal' && (
        <div className="mt-4 rounded border-2 border-dashed border-amber-400 bg-amber-50 p-3">
          <div className="mb-2 font-bold text-amber-900">內部資訊（客戶版本不顯示）</div>
          <table className="w-full border-collapse text-xs">
            <thead><tr className="bg-amber-100"><th className="border border-amber-300 px-2 py-1 text-left">廠商</th><th className="border border-amber-300 px-2 py-1">計價</th><th className="border border-amber-300 px-2 py-1 text-right">預估總成本</th><th className="border border-amber-300 px-2 py-1 text-right">匯率</th><th className="border border-amber-300 px-2 py-1">採用</th></tr></thead>
            <tbody>
              {((v.cost_snapshot ?? []) as any[]).map((c) => (
                <tr key={c.id} className={c.id === v.selected_supplier_quote_id ? 'font-semibold' : ''}>
                  <td className="border border-amber-300 px-2 py-1">{c.supplier_name}</td>
                  <td className="border border-amber-300 px-2 py-1 text-center">{PRICING_METHODS[c.pricing_method]} {fmtNum(c.unit_price, 2)} × {fmtNum(c.charge_qty, 3, true)}</td>
                  <td className="border border-amber-300 px-2 py-1 text-right">{fmtMoney(c.estimated_total, c.currency, 2)}</td>
                  <td className="border border-amber-300 px-2 py-1 text-right">{D(c.exchange_rate).toString()}</td>
                  <td className="border border-amber-300 px-2 py-1 text-center">{c.id === v.selected_supplier_quote_id ? '✓' : ''}</td>
                </tr>
              ))}
              {!(v.cost_snapshot ?? []).length && <tr><td colSpan={5} className="border border-amber-300 px-2 py-1 text-center text-slate-500">報價時尚無廠商成本</td></tr>}
            </tbody>
          </table>
          <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
            <div>預估總成本：<b>{v.est_cost ? fmtMoney(v.est_cost, cur, 2) : '—'}</b></div>
            <div>客戶銷售金額：<b>{fmtMoney(v.total_amount, cur, 2)}</b></div>
            <div>預估毛利：<b className={D(v.est_profit).lt(0) ? 'text-red-600' : 'text-teal-700'}>{v.est_profit ? fmtMoney(v.est_profit, cur, 2) : '—'}</b></div>
            <div>預估毛利率：<b>{fmtPct(v.est_margin)}</b></div>
          </div>
          {v.internal_notes && <div className="mt-2 whitespace-pre-line text-xs">內部備註：{v.internal_notes}</div>}
        </div>
      )}
    </>
  );
}

/**
 * 運費報價單（表格式）：公司名稱置中、下面是抬頭資訊（每行一項）；
 * 左邊 To／ATTN／TEL、右邊 Date／No.／From／分機／手機；運費表；備註說明（OTHER CHARGE、總金額、★ 條款）。
 */
function FreightDoc({ q, v, company, mode, style, brand, hints }: DocProps) {
  const cur = v.currency;
  const hex = colorHex(style);
  const head = { backgroundColor: `${hex}14` };
  const fixed = v.pricing_method === 'fixed';
  const freight = fixed ? D(v.unit_price) : D(v.unit_price).mul(D(v.charge_qty));
  const lines = String(brand?.company_line ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const charges = (v.extra_charges ?? []) as { name: string; amount: string }[];
  const terms = style.show_terms ? starLines(v.terms) : [];
  const cargo = (v.cargo_snapshot ?? []) as any[];
  const cell = 'border border-slate-400 px-2 py-1';
  const unit = PRICING_UNITS[v.pricing_method] ?? '';
  const label = 'text-slate-600';
  const k = kindInfo(v);
  const xcols = k.extra.length;
  return (
    <div className="bg-white text-[13px] leading-relaxed text-slate-900">
      <div className="text-center">
        <div className="pl-[0.3em] text-[22px] font-bold tracking-[0.3em]" style={{ color: hex }}>{company}</div>
        {lines.map((l, i) => <div key={i} className={i === 0 ? 'text-sm text-slate-700' : 'text-xs text-slate-600'}>{l}</div>)}
        {hints && !lines.length && (
          <div className="mx-auto mt-1 max-w-sm rounded border border-dashed border-slate-300 px-2 py-1 text-[11px] text-slate-400">
            公司英文名、地址、電話／傳真、Email：到「系統設定 → 一般設定 → 報價預設值 → 抬頭下方的公司資訊」填，每行一項（沒填就不印）
          </div>
        )}
      </div>
      <div className="mt-3 border-y-2 py-1.5 text-center" style={{ borderColor: hex }}>
        <div className="pl-[0.3em] text-xl font-bold tracking-[0.3em]">{style.title}</div>
        <div className="text-[10px] tracking-[0.2em] text-slate-500">{mode === 'internal' ? '內部版本，請勿提供給客戶' : QUOTE_TITLES[style.title] ?? ''}</div>
      </div>
      <div className="grid grid-cols-2 gap-x-6 py-3">
        <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] content-start gap-y-0.5">
          <span className={label}>To:</span><b>{v.customer_name}</b>
          <span className={label}>ATTN:</span><b>{v.customer_contact || ''}</b>
          <span className={label}>TEL:</span><span>{v.customer_phone || ''}</span>
        </div>
        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] content-start gap-y-0.5">
          <span className={label}>Date:</span><b>{fmtDate(v.quote_date).replaceAll('-', '/')}</b>
          <span className={label}>No.:</span><span>{q.quotation_no}{v.version_no > 1 ? ` (v${v.version_no})` : ''}</span>
          <span className={label}>From:</span><b>{v.from_name || ''}</b>
          {v.from_phone && <><span className={label}>分機／電話</span><b>{v.from_phone}</b></>}
          {v.from_mobile && <><span className={label}>手機</span><b>{v.from_mobile}</b></>}
          {v.valid_until && <><span className={label}>有效期限</span><span>{fmtDate(v.valid_until).replaceAll('-', '/')}</span></>}
        </div>
        {hints && v.from_name && !v.from_phone && !v.from_mobile && (
          <div className="col-span-2 mt-1 text-right text-[11px] text-slate-400">From 底下的分機、手機：到「系統設定 → 我的帳號」填一次</div>
        )}
      </div>
      {k.kind === 'fcl' ? (
        <table className="w-full border-collapse text-center text-xs">
          <thead>
            <tr style={head}>
              <th rowSpan={2} className={cell}>起運港</th><th rowSpan={2} className={cell}>目的港</th>
              <th colSpan={Math.max(1, k.boxes.length)} className={cell}>海運費（{cur}）</th>
              {k.extra.map(([l]) => <th key={l} rowSpan={2} className={cell}>{l}</th>)}
            </tr>
            <tr style={head}>{k.boxes.length ? k.boxes.map((c) => <th key={c.type} className={cell}>{c.type}</th>) : <th className={cell}>—</th>}</tr>
          </thead>
          <tbody>
            <tr>
              <td className={cell}>{v.origin || '—'}</td><td className={cell}>{v.destination || '—'}</td>
              {k.boxes.length ? k.boxes.map((c) => <td key={c.type} className={`${cell} font-semibold`}>{fmtRate(c.price)}</td>) : <td className={cell}>—</td>}
              {k.extra.map(([l, x]) => <td key={l} className={cell}>{x}</td>)}
            </tr>
          </tbody>
        </table>
      ) : (
        <table className="w-full border-collapse text-center text-xs">
          <thead>
            <tr style={head}>
              <th rowSpan={2} className={cell}>{k.sea ? '起運港' : '起運地'}</th><th rowSpan={2} className={cell}>{k.sea ? '目的港' : '目的地'}</th>
              <th rowSpan={2} className={cell}>品名</th>{!k.sea && <th rowSpan={2} className={cell}>進出口／運輸</th>}
              <th colSpan={3} className={cell}>{k.sea ? '海運費' : '運費'}（{cur}）</th>
              {k.extra.map(([l]) => <th key={l} rowSpan={2} className={cell}>{l}</th>)}
            </tr>
            <tr style={head}>
              <th className={cell}>單價</th><th className={cell}>計費數量</th><th className={cell}>金額</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className={cell}>{v.origin || '—'}</td><td className={cell}>{v.destination || '—'}</td>
              <td className={cell}>{v.product_name}</td>{!k.sea && <td className={cell}>{DIRECTIONS[v.direction]}・{v.transport_mode}</td>}
              <td className={cell}>{fixed ? '整筆' : `${fmtNum(v.unit_price, 2)} / ${unit}`}</td>
              <td className={cell}>{fixed ? '1' : `${fmtNum(v.charge_qty, 3, true)} ${unit}`}</td>
              <td className={`${cell} font-semibold`}>{fmtNum(freight.toFixed(2), 2)}</td>
              {k.extra.map(([l, x]) => <td key={l} className={cell}>{x}</td>)}
            </tr>
          </tbody>
        </table>
      )}
      {k.kind === 'fcl' && (
        <div className="mt-1.5 text-xs text-slate-700">
          品名：{v.product_name}
          {k.counted.length > 0 && <span>｜櫃數：{k.counted.map((c) => `${c.type} × ${c.qty}`).join('、')}（海運費 {fmtMoney(freight.toFixed(2), cur, 2)}）</span>}
        </div>
      )}
      {style.show_cargo && (
        <div className="mt-1.5 text-xs text-slate-700">
          貨物：{v.pieces ? `${v.pieces} 件｜` : ''}重量 {fmtKg(v.total_weight_kg)} KG｜材積 {fmtCbm(v.total_cbm)} CBM
          {v.chargeable_weight_kg ? `｜計費重量 ${fmtKg(v.chargeable_weight_kg)} KG` : ''}
          {cargo.filter((c) => c.length_cm).length > 0 && (
            <span>｜尺寸 {cargo.filter((c) => c.length_cm).map((c) => `${dims(c.length_cm, c.width_cm, c.height_cm)} cm ×${c.quantity}`).join('、')}</span>
          )}
        </div>
      )}
      <div className="mt-4 border-b pb-1 text-center text-base font-bold" style={{ borderColor: hex }}><span className="pl-[0.6em] tracking-[0.6em]">備註說明</span></div>
      <div className="space-y-0.5 pt-2">
        {k.rates.length > 0 && (
          <>
            <div className="font-bold">{k.title}:</div>
            {k.rates.map((l, i) => <div key={i} className="font-semibold">{i + 1}.{l.name}：{rateText(l)}</div>)}
          </>
        )}
        {charges.length > 0 && (
          <>
            <div className={k.rates.length ? '!mt-2 font-bold' : 'font-bold'}>{k.rates.length ? '加收費用（含在總金額）:' : 'OTHER CHARGE:'}</div>
            {charges.map((x, i) => <div key={i} className="font-semibold">{i + 1}.{x.name}：{fmtMoney(x.amount, cur, 2)}</div>)}
          </>
        )}
        {D(v.discount).gt(0) && <div className="font-semibold">優惠折扣：−{fmtMoney(v.discount, cur, 2)}</div>}
        {k.showTotal && (
          <div className="!mt-2 flex items-baseline justify-between rounded px-3 py-1.5 font-bold" style={head}>
            <span>報價總金額{charges.length || D(v.discount).gt(0) ? `（${k.sea ? '海運費' : '運費'}${charges.length ? '＋其他費用' : ''}${D(v.discount).gt(0) ? '－折扣' : ''}）` : ''}</span>
            <span className="text-base" style={{ color: hex }}>{fmtMoney(v.total_amount, cur, 2)}</span>
          </div>
        )}
        {terms.length > 0 && <div className="!mt-2 space-y-0.5 text-xs">{terms.map((t, i) => <div key={i}>★ {t}</div>)}</div>}
        {v.customer_notes && <div className="!mt-2 whitespace-pre-line text-xs">備註：{v.customer_notes}</div>}
      </div>
      <DocFooter v={v} mode={mode} style={style} brand={brand} hints={hints} />
    </div>
  );
}
