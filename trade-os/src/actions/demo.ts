'use server';

/**
 * 示範資料：管理者按一下放入幾筆範例（快速報價表的范范／小小價格、貨物照片），看完按一下清除。
 * - 編號用「示範-01」開頭、客戶名稱加「（示範）」，一看就知道不是真的資料，也不會用掉正式的詢價編號
 * - 清除只動示範資料：已經做成報價單的改成放進資源回收筒；已經轉成交的不能一鍵清除
 */
import { tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import { actionUser } from '@/lib/auth';
import { UserError } from '@/lib/errors';
import { addDays, currentMonth, monthStart, today } from '@/lib/dates';
import { getSettings } from '@/lib/settings';
import { writeSupplierQuote } from '@/lib/domain/costs';
import { removeStoredFiles, saveFile } from '@/lib/storage';
import { DEMO_PHOTOS } from '@/lib/demo-photos';
import { DEMO_CUSTOMER_PREFIX, DEMO_NO_PREFIX, demoCount } from '@/lib/queries/demo';

const NOTE = '示範資料：看完可以在快速報價表上方按「清除示範資料」，一鍵清掉';

type Price = [amount: string, currency: 'TWD' | 'CNY' | 'USD'] | null;
interface DemoRow {
  customer: string; product: string; direction: 'import' | 'export'; ago: number; pickup: number | null; eta: number | null;
  kg: string; cbm: string; pieces: number | null; prices: [Price, Price]; sell: string; photo?: keyof typeof DEMO_PHOTOS;
}

const ROWS: DemoRow[] = [
  { customer: '大成五金', product: '五金零件', direction: 'import', ago: 3, pickup: 1, eta: 6, kg: '350', cbm: '2.3', pieces: 12, prices: [['1400', 'TWD'], ['1450', 'TWD']], sell: '2500', photo: 'hardware' },
  { customer: '新光貿易', product: '布料', direction: 'export', ago: 2, pickup: 2, eta: 9, kg: '520', cbm: '3.1', pieces: null, prices: [['300', 'CNY'], ['1380', 'TWD']], sell: '2000', photo: 'fabric' },
  { customer: '新光貿易', product: '機械配件', direction: 'import', ago: 1, pickup: 3, eta: 8, kg: '200', cbm: '1.2', pieces: 4, prices: [['45', 'USD'], ['1500', 'TWD']], sell: '2300' },
  { customer: '大成五金', product: '塑膠外殼', direction: 'import', ago: 1, pickup: null, eta: null, kg: '80', cbm: '0.6', pieces: null, prices: [null, null], sell: '900' },
  { customer: '大成五金', product: '電子零件', direction: 'import', ago: 0, pickup: 0, eta: 3, kg: '120', cbm: '0.8', pieces: 5, prices: [null, ['800', 'TWD']], sell: '1300', photo: 'electronics' },
];

export async function loadDemoData() {
  return act(async () => {
    const user = await actionUser({ admin: true });
    const settings = await getSettings();
    if (await demoCount()) throw new UserError('示範資料已經放好了；要重放請先按「清除示範資料」');
    const rate = { TWD: '1', CNY: settings.default_rates.CNY || '4.5', USD: settings.default_rates.USD || '32' };
    const mode = settings.transport_modes[0] ?? '海運';
    const d0 = today();
    const first = monthStart(currentMonth());
    // 詢價日期都放在這個月，打開快速報價表就看得到
    const day = (ago: number) => { const x = addDays(d0, -ago); return x < first ? first : x; };

    const created = await tx(async (t) => {
      const suppliers = await t.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name limit 2');
      const used = await t.one<{ n: number }>(`select count(*)::int as n from inquiries where inquiry_no like '${DEMO_NO_PREFIX}%'`);
      let seq = used?.n ?? 0;
      const customerIds: Record<string, string> = {};
      for (const name of [...new Set(ROWS.map((r) => r.customer))]) {
        const full = `${DEMO_CUSTOMER_PREFIX}${name}`;
        const found = await t.one<{ id: string }>('select id from customers where lower(name) = lower($1) and deleted_at is null', [full]);
        customerIds[name] = found?.id ?? (await t.one<{ id: string }>(
          'insert into customers (name, notes, created_by, updated_by) values ($1, $2, $3, $3) returning id', [full, NOTE, user.id],
        ))!.id;
      }
      let photos = 0;
      for (const r of ROWS) {
        seq += 1;
        const no = `${DEMO_NO_PREFIX}${String(seq).padStart(2, '0')}`;
        const inquiryDate = day(r.ago);
        const inq = await t.one<{ id: string }>(
          `insert into inquiries (inquiry_no, inquiry_date, customer_id, product_name, direction, transport_mode, source, pickup_date, eta_date,
              bulk_pieces, bulk_weight_kg, bulk_cbm, sell_price, sell_currency, notes, created_by, updated_by)
           values ($1, $2, $3, $4, $5, $6, 'line', $7, $8, $9, $10, $11, $12, 'TWD', $13, $14, $14) returning id`,
          [no, inquiryDate, customerIds[r.customer], r.product, r.direction, mode,
            r.pickup === null ? null : addDays(inquiryDate, r.pickup), r.eta === null ? null : addDays(inquiryDate, r.eta),
            r.pieces, r.kg, r.cbm, r.sell, NOTE, user.id],
        );
        for (let i = 0; i < r.prices.length; i += 1) {
          const p = r.prices[i];
          const s = suppliers[i];
          if (!p || !s) continue;
          await writeSupplierQuote(t, user, inq!.id, null, {
            supplier_id: s.id, quote_date: inquiryDate, pricing_method: 'fixed', unit_price: p[0], charge_qty: '1',
            currency: p[1], exchange_rate: rate[p[1]], min_charge_amount: '0', notes: NOTE,
          });
        }
        if (r.photo) {
          const ph = DEMO_PHOTOS[r.photo];
          await saveFile(t, {
            data: Buffer.from(ph.data, 'base64'), thumb: Buffer.from(ph.thumb, 'base64'), fileName: ph.fileName, mime: 'image/jpeg',
            category: 'photo', refs: { inquiry_id: inq!.id }, userId: user.id,
          });
          photos += 1;
        }
      }
      await audit(t, user, { action: 'create', entity: 'demo', summary: `放入示範資料：${ROWS.length} 筆（含 ${photos} 張示範照片）` });
      return ROWS.length;
    });
    return { count: created };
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
