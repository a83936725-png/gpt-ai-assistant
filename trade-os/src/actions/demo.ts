'use server';

/**
 * 示範資料：管理者按一下放入幾筆範例（快速報價表的范范／小小價格、貨物照片），看完按一下清除。內容在 lib/domain/demo.ts
 * - 編號用「示範-01」開頭、客戶名稱加「（示範）」，一看就知道不是真的資料，也不會用掉正式的詢價編號
 * - 清除只動示範資料：已經做成報價單的改成放進資源回收筒；已經轉成交的不能一鍵清除
 */
import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { actionUser } from '@/lib/auth';
import { UserError } from '@/lib/errors';
import { getSettings } from '@/lib/settings';
import { clearDemoRows, seedDemo } from '@/lib/domain/demo';
import { removeStoredFiles } from '@/lib/storage';
import { demoCount } from '@/lib/queries/demo';

export async function loadDemoData() {
  return act(async () => {
    const user = await actionUser({ admin: true });
    const settings = await getSettings();
    if (await demoCount()) throw new UserError('示範資料已經放好了；要重放請先按「清除示範資料」');
    const count = await tx((t) => seedDemo(t, user, settings));
    return { count };
  }, { message: '已放入示範資料' });
}

export async function clearDemoData() {
  return act(async () => {
    const user = await actionUser({ admin: true });
    const files = await tx((t) => clearDemoRows(t, user));
    await removeStoredFiles(files);
  }, { message: '已清除示範資料' });
}
