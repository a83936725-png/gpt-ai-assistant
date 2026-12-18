import 'server-only';
import { revalidatePath } from 'next/cache';
import { UserError, type ActionResult } from './errors';
import { isUniqueViolation } from './db';

/** 包裝 Server Action：成功→重新整理所有頁面資料；使用者錯誤→回傳訊息；其他錯誤→記錄並回傳通用訊息。 */
export async function act<T>(fn: () => Promise<T>, opts: { message?: string } = {}): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    revalidatePath('/', 'layout');
    return { ok: true, data, message: opts.message };
  } catch (err) {
    if (err instanceof UserError) return { ok: false, error: err.message };
    if (isUniqueViolation(err)) return { ok: false, error: '資料重複（名稱或編號已存在），請確認後再試' };
    const e = err as { message?: string; code?: string };
    if (e?.code === '23503') return { ok: false, error: '這筆資料仍被其他資料使用，無法執行' };
    if (/不可修改或刪除/.test(e?.message || '')) return { ok: false, error: e.message! };
    console.error('[action]', err);
    return { ok: false, error: '系統發生錯誤，請稍後再試（已記錄）' };
  }
}
