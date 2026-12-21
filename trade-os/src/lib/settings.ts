import 'server-only';
import { db, type Db } from './db';
import { NEW_QUOTE_STYLE, normalizeStyle, type QuoteBrand, type QuoteStyle } from './quote-style';
import { DEFAULT_FEATURES, normalizeFeatures, type Features } from './features';
import { DEFAULT_KIND_TEMPLATES, normalizeKindTemplates, type KindTemplate } from './quote-kind';

export interface Settings {
  company: { name: string | null };
  notify: { emails: string[]; app_url: string | null };
  settlement: {
    reminder_day: number;
    cutoff_day: number | null;
    basis: 'ship_date' | 'arrival_date' | 'confirmed_date';
    include_prior_unsettled: boolean;
    confirmed: boolean;
  };
  numbering: { inquiry: string; quotation: string; order: string; receivable: string; settlement: string };
  quotation: { validity_days: number; default_terms: string; company_line: string; bank_info: string; style: QuoteStyle };
  transport_modes: string[];
  default_rates: { CNY: string | null; USD: string | null };
  security: { max_failed: number; lock_minutes: number; session_days: number };
  features: Features;
  /** 價差提醒：賣價比成本（比較便宜的那家）每公斤多不到 min_per_kg 台幣、或毛利率低於 min_percent% 就提醒（只提醒、不擋） */
  margin_alert: { enabled: boolean; min_per_kg: string | null; min_percent: string | null };
  /** 散貨、整櫃報價的預設費率表（報價單畫面切換類型時帶入，可以在報價單上直接改） */
  quote_kinds: Record<'lcl' | 'fcl', KindTemplate>;
  /** 客戶請款：新客戶預設的付款天數（請款後幾天內付款）；每位客戶都可以再改 */
  billing: { default_terms_days: number };
}

export const DEFAULTS: Settings = {
  company: { name: null },
  notify: { emails: [], app_url: null },
  settlement: { reminder_day: 25, cutoff_day: null, basis: 'ship_date', include_prior_unsettled: true, confirmed: false },
  numbering: { inquiry: 'INQ', quotation: 'QT', order: 'ORD', receivable: 'AR', settlement: 'ST' },
  quotation: { validity_days: 7, default_terms: '', company_line: '', bank_info: '', style: NEW_QUOTE_STYLE },
  transport_modes: ['海運', '海快', '快遞'],
  default_rates: { CNY: null, USD: null },
  security: { max_failed: 5, lock_minutes: 15, session_days: 14 },
  features: DEFAULT_FEATURES,
  margin_alert: { enabled: true, min_per_kg: '10', min_percent: '15' },
  quote_kinds: DEFAULT_KIND_TEMPLATES,
  billing: { default_terms_days: 0 },
};

export async function getSettings(t: Db = db): Promise<Settings> {
  const rows = await t.q<{ key: string; value: any }>('select key, value from system_settings');
  const out: any = structuredClone(DEFAULTS);
  for (const r of rows) {
    if (r.key in out) {
      out[r.key] = Array.isArray(DEFAULTS[r.key as keyof Settings]) ? r.value : { ...out[r.key], ...r.value };
    }
  }
  out.quotation.style = normalizeStyle(out.quotation.style, NEW_QUOTE_STYLE);
  out.features = normalizeFeatures(out.features);
  out.quote_kinds = normalizeKindTemplates(out.quote_kinds);
  return out as Settings;
}

/** 報價單抬頭的公司資訊與匯款資訊 */
export function quoteBrand(s: Settings): QuoteBrand {
  return { company_line: s.quotation.company_line ?? '', bank_info: s.quotation.bank_info ?? '' };
}

export async function setSetting<K extends keyof Settings>(t: Db, key: K, value: Settings[K], userId?: string) {
  await t.q(
    `insert into system_settings (key, value, updated_at, updated_by) values ($1, $2, now(), $3)
     on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
    [key, JSON.stringify(value), userId ?? null],
  );
}

export function appName(s: Settings): string {
  return s.company.name || process.env.APP_NAME || 'Mini Trade OS';
}

export function appUrl(s: Settings): string {
  return (s.notify.app_url || process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') || 'http://localhost:3000').replace(/\/$/, '');
}

export function notifyEmails(s: Settings): string[] {
  const fromEnv = (process.env.NOTIFY_EMAIL || '').split(/[,\s]+/).filter(Boolean);
  return s.notify.emails.length ? s.notify.emails : fromEnv;
}
