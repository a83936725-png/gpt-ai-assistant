import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewCost, requireUser } from '@/lib/auth';
import { D } from '@/lib/calc';
import { db } from '@/lib/db';
import {
  CHARGEABLE_BASIS, DIRECTIONS, INQUIRY_STATUS, PAY_STATUS, PRICING_METHODS, PRICING_UNITS, SETTLEMENT_BASIS, SETTLEMENT_STATUS, VOLUMETRIC_METHODS,
} from '@/lib/constants';
import { fmtMoney, fmtNum } from '@/lib/format';
import { getSettings } from '@/lib/settings';
import { SETTLEMENT_PAID_JOIN, settlementPayStatusSql } from '@/lib/domain/accounting';
import { isUuid } from '@/lib/validate';
import { softDelete } from '@/actions/master';
import {
  Alert, Badge, Card, CardHeader, DL, Empty, LinkButton, PageHeader, Stat, StatusBadge, TableWrap,
} from '@/components/ui';
import { ActionButton } from '@/components/client';
import { AuditTrail } from '@/components/audit-trail';

export const metadata = { title: '廠商資料' };

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const s = await db.one<any>('select * from suppliers where id = $1', [id]);
  if (!s) notFound();
  const cost = canViewCost(user);
  const settings = await getSettings();
  const [rules, quotes, orders, settlements, unsettled] = cost ? await Promise.all([
    db.q<any>('select * from charge_rules where supplier_id = $1 and deleted_at is null order by transport_mode, name', [id]),
    db.q<any>(
      `select q.*, i.inquiry_no, i.product_name, i.transport_mode, i.direction, i.origin, i.destination, c.name as customer_name
         from supplier_quotes q join inquiries i on i.id = q.inquiry_id join customers c on c.id = i.customer_id
        where q.supplier_id = $1 and q.deleted_at is null and i.deleted_at is null
        order by q.quote_date desc, q.created_at desc limit 200`, [id]),
    db.q<any>(
      `select o.*, i.product_name, i.status, c.name as customer_name, sh.actual_ship_date, p.amount as payable_amount, p.currency as payable_currency
         from orders o join inquiries i on i.id = o.inquiry_id join customers c on c.id = o.customer_id
         left join shipments sh on sh.order_id = o.id left join payables p on p.order_id = o.id
        where o.supplier_id = $1 and o.deleted_at is null order by o.confirmed_date desc limit 200`, [id]),
    db.q<any>(
      `select s.*, coalesce(sp.paid, 0) as paid, ${settlementPayStatusSql} as pay_status
         from settlements s ${SETTLEMENT_PAID_JOIN} where s.supplier_id = $1 and s.deleted_at is null order by s.period desc, s.currency`, [id]),
    db.q<any>(
      `select p.currency, count(*)::int as n, sum(p.amount) as amount from payables p
        where p.supplier_id = $1 and p.deleted_at is null and not exists (select 1 from settlement_items si where si.payable_id = p.id)
        group by p.currency`, [id]),
  ]) : [[], [], [], [], []];

  // 已鎖定（已結帳）但還沒付清的，依幣別分開加總（草稿還沒結帳，不算）
  const owed = Object.values(settlements.filter((x: any) => x.status === 'locked' && x.pay_status !== 'paid')
    .reduce((m: Record<string, { currency: string; v: ReturnType<typeof D> }>, x: any) => {
      m[x.currency] = { currency: x.currency, v: (m[x.currency]?.v ?? D(0)).add(D(x.total_amount).sub(D(x.paid))) };
      return m;
    }, {}));
  return (
    <>
      <PageHeader
        title={<>{s.name} {s.is_core && <Badge tone="teal">固定廠商</Badge>}</>}
        sub={s.deleted_at ? <span className="text-red-600">此廠商已刪除</span> : s.contact_name}
        back={{ href: '/suppliers', label: '廠商管理' }}
        actions={cost && !s.deleted_at && (
          <>
            <LinkButton href={`/settlements?supplier=${id}`} variant="teal">每月結帳明細</LinkButton>
            <LinkButton href={`/suppliers/${id}/edit`} variant="secondary">編輯</LinkButton>
            <ActionButton variant="dangerOutline" confirm={`確定刪除廠商「${s.name}」？`} action={softDelete.bind(null, 'supplier', id)}>刪除</ActionButton>
          </>
        )}
      />
      {cost && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="歷史詢價成本" value={new Set(quotes.map((q: any) => q.inquiry_id)).size} sub="件詢價" />
          <Stat label="成交案件" value={orders.length} />
          <Stat label="待結帳金額（尚未進結帳單）" tone="amber" value={unsettled.map((u: any) => fmtMoney(u.amount, u.currency)).join(' / ') || '0'} sub={`${unsettled.reduce((a: number, u: any) => a + u.n, 0)} 筆`} />
          <Stat label="待付款金額（已結帳未付）" tone="red" value={owed.map((x) => fmtMoney(x.v.toFixed(2), x.currency)).join(' / ') || '0'} href={`/settlements?supplier=${id}`} />
        </div>
      )}
      <Card className="mb-4">
        <CardHeader title="基本資料" />
        <div className="p-4">
          <DL items={[
            ['聯絡人', s.contact_name], ['聯絡方式', <span key="c" className="whitespace-pre-line">{s.contact_info ?? '—'}</span>],
            ['運輸服務', s.services.join('、') || '—'], ['進出口類型', s.trade_types.map((t: string) => DIRECTIONS[t]).join('、') || '—'],
            ['計價方式', s.pricing_methods.map((m: string) => PRICING_METHODS[m]).join('、') || '—'], ['預設幣別', s.default_currency],
            ['計價說明', s.pricing_note], ['材積公式說明', s.volumetric_note],
            ...(cost ? [['最低計費金額', s.min_charge_amount ? fmtMoney(s.min_charge_amount, s.default_currency) : '—'] as [string, string]] : []),
            ['結帳截止日', s.settlement_cutoff_day ? `每月 ${s.settlement_cutoff_day} 日` : `系統設定（${settings.settlement.cutoff_day ? `每月 ${settings.settlement.cutoff_day} 日` : '整個月份'}）`],
            ['結帳依據', SETTLEMENT_BASIS[s.settlement_basis ?? settings.settlement.basis]], ['付款期限', `結帳後 ${s.payment_terms_days} 天`],
            ['備註', s.notes],
          ]} />
        </div>
      </Card>
      {!cost && <Alert>您沒有檢視成本的權限，因此不顯示成本、結帳與付款資料。</Alert>}
      {cost && (
        <>
          <Card className="mb-4">
            <CardHeader title="計費規則（材積重量、計費重量、進位）" actions={<LinkButton size="sm" variant="secondary" href={`/settings/rules?supplier=${id}`}>管理規則</LinkButton>} />
            {rules.length ? (
              <TableWrap>
                <table className="tbl">
                  <thead><tr><th>規則</th><th>運輸方式</th><th>材積重量</th><th>計費重量</th><th>重量進位</th><th>最低計費</th><th>狀態</th></tr></thead>
                  <tbody>{rules.map((r: any) => (
                    <tr key={r.id}>
                      <td>{r.name}</td><td>{r.transport_mode ?? '全部'}</td>
                      <td>{VOLUMETRIC_METHODS[r.volumetric_method]}{r.volumetric_method === 'divisor' ? `（÷${fmtNum(r.volumetric_divisor, 0)}）` : r.volumetric_method === 'cbm_factor' ? `（×${fmtNum(r.cbm_factor, 0)}）` : ''}</td>
                      <td>{CHARGEABLE_BASIS[r.chargeable_basis]}</td>
                      <td>{r.weight_round_mode === 'none' ? '不進位' : `${fmtNum(r.weight_round_step, 3, true)} KG`}</td>
                      <td>{r.min_chargeable_weight ? `${fmtNum(r.min_chargeable_weight, 3, true)} KG` : '—'}</td>
                      <td>{r.is_confirmed ? <Badge tone="green">已確認</Badge> : <Badge tone="amber">待確認</Badge>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </TableWrap>
            ) : <Empty>這家廠商還沒有專屬計費規則，目前使用系統預設規則</Empty>}
          </Card>

          <Card className="mb-4">
            <CardHeader title="歷史詢價成本" sub="每次修改都另存新版本；灰色為已被新版本取代的舊成本" />
            <TableWrap>
              <table className="tbl">
                <thead><tr><th>日期</th><th>詢價</th><th>客戶</th><th>品名</th><th>運輸</th><th>計價</th><th className="num">單價</th><th className="num">計費數量</th><th className="num">預估總成本</th><th className="num">實際總成本</th></tr></thead>
                <tbody>{quotes.map((q: any) => (
                  <tr key={q.id} className={q.superseded_at ? 'text-slate-400' : ''}>
                    <td>{q.quote_date}</td>
                    <td><Link className="link" href={`/inquiries/${q.inquiry_id}`}>{q.inquiry_no}</Link>{q.revision > 1 && <span className="ml-1 text-xs">v{q.revision}</span>}</td>
                    <td>{q.customer_name}</td><td>{q.product_name}</td><td>{DIRECTIONS[q.direction]}・{q.transport_mode}</td>
                    <td>{PRICING_METHODS[q.pricing_method]}</td>
                    <td className="num">{fmtNum(q.unit_price, 2)}</td><td className="num">{fmtNum(q.charge_qty, 3, true)} {PRICING_UNITS[q.pricing_method]}</td>
                    <td className="num">{fmtMoney(q.estimated_total, q.currency)}</td><td className="num">{q.actual_total ? fmtMoney(q.actual_total, q.currency) : '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
              {!quotes.length && <Empty />}
            </TableWrap>
          </Card>

          <Card className="mb-4">
            <CardHeader title="歷史成交案件" />
            <TableWrap>
              <table className="tbl">
                <thead><tr><th>訂單</th><th>客戶</th><th>品名</th><th>成交日</th><th>出貨日</th><th className="num">應付金額</th><th>狀態</th></tr></thead>
                <tbody>{orders.map((o: any) => (
                  <tr key={o.id}>
                    <td><Link className="link" href={`/orders/${o.id}`}>{o.order_no}</Link></td><td>{o.customer_name}</td><td>{o.product_name}</td>
                    <td>{o.confirmed_date}</td><td>{o.actual_ship_date ?? '—'}</td>
                    <td className="num">{o.payable_amount ? fmtMoney(o.payable_amount, o.payable_currency) : '—'}</td>
                    <td><StatusBadge map={INQUIRY_STATUS} value={o.status} /></td>
                  </tr>
                ))}</tbody>
              </table>
              {!orders.length && <Empty />}
            </TableWrap>
          </Card>

          <Card className="mb-4">
            <CardHeader title="每月結帳明細" actions={<LinkButton size="sm" href={`/settlements?supplier=${id}`}>產生／查看結帳單</LinkButton>} />
            <TableWrap>
              <table className="tbl">
                <thead><tr><th>月份</th><th>結帳單</th><th>期間</th><th className="num">總金額</th><th className="num">已付款</th><th>付款</th><th>狀態</th></tr></thead>
                <tbody>{settlements.map((x: any) => (
                  <tr key={x.id}>
                    <td>{x.period}</td><td><Link className="link" href={`/settlements/${x.id}`}>{x.settlement_no}</Link></td>
                    <td>{x.period_start} ～ {x.period_end}</td>
                    <td className="num">{fmtMoney(x.total_amount, x.currency)}</td><td className="num">{fmtNum(x.paid, 2)}</td>
                    <td><StatusBadge map={PAY_STATUS} value={x.pay_status} /></td><td><StatusBadge map={SETTLEMENT_STATUS} value={x.status} /></td>
                  </tr>
                ))}</tbody>
              </table>
              {!settlements.length && <Empty />}
            </TableWrap>
          </Card>
          <AuditTrail entity="supplier" ids={[id]} cost={cost} />
        </>
      )}
    </>
  );
}
