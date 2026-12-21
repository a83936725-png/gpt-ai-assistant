import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { inquiryCargoTotals, computeChargeable, D } from '@/lib/calc';
import {
  DIRECTIONS, INQUIRY_STATUS, PRE_DEAL_STATUSES, PRICING_METHODS, PRICING_UNITS, QUOTATION_STATUS, SOURCES,
} from '@/lib/constants';
import { dims, fmtCbm, fmtDate, fmtDateTime, fmtKg, fmtMoney, fmtNum, fmtPct } from '@/lib/format';
import { today } from '@/lib/dates';
import { getSettings } from '@/lib/settings';
import { resolveRule } from '@/lib/domain/rules';
import { supplierOptionsFor, supplierQuotesFor } from '@/lib/queries/costs';
import { isUuid } from '@/lib/validate';
import { softDelete } from '@/actions/master';
import {
  Alert, Badge, Card, CardHeader, DL, Empty, LinkButton, PageHeader, StatusBadge, TableWrap, cn,
} from '@/components/ui';
import { ActionButton, FileUploader } from '@/components/client';
import { AttachmentsCard, loadAttachments, Thumbs } from '@/components/attachments';
import { AuditTrail } from '@/components/audit-trail';
import { DuplicateButton, InquiryStatusControl, SupplierQuoteButton } from '@/components/inquiry-client';

export const metadata = { title: '詢價明細' };

export default async function InquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const inq = await db.one<any>(
    `select i.*, c.name as customer_name, c.phone as customer_phone, (select name from suppliers where id = i.supplier_id) as supplier_name, u.display_name as created_by_name, u2.display_name as updated_by_name
       from inquiries i join customers c on c.id = i.customer_id left join users u on u.id = i.created_by left join users u2 on u2.id = i.updated_by
      where i.id = $1`,
    [id],
  );
  if (!inq) notFound();
  const cost = canViewCost(user);
  const [items, settings, quotations, order] = await Promise.all([
    db.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [id]),
    getSettings(),
    db.q<any>(
      `select q.*, v.quote_date, v.valid_until, v.total_amount, v.currency, v.est_margin, v.est_profit, s.name as supplier_name
         from quotations q join quotation_versions v on v.quotation_id = q.id and v.version_no = q.current_version
         left join suppliers s on s.id = v.selected_supplier_id
        where q.inquiry_id = $1 and q.deleted_at is null order by q.created_at desc`, [id]),
    db.one<any>('select o.*, s.name as supplier_name from orders o join suppliers s on s.id = o.supplier_id where o.inquiry_id = $1 and o.deleted_at is null', [id]),
  ]);
  const totals = inquiryCargoTotals(items, inq);
  const rule = await resolveRule(db, null, inq.transport_mode);
  const chargeable = computeChargeable(totals, rule);
  const quotes = cost ? await supplierQuotesFor(id) : [];
  const current = quotes.filter((q) => !q.superseded_at);
  const history = quotes.filter((q) => q.superseded_at);
  const supplierOptions = cost ? await supplierOptionsFor(inq.transport_mode, items, inq) : [];
  const replyFiles = cost ? await loadAttachments('supplier_quote_id', quotes.map((q) => q.id)) : [];
  const coreWithout = supplierOptions.filter((s) => !current.some((q) => q.supplier_id === s.id)).slice(0, 4);
  const cheapest = current.length > 1 ? current.reduce((a, b) => (D(a.total_twd).lte(D(b.total_twd)) ? a : b)) : null;
  const rates = { TWD: '1', CNY: settings.default_rates.CNY, USD: settings.default_rates.USD };
  const deleted = !!inq.deleted_at;
  const preDeal = PRE_DEAL_STATUSES.includes(inq.status) && !order;
  const quoteOn = settings.features.quotations; // 報價單功能關掉時不顯示「建立報價」
  const backTo = settings.features.inquiries ? { href: '/inquiries', label: '詢價管理' } : { href: '/quick', label: '快速報價表' };

  const blank = (supplierId: string) => {
    const s = supplierOptions.find((x) => x.id === supplierId);
    const cur = s?.default_currency ?? 'TWD';
    return {
      supplier_id: supplierId, quote_date: today(), pricing_method: 'per_kg', unit_price: '', charge_qty: s?.suggest.per_kg ?? '',
      currency: cur, exchange_rate: cur === 'TWD' ? '1' : (rates[cur as 'CNY' | 'USD'] ?? ''), base_fee: '', extra_fees: '', extra_fee_note: '',
      min_charge_amount: '', actual_total: '', notes: '',
    };
  };
  const fromQuote = (q: any) => ({
    supplier_id: q.supplier_id, quote_date: today(), pricing_method: q.pricing_method, unit_price: D(q.unit_price).toString(),
    charge_qty: D(q.charge_qty).toString(), currency: q.currency, exchange_rate: D(q.exchange_rate).toString(), base_fee: D(q.base_fee).toString(),
    extra_fees: D(q.extra_fees).toString(), extra_fee_note: q.extra_fee_note ?? '', min_charge_amount: q.min_charge_amount ? D(q.min_charge_amount).toString() : '',
    actual_total: q.actual_total ? D(q.actual_total).toString() : '', notes: q.notes ?? '',
  });

  const rows: [string, (q: any) => React.ReactNode][] = [
    ['詢價日期', (q) => q.quote_date],
    ['計價方式', (q) => PRICING_METHODS[q.pricing_method]],
    ['成本單價', (q) => (q.pricing_method === 'fixed' ? '固定' : `${fmtNum(q.unit_price, 2)} / ${PRICING_UNITS[q.pricing_method]}`)],
    ['計費數量', (q) => `${fmtNum(q.charge_qty, 3, true)} ${PRICING_UNITS[q.pricing_method]}`],
    ['計費依據', (q) => (q.calc_snapshot ? `計費重 ${fmtKg(q.calc_snapshot.chargeable_weight_kg)} KG／${fmtCbm(q.calc_snapshot.chargeable_cbm)} CBM` : '—')],
    ['幣別／匯率', (q) => `${q.currency}${q.currency !== 'TWD' ? `（1 = ${D(q.exchange_rate).toString()} TWD）` : ''}`],
    ['基本運費', (q) => fmtNum(q.base_fee, 2)],
    ['額外費用', (q) => <>{fmtNum(q.extra_fees, 2)}{q.extra_fee_note && <div className="text-xs text-slate-500">{q.extra_fee_note}</div>}</>],
    ['預估總成本', (q) => <b>{fmtMoney(q.estimated_total, q.currency)}</b>],
    ['折合台幣', (q) => <span className={cn(cheapest?.id === q.id && 'font-bold text-teal-700')}>TWD {fmtMoney(q.total_twd)}{cheapest?.id === q.id && ' ✓最低'}</span>],
    ['實際總成本', (q) => (q.actual_total ? fmtMoney(q.actual_total, q.currency) : '—')],
    ['廠商回覆截圖', (q) => (
      <div className="space-y-1">
        <Thumbs size="sm" files={replyFiles.filter((f) => f.supplier_quote_id === q.id)} />
        {!deleted && <FileUploader refs={{ supplier_quote_id: q.id }} category="supplier_reply" label="截圖" accept="image/*,application/pdf" />}
      </div>
    )],
    ['備註', (q) => <span className="whitespace-pre-line text-xs">{q.notes ?? '—'}</span>],
    ['建檔', (q) => <span className="text-xs text-slate-500">{q.created_by_name}・{fmtDateTime(q.created_at)}{q.revision > 1 && ` ・v${q.revision}`}</span>],
  ];

  return (
    <>
      <PageHeader
        title={<>{inq.inquiry_no} <StatusBadge map={INQUIRY_STATUS} value={inq.status} /></>}
        sub={`${inq.customer_name}・${inq.product_name}`}
        back={backTo}
        actions={!deleted && (
          <>
            {preDeal && quoteOn && <LinkButton href={`/quotations/new?inquiry=${id}`} variant="teal">建立客戶報價</LinkButton>}
            <LinkButton href={`/inquiries/${id}/edit`} variant="secondary">編輯</LinkButton>
            <DuplicateButton id={id} />
            {preDeal && <ActionButton size="md" variant="dangerOutline" confirm="確定刪除這筆詢價？（可在資源回收筒復原）" action={softDelete.bind(null, 'inquiry', id)}>刪除</ActionButton>}
          </>
        )}
      />
      {deleted && <Alert tone="red" className="mb-3">此詢價已刪除，可到系統設定的資源回收筒復原。</Alert>}
      {order && (
        <Alert tone="green" className="mb-3">
          已成交：<Link className="link font-medium" href={`/orders/${order.id}`}>{order.order_no}</Link>（{order.confirmed_date}，合作廠商 {order.supplier_name}）。成交後的帳務以當時採用的報價版本為準。
        </Alert>
      )}
      {preDeal && !deleted && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
          詢價狀態：<InquiryStatusControl id={id} status={inq.status} />
          {inq.lost_reason && <span className="text-slate-500">原因：{inq.lost_reason}</span>}
        </div>
      )}

      <Card className="mb-4">
        <CardHeader title="基本資料" />
        <div className="p-4">
          <DL cols={4} items={[
            ['詢價日期', inq.inquiry_date], ['客戶', <Link key="c" className="link" href={`/customers/${inq.customer_id}`}>{inq.customer_name}</Link>],
            ['客戶聯絡人', inq.customer_contact], ['詢價來源', SOURCES[inq.source]],
            ['進出口方向', DIRECTIONS[inq.direction]], ['運輸方式', inq.transport_mode], ['起運地', inq.origin], ['目的地', inq.destination],
            ['提貨時間', inq.pickup_date ? fmtDate(inq.pickup_date) : '—'], ['ETA', inq.eta_date ? fmtDate(inq.eta_date) : '—'],
            ['詢價廠商', inq.supplier_name ?? '—'], ['賣價（快速報價表）', inq.sell_price != null ? fmtMoney(inq.sell_price, inq.sell_currency) : '—'],
            ['建檔人員', `${inq.created_by_name ?? '—'}（${fmtDateTime(inq.created_at)}）`], ['最後修改', `${inq.updated_by_name ?? '—'}（${fmtDateTime(inq.updated_at)}）`],
            ['備註', <span key="n" className="whitespace-pre-line">{inq.notes ?? '—'}</span>],
          ]} />
        </div>
      </Card>

      <Card className="mb-4">
        <CardHeader title="貨物尺寸及重量（預估）" sub="實際尺寸、重量在出貨時另外記錄，不會覆蓋這裡的預估資料" />
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>#</th><th>品名</th><th>包裝</th><th>長×寬×高 (cm)</th><th className="num">單件重 KG</th><th className="num">件數</th><th className="num">單件材積</th><th className="num">總材積 CBM</th><th className="num">總重量 KG</th></tr></thead>
            <tbody>{!items.length && (
              <tr><td colSpan={9} className="text-slate-500">沒有逐件尺寸，從快速報價表直接填整批：{totals.pieces ? `${totals.pieces} 件・` : ''}{fmtKg(totals.total_weight_kg)} KG・{fmtCbm(totals.total_cbm)} CBM（要改成逐件明細請按「修改詢價」）</td></tr>
            )}{items.map((it) => (
              <tr key={it.id}>
                <td>{it.line_no}</td><td>{it.name}</td><td>{it.packaging ?? '—'}</td><td>{dims(it.length_cm, it.width_cm, it.height_cm)}</td>
                <td className="num">{fmtKg(it.unit_weight_kg)}</td><td className="num">{it.quantity}</td><td className="num">{fmtCbm(it.unit_cbm)}</td>
                <td className="num">{fmtCbm(it.total_cbm)}</td><td className="num">{fmtKg(it.total_weight_kg)}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr>
              <td colSpan={5}>合計（材積重量 {fmtKg(chargeable.volumetric_weight_kg)} KG・計費重量 <span className="text-blue-700">{fmtKg(chargeable.chargeable_weight_kg)} KG</span>）</td>
              <td className="num">{totals.pieces}</td><td /><td className="num">{fmtCbm(totals.total_cbm)}</td><td className="num">{fmtKg(totals.total_weight_kg)}</td>
            </tr></tfoot>
          </table>
        </TableWrap>
        <p className="px-4 py-2 text-xs text-slate-500">試算規則：{chargeable.rule_name ?? '無（以實重計）'}{rule && !rule.is_confirmed && !String(chargeable.rule_name ?? '').includes('待確認') && '（待確認）'}。各廠商依自己的計費規則另行計算。</p>
      </Card>

      <div className="mb-4"><AttachmentsCard refCol="inquiry_id" id={id} /></div>

      {cost && (
        <Card className="mb-4">
          <CardHeader
            title="廠商成本比價"
            sub="同一筆詢價可同時向多家廠商詢價，各自保存歷史成本；由您自行決定合作廠商"
            actions={!deleted && (
              <SupplierQuoteButton label="＋ 新增廠商成本" title="新增廠商成本" inquiryId={id} suppliers={supplierOptions} rates={rates} initial={blank(coreWithout[0]?.id ?? '')} />
            )}
          />
          {current.length ? (
            <TableWrap>
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="w-28">項目</th>
                    {current.map((q) => (
                      <th key={q.id} className={cn('min-w-48', cheapest?.id === q.id && 'bg-teal-50')}>
                        <div className="flex items-center gap-1"><Link className="link text-sm" href={`/suppliers/${q.supplier_id}`}>{q.supplier_name}</Link>{q.is_core && <Badge tone="teal">固定</Badge>}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, render]) => (
                    <tr key={label}>
                      <td className="text-xs font-medium text-slate-500">{label}</td>
                      {current.map((q) => <td key={q.id} className={cn(cheapest?.id === q.id && 'bg-teal-50/40')}>{render(q)}</td>)}
                    </tr>
                  ))}
                  {!deleted && (
                    <tr>
                      <td />
                      {current.map((q) => (
                        <td key={q.id}>
                          <div className="flex flex-wrap gap-1">
                            <SupplierQuoteButton label="修改（另存新版）" variant="secondary" title={`修改 ${q.supplier_name} 成本`} inquiryId={id} suppliers={supplierOptions} rates={rates} initial={fromQuote(q)} reviseOf={q.id} />
                            {preDeal && <ActionButton variant="ghost" confirm="刪除這筆成本？（可在資源回收筒復原）" action={softDelete.bind(null, 'supplier_quote', q.id)}>刪除</ActionButton>}
                          </div>
                        </td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
            </TableWrap>
          ) : <Empty>尚未記錄任何廠商成本</Empty>}
          {!deleted && coreWithout.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
              尚未記錄：
              {coreWithout.map((s) => <SupplierQuoteButton key={s.id} label={`＋ ${s.name}`} variant="secondary" title={`新增 ${s.name} 成本`} inquiryId={id} suppliers={supplierOptions} rates={rates} initial={blank(s.id)} />)}
            </div>
          )}
          {history.length > 0 && (
            <details className="border-t border-slate-100">
              <summary className="cursor-pointer px-4 py-2 text-sm text-slate-600">歷史成本版本（{history.length}）</summary>
              <TableWrap>
                <table className="tbl">
                  <thead><tr><th>廠商</th><th>版本</th><th>日期</th><th>計價</th><th className="num">單價</th><th className="num">數量</th><th className="num">預估總成本</th><th>被取代時間</th></tr></thead>
                  <tbody>{history.map((q) => (
                    <tr key={q.id} className="text-slate-500">
                      <td>{q.supplier_name}</td><td>v{q.revision}</td><td>{q.quote_date}</td><td>{PRICING_METHODS[q.pricing_method]}</td>
                      <td className="num">{fmtNum(q.unit_price, 2)}</td><td className="num">{fmtNum(q.charge_qty, 3, true)}</td>
                      <td className="num">{fmtMoney(q.estimated_total, q.currency)}</td><td>{fmtDateTime(q.superseded_at)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </TableWrap>
            </details>
          )}
        </Card>
      )}

      {(quoteOn || quotations.length > 0) && <Card className="mb-4">
        <CardHeader title="客戶報價" actions={preDeal && !deleted && quoteOn && <LinkButton size="sm" variant="teal" href={`/quotations/new?inquiry=${id}`}>＋ 建立報價</LinkButton>} />
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>報價單號</th><th>報價日期</th><th>有效期限</th><th>版本</th><th className="num">報價總金額</th>{cost && <th>採用廠商</th>}{cost && <th className="num">預估毛利</th>}{cost && <th className="num">毛利率</th>}<th>狀態</th></tr></thead>
            <tbody>{quotations.map((q) => (
              <tr key={q.id}>
                <td><Link className="link" href={`/quotations/${q.id}`}>{q.quotation_no}</Link></td><td>{q.quote_date}</td><td>{q.valid_until ?? '—'}</td>
                <td>v{q.current_version}</td><td className="num">{fmtMoney(q.total_amount, q.currency)}</td>
                {cost && <td>{q.supplier_name ?? '—'}</td>}
                {cost && <td className="num">{fmtMoney(q.est_profit, q.currency)}</td>}
                {cost && <td className="num">{fmtPct(q.est_margin)}</td>}
                <td><StatusBadge map={QUOTATION_STATUS} value={q.status} /></td>
              </tr>
            ))}</tbody>
          </table>
          {!quotations.length && <Empty>尚未建立報價</Empty>}
        </TableWrap>
      </Card>}
      <AuditTrail cost={cost} entity={['inquiry', 'supplier_quote']} ids={[id, ...quotes.map((q) => q.id)]} />
    </>
  );
}
