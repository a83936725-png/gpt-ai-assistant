import 'server-only';
/**
 * 示範資料：幾筆範例（快速報價表的范范／小小價格、貨物照片）。
 * - 編號用「示範-01」開頭、客戶名稱加「（示範）」，一看就知道不是真的資料，也不會用掉正式的詢價編號
 * - 正式網站第一次由管理者打開首頁或快速報價表時，會自動放入一次（ensureAutoDemo）；清除後不會再自動放回
 * - 舊版的示範資料（整筆價格、沒有尺寸）會自動換成新版一次（upgradeOldDemo）
 */
import { db, tx, type Db } from '../db';
import type { SessionUser } from '../auth';
import { audit } from '../audit';
import { addDays, currentMonth, monthStart, today } from '../dates';
import { getSettings, type Settings } from '../settings';
import { D } from '../calc';
import { chargeableFor, writeSupplierQuote } from './costs';
import { removeStoredFiles, saveFile } from '../storage';
import { UserError } from '../errors';
import { DEMO_PHOTOS } from '../demo-photos';
import { DEMO_CUSTOMER_PREFIX, DEMO_NO_PREFIX } from '../queries/demo';

/** 要從檔案空間刪掉的照片 */
type StoredRef = { storage: string; storage_path: string | null; thumb_path: string | null };

const NOTE = '示範資料：看完可以在快速報價表上方按「清除示範資料」，一鍵清掉';

/** 價格：一公斤多少錢（per_kg），或整筆（fixed） */
type Price = [amount: string, currency: 'TWD' | 'CNY' | 'USD', method?: 'per_kg' | 'fixed'] | null;
type Dim = { l: number; w: number; h: number; qty: number };
interface DemoRow {
  customer: string; product: string; direction: 'import' | 'export'; mode: string; ago: number; pickup: number | null; eta: number | null;
  kg: string; dims?: Dim[]; cbm?: string; pieces?: number | null; prices: [Price, Price]; sell: string; photo?: keyof typeof DEMO_PHOTOS;
}

const ROWS: DemoRow[] = [
  { customer: '大成五金', product: '五金零件', direction: 'import', mode: '海運', ago: 3, pickup: 1, eta: 6, kg: '350', dims: [{ l: 40, w: 30, h: 30, qty: 12 }],
    prices: [['50', 'TWD'], ['52', 'TWD']], sell: '70', photo: 'hardware' },
  { customer: '新光貿易', product: '布料', direction: 'export', mode: '海快', ago: 2, pickup: 2, eta: 9, kg: '520', dims: [{ l: 60, w: 40, h: 50, qty: 8 }],
    prices: [['10', 'CNY'], ['48', 'TWD']], sell: '65', photo: 'fabric' },
  { customer: '新光貿易', product: '機械配件', direction: 'import', mode: '海運', ago: 1, pickup: 3, eta: 8, kg: '200', cbm: '0.15', pieces: 4,
    prices: [['1.6', 'USD'], ['11000', 'TWD', 'fixed']], sell: '75' },
  { customer: '大成五金', product: '塑膠外殼', direction: 'import', mode: '海運', ago: 1, pickup: null, eta: null, kg: '80', cbm: '0.06', pieces: null, prices: [null, null], sell: '80' },
  { customer: '大成五金', product: '電子零件', direction: 'import', mode: '快遞', ago: 0, pickup: 0, eta: 3, kg: '120', dims: [{ l: 50, w: 40, h: 40, qty: 5 }],
    prices: [null, ['85', 'TWD']], sell: '120', photo: 'electronics' },
];

/** 在交易裡放入示範資料，回傳筆數 */
export async function seedDemo(t: Db, user: SessionUser, settings: Settings, label = '放入示範資料') {
  const rate = { TWD: '1', CNY: settings.default_rates.CNY || '4.5', USD: settings.default_rates.USD || '32' };
  const modeOf = (m: string) => (settings.transport_modes.includes(m) ? m : settings.transport_modes[0] ?? '海運');
  const d0 = today();
  const first = monthStart(currentMonth());
  // 詢價日期都放在這個月，打開快速報價表就看得到
  const day = (ago: number) => { const x = addDays(d0, -ago); return x < first ? first : x; };

  const suppliers = await t.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name limit 2');
  const used = await t.one<{ n: number }>('select count(*)::int as n from inquiries where inquiry_no like $1', [`${DEMO_NO_PREFIX}%`]);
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
    // 有尺寸就用尺寸算材積、件數
    const cbm = r.dims ? r.dims.reduce((a, d) => a.add(D(d.l).mul(d.w).mul(d.h).mul(d.qty).div(1_000_000)), D(0)).toFixed(6) : r.cbm ?? null;
    const pieces = r.dims ? r.dims.reduce((a, d) => a + d.qty, 0) : r.pieces ?? null;
    const inq = await t.one<{ id: string }>(
      `insert into inquiries (inquiry_no, inquiry_date, customer_id, product_name, direction, transport_mode, source, pickup_date, eta_date,
          bulk_pieces, bulk_weight_kg, bulk_cbm, bulk_dims, sell_pricing, sell_unit_price, sell_currency, notes, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, 'line', $7, $8, $9, $10, $11, $12, 'per_kg', $13, 'TWD', $14, $15, $15) returning id`,
      [no, inquiryDate, customerIds[r.customer], r.product, r.direction, modeOf(r.mode),
        r.pickup === null ? null : addDays(inquiryDate, r.pickup), r.eta === null ? null : addDays(inquiryDate, r.eta),
        pieces, r.kg, cbm, r.dims ? JSON.stringify(r.dims) : null, r.sell, NOTE, user.id],
    );
    const ch = await chargeableFor(t, inq!.id, null);
    await t.q('update inquiries set sell_price = $2 where id = $1', [inq!.id, D(r.sell).mul(D(ch.chargeable_weight_kg)).toFixed(2)]);
    for (let i = 0; i < r.prices.length; i += 1) {
      const p = r.prices[i];
      const s = suppliers[i];
      if (!p || !s) continue;
      await writeSupplierQuote(t, user, inq!.id, null, p[2] === 'fixed'
        ? { supplier_id: s.id, quote_date: inquiryDate, pricing_method: 'fixed', unit_price: p[0], charge_qty: '1', currency: p[1], exchange_rate: rate[p[1]], min_charge_amount: '0', notes: NOTE }
        : { supplier_id: s.id, quote_date: inquiryDate, pricing_method: 'per_kg', unit_price: p[0], charge_qty: '0', auto_qty: true, currency: p[1], exchange_rate: rate[p[1]], min_charge_amount: null, notes: NOTE });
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
  await audit(t, user, { action: 'create', entity: 'demo', summary: `${label}：${ROWS.length} 筆（含 ${photos} 張示範照片）` });
  return ROWS.length;
}

/**
 * 清除示範資料（在交易裡）：只動示範資料；做過報價單的改放進資源回收筒；已經轉成交的不能清除。
 * 回傳要從檔案空間刪掉的照片，交易完成後再用 removeStoredFiles 刪。
 */
export async function clearDemoRows(t: Db, user: SessionUser, label = '清除示範資料'): Promise<StoredRef[]> {
  const inqs = await t.q<{ id: string; inquiry_no: string }>('select id, inquiry_no from inquiries where inquiry_no like $1 for update', [`${DEMO_NO_PREFIX}%`]);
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
  let removed: StoredRef[] = [];
  if (hard.length) {
    removed = await t.q<StoredRef>(
      `delete from cargo_attachments where inquiry_id = any($1) or supplier_quote_id in (select id from supplier_quotes where inquiry_id = any($1))
       returning storage, storage_path, thumb_path`,
      [hard],
    );
    await t.q('delete from supplier_quotes where inquiry_id = any($1)', [hard]);
    await t.q('delete from inquiries where id = any($1)', [hard]); // 貨物明細會一起刪除
  }
  // 沒有其他資料用到的示範客戶一併刪除
  await t.q(
    `delete from customers c where c.name like $1
       and not exists (select 1 from inquiries i where i.customer_id = c.id)
       and not exists (select 1 from quotations q where q.customer_id = c.id)
       and not exists (select 1 from orders o where o.customer_id = c.id)
       and not exists (select 1 from receivables r where r.customer_id = c.id)`,
    [`${DEMO_CUSTOMER_PREFIX}%`],
  );
  await audit(t, user, {
    action: 'delete', entity: 'demo',
    summary: `${label}：${hard.length} 筆刪除${quoted.length ? `、${quoted.length} 筆做過報價單的移到資源回收筒` : ''}`,
  });
  return removed;
}

const AUTO_KEY = 'demo_autoseed';
const MAX_TRIES = 3;

/** 正式網站（或本機設 DEMO_AUTOSEED=1）才會自動放 */
function autoSeedEnabled() {
  if (process.env.DEMO_AUTOSEED === '0') return false;
  return process.env.VERCEL_ENV === 'production' || process.env.DEMO_AUTOSEED === '1';
}

/** 已經處理過（放過、或失敗太多次）就不再自動放；清除示範資料後也不會再放回來 */
function settled(v: { done_at?: string; tries?: number } | null | undefined) {
  return !!v && (!!v.done_at || (v.tries ?? 0) >= MAX_TRIES);
}

/**
 * 管理者第一次打開首頁或快速報價表時，自動放入一次示範資料。
 * 只放一次：記在系統設定（demo_autoseed）。出錯不影響頁面，下次打開再試，最多 3 次；也可以到系統設定按「放入示範資料」。
 */
export async function ensureAutoDemo(user: SessionUser) {
  if (user.role !== 'admin' || !autoSeedEnabled()) return;
  await upgradeOldDemo(user);
  try {
    const flag = await db.one<{ value: any }>('select value from system_settings where key = $1', [AUTO_KEY]);
    if (settled(flag?.value)) return;
    await tx(async (t) => {
      // 同時打開好幾頁時，只讓一個去放
      await t.q('select pg_advisory_xact_lock(hashtext($1))', [AUTO_KEY]);
      const again = await t.one<{ value: any }>('select value from system_settings where key = $1', [AUTO_KEY]);
      if (settled(again?.value)) return;
      const has = await t.one('select 1 from inquiries where inquiry_no like $1 and deleted_at is null limit 1', [`${DEMO_NO_PREFIX}%`]);
      const count = has ? 0 : await seedDemo(t, user, await getSettings(t), '自動放入示範資料');
      await t.q(
        `insert into system_settings (key, value, updated_at, updated_by) values ($1, $2, now(), $3)
         on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
        [AUTO_KEY, JSON.stringify({ done_at: new Date().toISOString(), count }), user.id],
      );
    });
  } catch (err) {
    console.error('[demo] 自動放入示範資料失敗', err);
    try {
      await db.q(
        `insert into system_settings (key, value, updated_at, updated_by) values ($1, $2, now(), $3)
         on conflict (key) do update set
           value = jsonb_build_object('tries', coalesce((system_settings.value->>'tries')::int, 0) + 1, 'error', excluded.value->>'error'),
           updated_at = now(), updated_by = excluded.updated_by`,
        [AUTO_KEY, JSON.stringify({ tries: 1, error: String((err as Error)?.message ?? err).slice(0, 200) }), user.id],
      );
    } catch { /* 記錄失敗也不影響頁面 */ }
  }
}

const FORMAT_KEY = 'demo_format';
/** 2：每公斤價格、長寬高尺寸、海運／海快 */
const FORMAT = 2;

/**
 * 舊版示範資料（整筆價格、沒有尺寸）自動換成新版，只換一次（記在系統設定 demo_format）。
 * 示範資料已經做過報價單或轉成交時不動（請到系統設定自己清除、再放入）；出錯不影響頁面，最多試 3 次。
 */
async function upgradeOldDemo(user: SessionUser) {
  try {
    const flag = await db.one<{ value: any }>('select value from system_settings where key = $1', [FORMAT_KEY]);
    if (Number(flag?.value?.version) >= FORMAT || (flag?.value?.tries ?? 0) >= MAX_TRIES) return;
    const files = await tx(async (t) => {
      await t.q('select pg_advisory_xact_lock(hashtext($1))', [FORMAT_KEY]);
      const again = await t.one<{ value: any }>('select value from system_settings where key = $1', [FORMAT_KEY]);
      if (Number(again?.value?.version) >= FORMAT) return [];
      const prefix = `${DEMO_NO_PREFIX}%`;
      const old = await t.one(
        `select 1 from inquiries where inquiry_no like $1 and deleted_at is null and sell_pricing = 'fixed' limit 1`, [prefix]);
      const used = await t.one(
        `select 1 from inquiries i where i.inquiry_no like $1
           and (exists (select 1 from quotations q where q.inquiry_id = i.id) or exists (select 1 from orders o where o.inquiry_id = i.id)) limit 1`, [prefix]);
      let removed: StoredRef[] = [];
      let count = 0;
      if (old && !used) {
        removed = await clearDemoRows(t, user, '舊版示範資料換成新版（每公斤價格、尺寸）');
        count = await seedDemo(t, user, await getSettings(t), '放入新版示範資料');
      }
      await t.q(
        `insert into system_settings (key, value, updated_at, updated_by) values ($1, $2, now(), $3)
         on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
        [FORMAT_KEY, JSON.stringify({ version: FORMAT, at: new Date().toISOString(), replaced: count, skipped: old && used ? '示範資料做過報價單或成交，沒有自動換' : undefined }), user.id],
      );
      return removed;
    });
    if (files.length) await removeStoredFiles(files);
  } catch (err) {
    console.error('[demo] 示範資料換新版失敗', err);
    try {
      await db.q(
        `insert into system_settings (key, value, updated_at, updated_by) values ($1, $2, now(), $3)
         on conflict (key) do update set
           value = jsonb_build_object('tries', coalesce((system_settings.value->>'tries')::int, 0) + 1, 'error', excluded.value->>'error'),
           updated_at = now(), updated_by = excluded.updated_by`,
        [FORMAT_KEY, JSON.stringify({ tries: 1, error: String((err as Error)?.message ?? err).slice(0, 200) }), user.id],
      );
    } catch { /* 記錄失敗也不影響頁面 */ }
  }
}
