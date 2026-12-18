import { DIRECTIONS, PRICING_METHODS, PRICING_UNITS } from '@/lib/constants';
import { dims, fmtCbm, fmtKg, fmtMoney, fmtNum, fmtPct } from '@/lib/format';
import { D } from '@/lib/calc';

/**
 * 報價單文件。mode="customer" 只顯示客戶應看到的資訊（不含廠商名稱、成本、毛利）；
 * mode="internal" 另外顯示各家廠商成本、採用廠商、毛利與內部備註。
 */
export function QuoteDocument({ q, v, company, mode }: { q: any; v: any; company: string; mode: 'customer' | 'internal' }) {
  const cur = v.currency;
  const cargo = (v.cargo_snapshot ?? []) as any[];
  const freight = v.pricing_method === 'fixed' ? D(v.unit_price) : D(v.unit_price).mul(D(v.charge_qty));
  return (
    <div className="bg-white text-[13px] leading-relaxed text-slate-800">
      <div className="flex items-start justify-between border-b-2 border-navy-900 pb-3">
        <div>
          <div className="text-lg font-bold text-navy-900">{company}</div>
          <div className="text-xs text-slate-500">{mode === 'internal' ? '報價單（內部版本，請勿提供給客戶）' : '報價單 QUOTATION'}</div>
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
        <div className="col-span-2"><span className="text-slate-500">起運地 → 目的地：</span>{v.origin ?? '—'} → {v.destination ?? '—'}</div>
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-slate-100">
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
      </table>
      <table className="mt-3 w-full border-collapse text-xs">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 px-2 py-1 text-left">費用項目</th><th className="border border-slate-300 px-2 py-1">計費方式</th>
            <th className="border border-slate-300 px-2 py-1 text-right">數量</th><th className="border border-slate-300 px-2 py-1 text-right">單價</th>
            <th className="border border-slate-300 px-2 py-1 text-right">金額 ({cur})</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border border-slate-300 px-2 py-1">運費</td>
            <td className="border border-slate-300 px-2 py-1 text-center">{PRICING_METHODS[v.pricing_method]}</td>
            <td className="border border-slate-300 px-2 py-1 text-right">{v.pricing_method === 'fixed' ? '1' : `${fmtNum(v.charge_qty, 3, true)} ${PRICING_UNITS[v.pricing_method]}`}</td>
            <td className="border border-slate-300 px-2 py-1 text-right">{fmtNum(v.unit_price, 2)}</td>
            <td className="border border-slate-300 px-2 py-1 text-right">{fmtNum(freight.toFixed(2), 2)}</td>
          </tr>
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
          <tr className="bg-slate-50 text-sm font-bold">
            <td className="border border-slate-300 px-2 py-1.5" colSpan={4}>報價總金額</td>
            <td className="border border-slate-300 px-2 py-1.5 text-right">{fmtMoney(v.total_amount, cur, 2)}</td>
          </tr>
        </tbody>
      </table>
      {v.terms && <div className="mt-3"><div className="font-semibold">報價條款</div><div className="whitespace-pre-line text-xs">{v.terms}</div></div>}
      {v.customer_notes && <div className="mt-2"><div className="font-semibold">備註</div><div className="whitespace-pre-line text-xs">{v.customer_notes}</div></div>}

      {mode === 'customer' && (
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
    </div>
  );
}
