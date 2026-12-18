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
