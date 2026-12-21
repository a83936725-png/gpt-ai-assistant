import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { D, profit } from '@/lib/calc';
import { AR_STATUS, DIRECTIONS, INQUIRY_STATUS, SETTLEMENT_STATUS } from '@/lib/constants';
import { fmtMoney, fmtPct } from '@/lib/format';
import { today } from '@/lib/dates';
import { getSettings } from '@/lib/settings';
import { AR_SELECT } from '@/lib/domain/accounting';
import { resolveRule } from '@/lib/domain/rules';
import { isUuid } from '@/lib/validate';
import { Alert, Card, CardHeader, DL, PageHeader, StatusBadge } from '@/components/ui';
import { AttachmentsCard } from '@/components/attachments';
import { AuditTrail } from '@/components/audit-trail';
import { ShipmentForm } from '@/components/forms/shipment-form';
import { OrderActions } from '@/components/order-client';

export const metadata = { title: '成交案件' };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const o = await db.one<any>(
    `select o.*, i.inquiry_no, i.status, i.product_name, i.direction, i.transport_mode, i.origin, i.destination, i.lost_reason,
            c.name as customer_name, s.name as supplier_name, q.quotation_no, v.version_no, v.est_profit, v.est_margin
       from orders o join inquiries i on i.id = o.inquiry_id join customers c on c.id = o.customer_id join suppliers s on s.id = o.supplier_id
       join quotations q on q.id = o.quotation_id join quotation_versions v on v.id = o.quotation_version_id
      where o.id = $1`, [id],
  );
  if (!o) notFound();
  const cost = canViewCost(user);
  const [sh, items, estItems, ar, ap, settings] = await Promise.all([
    db.one<any>('select * from shipments where order_id = $1', [id]),
    db.q<any>('select * from shipment_items where shipment_id = (select id from shipments where order_id = $1) order by line_no', [id]),
    db.q<any>('select * from cargo_items where inquiry_id = $1 order by line_no', [o.inquiry_id]),
    db.one<any>(`${AR_SELECT('$2')} and r.order_id = $1`, [id, today()]),
    cost ? db.one<any>(`select p.*, s.id as st_id, s.settlement_no, s.status as st_status, s.total_amount as st_total,
        coalesce((select sum(x.amount) from payments x where x.settlement_id = s.id and x.voided_at is null), 0) as st_paid
      from payables p left join settlement_items si on si.payable_id = p.id
      left join settlements s on s.id = si.settlement_id where p.order_id = $1 and p.deleted_at is null`, [id]) : Promise.resolve(null),
    getSettings(),
  ]);
  const rule = await resolveRule(db, o.supplier_id, o.transport_mode);
  const s = (x: unknown) => (x === null || x === undefined ? '' : String(x));
  const n = (x: unknown) => (x === null || x === undefined ? '' : D(x as string).toString());
  const rowsFrom = (list: any[]) => list.map((it) => ({
    name: it.name, packaging: s(it.packaging), length_cm: n(it.length_cm), width_cm: n(it.width_cm), height_cm: n(it.height_cm),
    unit_weight_kg: n(it.unit_weight_kg), quantity: String(it.quantity), notes: s(it.notes),
  }));
  const actualSales = sh?.actual_sales_amount ?? o.sales_amount;
  const actualCost = sh?.actual_freight ? D(sh.actual_freight).add(D(sh.extra_cost)).toString() : null;
  const actualProfit = cost && actualCost ? profit(actualSales, sh.sales_rate, actualCost, sh.cost_rate) : null;
  const locked = ['closed', 'cancelled'].includes(o.status) || !!o.deleted_at;
  // 下一步提示：照「出貨 → 請款 → 收款 → 廠商結帳付款 → 結案」的順序，只講現在該做的那一件
  const arLink = ar ? <Link className="link font-medium" href={`/receivables/${ar.id}`}>{ar.receivable_no}</Link> : null;
  let next: ReactNode = null;
  if (!o.deleted_at && !locked) {
    if (!sh?.actual_ship_date) next = <>下一步：貨出了以後，在下面「出貨日期與進度」填<b>實際出貨日</b>並儲存，系統才會產生客戶應收{cost ? '和廠商應付' : ''}。</>;
    else if (ar && ar.status === 'to_bill') next = <>下一步：<Link className="link font-medium" href={`/print/billing?ids=${ar.id}`}>開請款單</Link>（列印、存 PDF 或複製文字傳 LINE）寄給客戶，寄出後按「標記已請款」。</>;
    else if (ar && ar.status !== 'paid') next = <>下一步：等客戶付款（{ar.status === 'overdue' ? <b className="text-red-700">已逾期</b> : `未收 ${fmtMoney(ar.outstanding, ar.currency)}`}），收到錢後到 {arLink} 按「記錄收款」。</>;
    else if (cost && ap && !ap.st_id) next = <>客戶已收清。下一步：到 <Link className="link font-medium" href={`/settlements?supplier=${o.supplier_id}`}>廠商結帳</Link> 把這筆放進本期結帳單。</>;
    else if (cost && ap && (ap.st_status !== 'locked' || D(ap.st_paid).lt(D(ap.st_total)))) next = <>客戶已收清。下一步：到結帳單 <Link className="link font-medium" href={`/settlements/${ap.st_id}`}>{ap.settlement_no}</Link> {ap.st_status !== 'locked' ? '對完帳按「鎖定」，再' : ''}記錄付款給廠商。</>;
    else if (cost) next = <>錢都收付清了，可以按右上角「<b>結案</b>」。</>;
    else next = <>客戶已收清。廠商付款由能看成本的人處理，付清後就可以結案。</>;
  }

  return (
    <>
      <PageHeader
        title={<>{o.order_no} <StatusBadge map={INQUIRY_STATUS} value={o.status} /></>}
        sub={`${o.customer_name}・${o.product_name}・${DIRECTIONS[o.direction]}・${o.transport_mode}`}
        back={{ href: '/orders', label: '成交案件' }}
        actions={!o.deleted_at && <OrderActions id={id} status={o.status} isAdmin={user.role === 'admin'} />}
      />
      {next && <Alert tone="blue" className="mb-3" >{next}</Alert>}
      {o.status === 'cancelled' && <Alert tone="red" className="mb-3">此案件已取消{o.lost_reason ? `：${o.lost_reason}` : ''}，不列入任何帳務。</Alert>}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="成交資訊（鎖定當時採用的報價版本與廠商）" />
          <div className="p-4">
            <DL cols={2} items={[
              ['客戶', <Link key="c" className="link" href={`/customers/${o.customer_id}`}>{o.customer_name}</Link>],
              ['合作廠商', <Link key="s" className="link" href={`/suppliers/${o.supplier_id}`}>{o.supplier_name}</Link>],
              ['成交日期', o.confirmed_date],
              ['詢價／報價', <span key="q"><Link className="link" href={settings.features.inquiries ? `/inquiries/${o.inquiry_id}` : `/quick?month=all&q=${encodeURIComponent(o.inquiry_no)}`}>{o.inquiry_no}</Link>／<Link className="link" href={`/quotations/${o.quotation_id}?v=${o.version_no}`}>{o.quotation_no} v{o.version_no}</Link></span>],
              ['路線', `${o.origin ?? '—'} → ${o.destination ?? '—'}`],
              ['報價金額', fmtMoney(o.sales_amount, o.sales_currency)],
              ...(cost ? [
                ['預估成本', o.est_cost ? fmtMoney(o.est_cost, o.est_cost_currency) : '—'],
                ['預估毛利', o.est_profit ? `${fmtMoney(o.est_profit, o.sales_currency)}（${fmtPct(o.est_margin)}）` : '—'],
              ] as [string, string][] : []),
              ['備註', o.notes],
            ]} />
          </div>
        </Card>
        <Card>
          <CardHeader title="帳務" sub="出貨（填寫實際出貨日）後才會產生應收與應付；請款與收款需要人工確認" />
          <div className="space-y-3 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>客戶應收：</span>
              {ar ? (
                <span className="flex items-center gap-2">
                  <Link className="link" href={`/receivables/${ar.id}`}>{ar.receivable_no}</Link>
                  {fmtMoney(ar.amount, ar.currency)}（未收 {fmtMoney(ar.outstanding, ar.currency)}）<StatusBadge map={AR_STATUS} value={ar.status} />
                </span>
              ) : <span className="text-slate-400">尚未出貨</span>}
            </div>
            {cost && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>廠商應付：</span>
                {ap ? (
                  <span className="flex items-center gap-2">
                    {fmtMoney(ap.amount, ap.currency)}
                    {ap.st_id ? <><Link className="link" href={`/settlements/${ap.st_id}`}>{ap.settlement_no}</Link><StatusBadge map={SETTLEMENT_STATUS} value={ap.st_status} /></> : <span className="text-amber-700">待結帳</span>}
                  </span>
                ) : <span className="text-slate-400">尚未出貨</span>}
              </div>
            )}
            {actualProfit && (
              <div className="rounded-md bg-slate-50 p-3">
                實際毛利：<b className={D(actualProfit.profit).lt(0) ? 'text-red-600' : 'text-teal-700'}>{fmtMoney(actualProfit.profit, o.sales_currency)}</b>（{fmtPct(actualProfit.margin)}）
              </div>
            )}
          </div>
        </Card>
      </div>
      {sh && (
        <div className="mb-4">
          <ShipmentForm
            orderId={id}
            locked={locked}
            canCost={cost}
            rule={rule ? JSON.parse(JSON.stringify(rule)) : null}
            salesCurrency={o.sales_currency}
            quotedSales={String(o.sales_amount)}
            estCost={cost && o.est_cost ? String(o.est_cost) : null}
            estCostCurrency={cost ? o.est_cost_currency : null}
            estCostRate={cost && o.est_cost_rate ? String(o.est_cost_rate) : null}
            rates={{ TWD: '1', CNY: settings.default_rates.CNY, USD: settings.default_rates.USD }}
            initial={{
              expected_ship_date: s(sh.expected_ship_date), actual_ship_date: s(sh.actual_ship_date), expected_arrival_date: s(sh.expected_arrival_date),
              actual_arrival_date: s(sh.actual_arrival_date), pre_shipment_notes: s(sh.pre_shipment_notes), import_confirmation: s(sh.import_confirmation),
              customs_status: s(sh.customs_status), tracking_no: s(sh.tracking_no),
              cost_currency: cost ? sh.cost_currency : 'TWD', cost_rate: cost ? n(sh.cost_rate) : '1',
              actual_freight: cost ? n(sh.actual_freight) : '', extra_cost: cost && Number(sh.extra_cost) ? n(sh.extra_cost) : '', extra_cost_note: cost ? s(sh.extra_cost_note) : '',
              sales_rate: n(sh.sales_rate), actual_sales_amount: n(sh.actual_sales_amount), notes: s(sh.notes),
              items: items.length ? rowsFrom(items) : rowsFrom(estItems),
            }}
          />
        </div>
      )}
      <div className="mb-4"><AttachmentsCard title="出貨文件與附件" refCol="order_id" id={id} category="document" sub="提單、報關文件、簽收單、貨物明細表（出貨電子檔）等"
        also={{ refCol: 'inquiry_id', id: o.inquiry_id, category: 'document', label: '報價時傳的貨物明細表' }} /></div>
      <AuditTrail cost={cost} entity={['order', 'shipment', 'receivable', 'payable']} ids={[id, sh?.id, ar?.id, ap?.id].filter(Boolean) as string[]} />
    </>
  );
}
