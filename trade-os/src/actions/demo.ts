'use server';

/**
 * 示範資料：管理者按一下放入幾筆範例（快速報價表的范范／小小價格、貨物照片），看完按一下清除。內容在 lib/domain/demo.ts
 * - 編號用「示範-01」開頭、客戶名稱加「（示範）」，一看就知道不是真的資料，也不會用掉正式的詢價編號
 * - 清除只動示範資料：已經做成報價單的改成放進資源回收筒；已經轉成交的不能一鍵清除
 */
import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser } from '@/lib/auth';
import { UserError } from '@/lib/errors';
import { getSettings } from '@/lib/settings';
import { seedDemo } from '@/lib/domain/demo';
import { removeStoredFiles } from '@/lib/storage';
import { DEMO_CUSTOMER_PREFIX, DEMO_NO_PREFIX, demoCount } from '@/lib/queries/demo';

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
    const files = await tx(async (t) => {
      const inqs = await t.q<{ id: string; inquiry_no: string }>(`select id, inquiry_no from inquiries where inquiry_no like '${DEMO_NO_PREFIX}%' for update`);
      if (!inqs.length) throw new UserError('目前沒有示範資料');
      const ids = inqs.map((r) => r.id);
      const orders = await t.q<{ order_no: string }>('select order_no from orders where inquiry_id = any($1)', [ids]);
      if (orders.length) throw new UserError(`示範資料已經轉成交（${orders.map((o) => o.order_no).join('、')}），不能一鍵清除，請到成交案件處理`);
      // 做過報價單的示範資料：報價單版本不能刪，改放進資源回收筒
      const quoted = (await t.q<{ inquiry_id: string }>('select distinct inquiry_id from quotations where inquiry_id = any($1)', [ids])).map((r) => r.inquiry_id);
      const hard = ids.filter((id) => !quoted.includes(id));
      if (quoted.length) {
        await t.q('update quotations set deleted_at = coalesce(deleted_at, now()) where inquiry_id = any($1)', [quoted]);
        await t.q('update inquiries set deleted_at = coalesce(deleted_at, now()) where id = any($1)', [quoted]);
      }
      let removed: { storage: string; storage_path: string | null; thumb_path: string | null }[] = [];
      if (hard.length) {
        removed = await t.q(
          `delete from cargo_attachments where inquiry_id = any($1) or supplier_quote_id in (select id from supplier_quotes where inquiry_id = any($1))
           returning storage, storage_path, thumb_path`,
          [hard],
        );
        await t.q('delete from supplier_quotes where inquiry_id = any($1)', [hard]);
        await t.q('delete from inquiries where id = any($1)', [hard]); // 貨物明細會一起刪除
      }
      // 沒有其他資料用到的示範客戶一併刪除
      await t.q(
        `delete from customers c where c.name like '${DEMO_CUSTOMER_PREFIX}%'
           and not exists (select 1 from inquiries i where i.customer_id = c.id)
           and not exists (select 1 from quotations q where q.customer_id = c.id)
           and not exists (select 1 from orders o where o.customer_id = c.id)
           and not exists (select 1 from receivables r where r.customer_id = c.id)`,
      );
      await audit(t, user, {
        action: 'delete', entity: 'demo',
        summary: `清除示範資料：${hard.length} 筆刪除${quoted.length ? `、${quoted.length} 筆做過報價單的移到資源回收筒` : ''}`,
      });
      return removed;
    });
    await removeStoredFiles(files);
  }, { message: '已清除示範資料' });
}
