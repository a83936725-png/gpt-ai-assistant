/**
 * 報價類型：小三通／散貨（LCL）／整櫃（FCL）。
 * - 整櫃：海運費依櫃型（20'、40'、40'HQ…）各報一個價；有填櫃數才算進總金額。
 * - 費率表（LOCAL CHARGE）：一條一條列「名稱：NTD 480/CBM」，依實際數量收，不算進總金額。
 * 前端（填寫畫面、預覽）與後端（存檔）共用。
 */
import { D } from './calc';

export type QuoteKind = 'mini' | 'lcl' | 'fcl';
export const QUOTE_KINDS: [QuoteKind, string][] = [['mini', '小三通'], ['lcl', '散貨（LCL）'], ['fcl', '整櫃（FCL）']];
export const KIND_LABELS: Record<QuoteKind, string> = { mini: '小三通', lcl: '散貨', fcl: '整櫃' };
export const isKind = (x: unknown): x is QuoteKind => x === 'mini' || x === 'lcl' || x === 'fcl';

export interface Container { type: string; price: string; qty: string }
export interface FreightDetail {
  carrier: string; cutoff: string; transit: string; remark: string;
  containers: Container[];
  /** 費率表的標題，例如 LOCAL CHARGE IN KAO */
  charge_title: string;
}
export type RateCurrency = 'TWD' | 'USD' | 'CNY';
export interface RateLine {
  name: string; currency: RateCurrency; price: string; unit: string; price2: string; unit2: string; note: string; at_cost: boolean;
}
export interface KindTemplate { title: string; lines: RateLine[] }

export const CONTAINER_TYPES = ["20'", "40'", "40'HQ"];
export const MORE_CONTAINER_TYPES = ["45'", "20'RF", "40'RF", "20'OT", "40'FR"];
export const RATE_NAMES = ['併櫃費', '換單費', 'LSS', '報關費', '卡車費', '吊櫃費', '拖櫃費', '文件費', '電放費', '封條費', '倉儲費', '保險費', '其他費用'];
export const RATE_UNITS = ['BL', 'CBM', '櫃', "20'", "40'", 'HQ', '板', '五板', '票', 'KG', '第一櫃'];
export const CHARGE_TITLES = ['LOCAL CHARGE', 'LOCAL CHARGE IN KAO', 'LOCAL CHARGE IN TXG', 'LOCAL CHARGE IN KEL', 'OTHER CHARGE'];
export const CUTOFF_DAYS = ['一', '二', '三', '四', '五', '六', '日'];
export const TRANSIT_DAYS = ['2 天', '3 天', '5 天', '7 天', '9 天', '14 天'];
export const CARRIERS = ['長榮', '陽明', '萬海', '德翔', 'ONE', 'COSCO', 'MAERSK'];
/** 費率表的幣別：報價單上寫 NTD／USD／RMB */
export const RATE_CUR_LABEL: Record<RateCurrency, string> = { TWD: 'NTD', USD: 'USD', CNY: 'RMB' };
export const RATE_CURRENCIES: [RateCurrency, string][] = [['TWD', 'NTD'], ['USD', 'USD'], ['CNY', 'RMB']];

/** 報價單上常用的條款，點一下加進條款、再點一次拿掉 */
export const COMMON_TERMS = [
  '以上報價營業稅 5% 需外加。',
  '以上報價不含目的港的當地費用、關稅及海關查驗費用。',
  '以上費用依實際數量計收。',
  '以上報價依船公司實際收費為準，如有調整依船公司公告。',
  '本報價以貨物實際尺寸、重量為準，如有差異將依實際計費。',
  '如需 Door to Door（戶對戶運送）服務，歡迎來電詢價。',
];

export const rateLine = (name: string, price = '', unit = '', more: Partial<RateLine> = {}): RateLine => ({
  name, currency: 'TWD', price, unit, price2: '', unit2: '', note: '', at_cost: false, ...more,
});

/** 散貨、整櫃的預設費用（系統設定可以改；報價單上也可以直接改數字） */
export const DEFAULT_KIND_TEMPLATES: Record<'lcl' | 'fcl', KindTemplate> = {
  lcl: {
    title: 'LOCAL CHARGE',
    lines: [
      rateLine('併櫃費', '480', 'CBM'),
      rateLine('換單費', '2950', 'BL'),
      rateLine('LSS', '100', 'CBM'),
      rateLine('報關費', '2200', 'BL'),
      rateLine('卡車費', '4500', '五板'),
      rateLine('其他費用', '', '', { at_cost: true }),
    ],
  },
  fcl: {
    title: 'LOCAL CHARGE IN KAO',
    lines: [
      rateLine('吊櫃費', '6300', "20'", { price2: '8800', unit2: 'HQ' }),
      rateLine('換單費', '2500', 'BL'),
      rateLine('LSS', '1200', "20'"),
      rateLine('報關費', '2200', 'BL'),
      rateLine('拖櫃費', '6000', "20'"),
    ],
  },
};

export const emptyFreightDetail = (): FreightDetail => ({ carrier: '', cutoff: '', transit: '', remark: '', containers: [], charge_title: '' });
export const defaultContainers = (): Container[] => CONTAINER_TYPES.map((type) => ({ type, price: '', qty: '' }));

const str = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const numStr = (v: unknown) => {
  const s = str(v, 30).replace(/,/g, '');
  return s && /^\d+(\.\d+)?$/.test(s) ? D(s).toString() : '';
};

/** 存在資料庫裡的費率表（或使用者送來的）整理成固定格式；不認得的欄位丟掉 */
export function normalizeRateLines(x: unknown): RateLine[] {
  if (!Array.isArray(x)) return [];
  return x.slice(0, 30).map((l: any) => ({
    name: str(l?.name, 60),
    currency: (['TWD', 'USD', 'CNY'].includes(l?.currency) ? l.currency : 'TWD') as RateCurrency,
    price: numStr(l?.price), unit: str(l?.unit, 20), price2: numStr(l?.price2), unit2: str(l?.unit2, 20),
    note: str(l?.note, 120), at_cost: l?.at_cost === true,
  })).filter((l) => l.name);
}

export function normalizeFreightDetail(x: unknown): FreightDetail {
  const o = (x && typeof x === 'object' ? x : {}) as any;
  return {
    carrier: str(o.carrier, 60), cutoff: str(o.cutoff, 20), transit: str(o.transit, 30), remark: str(o.remark, 200),
    charge_title: str(o.charge_title, 60),
    containers: (Array.isArray(o.containers) ? o.containers : []).slice(0, 8)
      .map((c: any) => { const q = str(c?.qty, 10); return { type: str(c?.type, 12), price: numStr(c?.price), qty: /^\d{1,3}$/.test(q) ? String(Number(q)) : '' }; })
      .filter((c: Container) => c.type),
  };
}

export function normalizeKindTemplates(x: unknown): Record<'lcl' | 'fcl', KindTemplate> {
  const o = (x && typeof x === 'object' ? x : {}) as any;
  const one = (k: 'lcl' | 'fcl'): KindTemplate => (o[k] && typeof o[k] === 'object' && Array.isArray(o[k].lines)
    ? { title: str(o[k].title, 60), lines: normalizeRateLines(o[k].lines) }
    : DEFAULT_KIND_TEMPLATES[k]);
  return { lcl: one('lcl'), fcl: one('fcl') };
}

/** 整櫃海運費：每種櫃型 單價 × 櫃數 加總（沒填櫃數的不算） */
export function fclFreight(containers: Container[]): string {
  return containers.reduce((s, c) => (c.price && c.qty && Number(c.qty) > 0 ? s.add(D(c.price).mul(c.qty)) : s), D(0)).toFixed(2);
}

/** 有報價的櫃型（報價單表格的欄位） */
export const pricedContainers = (containers: Container[] | undefined) => (containers ?? []).filter((c) => c.price);

const plain = (v: string) => {
  if (!/^\d+(\.\d+)?$/.test(v.trim())) return v.trim();
  const [i, f] = D(v.trim()).toFixed(2).replace(/\.?0+$/, '').split('.');
  return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${f ? `.${f}` : ''}`;
};
export const fmtRate = plain;

/** 費率表一行的金額文字：NTD 6,300/20'  NTD 8,800/HQ、At cost、基本費… */
export function rateText(l: RateLine): string {
  const cur = RATE_CUR_LABEL[l.currency] ?? 'NTD';
  const parts: string[] = [];
  if (l.at_cost) parts.push('At cost');
  else if (l.price) parts.push(`${cur} ${plain(l.price)}${l.unit ? `/${l.unit}` : ''}`);
  if (l.price2) parts.push(`${cur} ${plain(l.price2)}${l.unit2 ? `/${l.unit2}` : ''}`);
  if (l.note) parts.push(l.note);
  return parts.join('  ');
}

/** 費率表比對（看是不是還沒改過的範本） */
export const sameLines = (a: RateLine[], b: RateLine[]) =>
  a.length === b.length && a.every((x, i) => rateText(x) === rateText(b[i]) && x.name === b[i].name);

/**
 * 散貨／整櫃缺材積提醒（只提醒，不擋存檔）。
 * - 散貨：海運費＝每 CBM 單價 × 計費數量；沒有材積時計費數量是 0，海運費會算成 0 → 一定要講。
 * - 整櫃：沒有材積就不知道要幾個櫃；有材積就給櫃型容量參考（不幫忙選櫃）。
 */
export function cbmReminder(kind: QuoteKind, pricingMethod: string, chargeQty: string, cargoCbm: string | number | null | undefined):
  { level: 'warn' | 'info'; text: string } | null {
  const pos = (v: unknown) => { try { return D(v as string).gt(0); } catch { return false; } };
  const cbm = pos(cargoCbm) ? D(cargoCbm as string).toDecimalPlaces(4).toString() : null;
  const fill = '回快速報價表那一列填材積（傳明細表也會自動讀出來）';
  if (kind === 'lcl') {
    if (pricingMethod === 'per_cbm' && !pos(chargeQty)) {
      return {
        level: 'warn',
        text: cbm
          ? `散貨照材積（CBM）收海運費，「計費數量」是 0，海運費會算成 0。這筆貨的材積是 ${cbm} CBM。`
          : `散貨照材積（CBM）收海運費，這筆詢價還沒有材積，「計費數量」是 0，海運費會算成 0。請在「計費數量」填 CBM，或${fill}。`,
      };
    }
    if (!cbm) return { level: 'info', text: '這筆詢價沒有材積：海運費照你填的計費數量算，報價單「貨物」那行的材積會是 0。' };
    return null;
  }
  if (kind === 'fcl') {
    if (!cbm) return { level: 'warn', text: `整櫃：這筆詢價還沒有材積，不知道貨量要用幾個櫃。請先跟客戶確認貨量，或${fill}。` };
    return {
      level: 'info',
      text: `貨量 ${cbm} CBM。參考：20' 約裝 25–28 CBM、40' 約 55–58 CBM、40'HQ 約 65–68 CBM${D(cbm).lt(15) ? '；貨不多，散貨（併櫃）可能比較划算' : ''}。`,
    };
  }
  return null;
}
