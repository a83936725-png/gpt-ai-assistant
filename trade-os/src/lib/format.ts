/** 顯示格式：金額千分位、材積小數、日期時間（台北時間）。 */
import { D, type Num } from './calc';
import { TZ } from './dates';

export function fmtNum(v: Num, dp = 2, trim = false): string {
  if (v === null || v === undefined || v === '') return '—';
  const s = D(v).toFixed(dp);
  const [i, f] = s.split('.');
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  let frac = f ?? '';
  if (trim) frac = frac.replace(/0+$/, '');
  return frac ? `${int}.${frac}` : int;
}

export function fmtMoney(v: Num, currency?: string | null, dp?: number): string {
  if (v === null || v === undefined || v === '') return '—';
  const places = dp ?? (currency === 'TWD' ? 0 : 2);
  const d = D(v);
  const isWhole = d.isInteger();
  const n = fmtNum(v, isWhole && places === 0 ? 0 : Math.max(places, isWhole ? 0 : 2));
  return currency ? `${currency} ${n}` : n;
}

export function fmtPct(v: Num, dp = 1): string {
  if (v === null || v === undefined || v === '') return '—';
  return `${D(v).toFixed(dp)}%`;
}

export function fmtCbm(v: Num): string {
  return fmtNum(v, 4);
}

export function fmtKg(v: Num): string {
  return fmtNum(v, 3, true) || '0';
}

export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return '—';
  if (typeof v === 'string') return v.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(v);
}

export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = typeof v === 'string' ? new Date(v) : v;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
}

export function dims(l: Num, w: Num, h: Num): string {
  return `${fmtNum(l, 2, true)}×${fmtNum(w, 2, true)}×${fmtNum(h, 2, true)}`;
}
