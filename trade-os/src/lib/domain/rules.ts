import 'server-only';
import type { Db } from '../db';
import type { ChargeRule } from '../calc';

export type RuleRow = ChargeRule & { id: string; name: string; supplier_id: string | null; transport_mode: string | null; notes: string | null };

/**
 * 找適用的計費規則：廠商＋運輸方式 > 廠商通用 > 運輸方式預設 > 任何預設。
 * 每家廠商可以有自己的材積公式，不寫死在程式裡。
 */
export async function resolveRule(t: Db, supplierId: string | null, transportMode: string): Promise<RuleRow | null> {
  return t.one<RuleRow>(
    `select * from charge_rules
      where deleted_at is null
        and (supplier_id = $1 or supplier_id is null)
        and (transport_mode = $2 or transport_mode is null)
      order by (supplier_id is not null) desc, (transport_mode is not null) desc, is_default desc, created_at
      limit 1`,
    [supplierId, transportMode],
  );
}

export async function listRules(t: Db): Promise<RuleRow[]> {
  return t.q<RuleRow>(
    `select r.*, s.name as supplier_name from charge_rules r left join suppliers s on s.id = r.supplier_id
      where r.deleted_at is null order by s.sort_order nulls first, s.name nulls first, r.transport_mode, r.name`,
  );
}
