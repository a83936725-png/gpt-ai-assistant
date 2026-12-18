import 'server-only';
import { db } from '../db';

/** 示範資料的記號：詢價編號「示範-01」開頭、客戶名稱前面加「（示範）」 */
export const DEMO_NO_PREFIX = '示範-';
export const DEMO_CUSTOMER_PREFIX = '（示範）';

/** 目前有幾筆示範資料 */
export async function demoCount() {
  const r = await db.one<{ n: number }>('select count(*)::int as n from inquiries where inquiry_no like $1 and deleted_at is null', [`${DEMO_NO_PREFIX}%`]);
  return r?.n ?? 0;
}

/** 示範資料筆數，和它們在哪個月份（快速報價表預設只看本月，跨月後要帶月份才看得到） */
export async function demoSummary() {
  const r = await db.one<{ n: number; month: string | null }>(
    `select count(*)::int as n, to_char(max(inquiry_date), 'YYYY-MM') as month
       from inquiries where inquiry_no like $1 and deleted_at is null`,
    [`${DEMO_NO_PREFIX}%`],
  );
  return { n: r?.n ?? 0, month: r?.month ?? null };
}
