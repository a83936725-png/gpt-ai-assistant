import { requireCostPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { CHARGEABLE_BASIS, ROUND_MODES, VOLUMETRIC_METHODS } from '@/lib/constants';
import { D } from '@/lib/calc';
import { getSettings } from '@/lib/settings';
import { listRules } from '@/lib/domain/rules';
import { isUuid } from '@/lib/validate';
import { softDelete } from '@/actions/master';
import { Alert, Badge, Card, Empty, PageHeader, QuickTabs, TableWrap } from '@/components/ui';
import { ActionButton } from '@/components/client';
import { ChargeRuleButton, type RuleValue } from '@/components/settings-client';

export const metadata = { title: '計費規則' };

const s = (v: unknown) => (v === null || v === undefined ? '' : D(v as string).toString());

export default async function RulesPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireCostPage();
  const sp = await searchParams;
  const [rules, suppliers, settings] = await Promise.all([
    listRules(db),
    db.q<any>('select id, name from suppliers where deleted_at is null order by is_core desc, sort_order, name'),
    getSettings(),
  ]);
  const supplier = isUuid(sp.supplier) ? sp.supplier : undefined;
  const list = supplier ? rules.filter((r) => r.supplier_id === supplier || !r.supplier_id) : rules;
  const supOpts: [string, string][] = suppliers.map((x) => [x.id, x.name]);
  const blank: RuleValue = {
    name: '', supplier_id: supplier ?? '', transport_mode: '', volumetric_method: 'divisor', volumetric_divisor: '6000', cbm_factor: '', chargeable_basis: 'max',
    weight_round_step: '0.5', weight_round_mode: 'up', min_chargeable_weight: '', cbm_round_step: '', cbm_round_mode: 'none', min_chargeable_cbm: '',
    min_charge_amount: '', is_default: false, is_confirmed: false, notes: '',
  };
  return (
    <>
      <PageHeader
        title="計費規則"
        back={{ href: '/settings', label: '系統設定' }}
        sub="每家廠商、每種運輸方式可以有不同的材積公式與進位方式，系統計算時會自動套用最符合的規則：廠商＋運輸方式 > 廠商通用 > 運輸方式預設 > 通用預設"
        actions={<ChargeRuleButton id={null} label="＋ 新增規則" initial={blank} suppliers={supOpts} modes={settings.transport_modes} />}
      />
      {rules.some((r: any) => !r.is_confirmed) && <Alert className="mb-3">標示「待確認」的規則是系統先預設的數值，請和范范、小小確認實際算法後修改並標示「已確認」。</Alert>}
      <QuickTabs param="supplier" value={supplier} params={sp} label="廠商" options={supOpts} />
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>規則名稱</th><th>廠商</th><th>運輸方式</th><th>材積重量</th><th>計費重量</th><th>重量進位</th><th>最低計費</th><th>材積進位</th><th>狀態</th><th /></tr></thead>
            <tbody>{list.map((r: any) => (
              <tr key={r.id}>
                <td className="font-medium">{r.name}{r.notes && <div className="text-xs text-slate-500">{r.notes}</div>}</td>
                <td>{r.supplier_name ?? '所有廠商'}</td>
                <td>{r.transport_mode ?? '全部'}</td>
                <td className="text-xs">{r.volumetric_method === 'divisor' ? `長×寬×高 ÷ ${s(r.volumetric_divisor)}` : r.volumetric_method === 'cbm_factor' ? `CBM × ${s(r.cbm_factor)}` : VOLUMETRIC_METHODS.none}</td>
                <td className="text-xs">{CHARGEABLE_BASIS[r.chargeable_basis]}</td>
                <td className="text-xs">{r.weight_round_step ? `每 ${s(r.weight_round_step)} KG ${ROUND_MODES[r.weight_round_mode]}` : '不進位'}</td>
                <td className="text-xs">{[r.min_chargeable_weight && `${s(r.min_chargeable_weight)} KG`, r.min_chargeable_cbm && `${s(r.min_chargeable_cbm)} CBM`, r.min_charge_amount && `金額 ${s(r.min_charge_amount)}`].filter(Boolean).join('、') || '—'}</td>
                <td className="text-xs">{r.cbm_round_step ? `每 ${s(r.cbm_round_step)} CBM ${ROUND_MODES[r.cbm_round_mode]}` : '不進位'}</td>
                <td>{r.is_default && <Badge tone="blue" className="mr-1">預設</Badge>}{r.is_confirmed ? <Badge tone="green">已確認</Badge> : <Badge tone="amber">待確認</Badge>}</td>
                <td className="whitespace-nowrap">
                  <span className="inline-flex gap-1">
                    <ChargeRuleButton id={r.id} label="編輯" suppliers={supOpts} modes={settings.transport_modes} initial={{
                      name: r.name, supplier_id: r.supplier_id ?? '', transport_mode: r.transport_mode ?? '', volumetric_method: r.volumetric_method, volumetric_divisor: s(r.volumetric_divisor),
                      cbm_factor: s(r.cbm_factor), chargeable_basis: r.chargeable_basis, weight_round_step: s(r.weight_round_step), weight_round_mode: r.weight_round_mode,
                      min_chargeable_weight: s(r.min_chargeable_weight), cbm_round_step: s(r.cbm_round_step), cbm_round_mode: r.cbm_round_mode, min_chargeable_cbm: s(r.min_chargeable_cbm),
                      min_charge_amount: s(r.min_charge_amount), is_default: r.is_default, is_confirmed: r.is_confirmed, notes: r.notes ?? '',
                    }} />
                    <ActionButton variant="ghost" className="text-red-600" confirm={`刪除規則「${r.name}」？（可在資源回收筒復原）`} action={softDelete.bind(null, 'charge_rule', r.id)}>刪除</ActionButton>
                  </span>
                </td>
              </tr>
            ))}</tbody>
          </table>
          {!list.length && <Empty>沒有規則</Empty>}
        </TableWrap>
      </Card>
    </>
  );
}
