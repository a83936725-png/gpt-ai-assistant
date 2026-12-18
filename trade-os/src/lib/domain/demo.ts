import 'server-only';
/**
 * 示範資料：幾筆範例（快速報價表的范范／小小價格、貨物照片）。
 * - 編號用「示範-01」開頭、客戶名稱加「（示範）」，一看就知道不是真的資料，也不會用掉正式的詢價編號
 * - 正式網站第一次由管理者打開首頁或快速報價表時，會自動放入一次（ensureAutoDemo）；清除後不會再自動放回
 */
import { db, tx, type Db } from '../db';
import type { SessionUser } from '../auth';
import { audit } from '../audit';
import { addDays, currentMonth, monthStart, today } from '../dates';
import { getSettings, type Settings } from '../settings';
import { writeSupplierQuote } from './costs';
import { saveFile } from '../storage';
import { DEMO_PHOTOS } from '../demo-photos';
import { DEMO_CUSTOMER_PREFIX, DEMO_NO_PREFIX } from '../queries/demo';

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

/** 在交易裡放入示範資料，回傳筆數 */
export async function seedDemo(t: Db, user: SessionUser, settings: Settings, label = '放入示範資料') {
  const rate = { TWD: '1', CNY: settings.default_rates.CNY || '4.5', USD: settings.default_rates.USD || '32' };
  const mode = settings.transport_modes[0] ?? '海運';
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
  await audit(t, user, { action: 'create', entity: 'demo', summary: `${label}：${ROWS.length} 筆（含 ${photos} 張示範照片）` });
  return ROWS.length;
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
