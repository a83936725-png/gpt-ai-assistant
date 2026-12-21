import { db } from '@/lib/db';
import {
  AUDIT_ACTIONS, BILLING_CYCLES, DIRECTIONS, INQUIRY_STATUS, QUOTATION_STATUS, RECONCILE_STATUS, RECURRENCE, ROLES, SETTLEMENT_BASIS, SOURCES,
} from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { Card, CardHeader, Empty } from './ui';

const FIELD: Record<string, string> = {
  name: '名稱', amount: '金額', status: '狀態', unit_price: '單價', charge_qty: '計費數量', notes: '備註', due_date: '付款期限',
  billed_date: '請款日期', planned_bill_date: '預計請款日', actual_freight: '實際運費', extra_cost: '額外成本', extra_cost_note: '額外成本說明',
  actual_sales_amount: '實際銷售金額', sales_rate: '銷售匯率', cost_currency: '成本幣別', cost_rate: '成本匯率',
  actual_ship_date: '實際出貨日', actual_arrival_date: '實際到貨日', expected_ship_date: '預計出貨日', expected_arrival_date: '預計到貨日',
  tracking_no: '物流單號', customs_status: '報關進度', import_confirmation: '進口確認', pre_shipment_notes: '出貨前置作業',
  payment_terms_days: '付款期限天數', billing_cycle: '請款週期', billing_day: '月結請款日', cutoff_day: '結帳截止日', settlement_basis: '結帳依據',
  contact_name: '聯絡人', phone: '電話', email: 'Email', line_id: 'LINE', address: '地址', tax_id: '統一編號',
  currency: '幣別', exchange_rate: '匯率', supplier_stated_amount: '廠商對帳金額', reconcile_status: '對帳狀態',
  estimated_total: '預估總成本', inquiry_date: '詢價日期', customer_id: '客戶', customer_contact: '客戶聯絡人', product_name: '品名',
  source: '詢價來源', direction: '進出口', transport_mode: '運輸方式', origin: '起運地', destination: '目的地',
  title: '標題', event_type: '類型', event_date: '日期', event_time: '時間', recurrence: '重複', recurrence_until: '重複到', remind_days: '提醒',
  volumetric_method: '材積算法', volumetric_divisor: '材積除數', cbm_factor: 'CBM 換算重量', chargeable_basis: '計費依據',
  min_chargeable_weight: '最低計費重量', min_charge_amount: '最低計費金額', is_confirmed: '已確認', is_active: '啟用',
  role: '角色', can_view_cost: '成本權限', display_name: '姓名',
};

const VALUE: Record<string, Record<string, string>> = {
  status: {
    ...Object.fromEntries(Object.entries(INQUIRY_STATUS).map(([k, v]) => [k, v.label])),
    ...Object.fromEntries(Object.entries(QUOTATION_STATUS).filter(([k]) => !(k in INQUIRY_STATUS)).map(([k, v]) => [k, v.label])),
  },
  reconcile_status: Object.fromEntries(Object.entries(RECONCILE_STATUS).map(([k, v]) => [k, v.label])),
  source: SOURCES, direction: DIRECTIONS, billing_cycle: BILLING_CYCLES, recurrence: RECURRENCE, role: ROLES, settlement_basis: SETTLEMENT_BASIS,
};

function short(k: string, v: unknown) {
  if (v === null || v === undefined) return '空白';
  if (typeof v === 'boolean') return v ? '是' : '否';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  const mapped = VALUE[k]?.[s] ?? s;
  return mapped.length > 60 ? `${mapped.slice(0, 60)}…` : mapped;
}

/** 只有「可以看成本」的人才看得到的紀錄種類與欄位（實際運費、額外成本、應付、廠商成本…） */
const COST_ENTITIES = ['payable', 'supplier_quote', 'settlement', 'supplier_payment'];
const COST_FIELDS = new Set([
  'actual_freight', 'extra_cost', 'extra_cost_note', 'cost_currency', 'cost_rate', 'estimated_total', 'supplier_stated_amount',
  'est_cost', 'est_cost_currency', 'est_cost_rate', 'supplier_quote_id', 'selected_supplier_quote_id', 'cost_snapshot', 'profit', 'margin',
]);

/** 修改紀錄（誰、什麼時候、改了什麼）。cost = 這個人能不能看成本；不能看的話，成本相關的紀錄和欄位都不送到畫面上 */
export async function AuditTrail({ entity, ids, cost, title = '修改紀錄' }: { entity: string | string[]; ids: string[]; cost: boolean; title?: string }) {
  const entities = (Array.isArray(entity) ? entity : [entity]).filter((e) => cost || !COST_ENTITIES.includes(e));
  const raw = entities.length ? await db.q<any>(
    `select * from audit_logs where entity_type = any($1) and entity_id = any($2) order by created_at desc, id desc limit 100`,
    [entities, ids],
  ) : [];
  const strip = (o: any) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !COST_FIELDS.has(k))) : o);
  const rows = cost ? raw : raw.map((r) => ({ ...r, before: strip(r.before), after: strip(r.after) }));
  return (
    <Card>
      <CardHeader title={title} sub="所有修改都會保留，不能刪除" />
      {rows.length ? (
        <ul className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => {
            const after = r.after && typeof r.after === 'object' && r.before && Object.keys(r.after).length ? r.after : null;
            return (
              <li key={r.id} className="px-4 py-2">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-xs text-slate-400">{fmtDateTime(r.created_at)}</span>
                  <span className="font-medium">{r.user_name ?? '系統'}</span>
                  <span className="text-slate-500">{AUDIT_ACTIONS[r.action] ?? r.action}</span>
                  <span className="text-slate-700">{r.summary}</span>
                </div>
                {after && (
                  <div className="mt-0.5 text-xs text-slate-500">
                    {Object.keys(after).slice(0, 8).map((k) => (
                      <span key={k} className="mr-3">{FIELD[k] ?? k}：{short(k, r.before?.[k])} → <span className="text-slate-700">{short(k, after[k])}</span></span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : <Empty>尚無紀錄</Empty>}
    </Card>
  );
}
