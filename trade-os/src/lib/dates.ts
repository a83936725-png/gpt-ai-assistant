/** 日期工具：營業日期一律是 'YYYY-MM-DD' 字串，「今天」以台北時間（Asia/Taipei）計算。 */
export const TZ = 'Asia/Taipei';

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export function today(now: Date = new Date()): string {
  return ymd.format(now);
}

export function currentMonth(now: Date = new Date()): string {
  return today(now).slice(0, 7);
}

export function isDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isMonth(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

const toUtc = (s: string) => new Date(`${s}T00:00:00Z`);
const fromUtc = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(s: string, n: number): string {
  const d = toUtc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86400000);
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 某月的第 day 日；超過月底就用月底（例如 2 月 31 日 → 2 月最後一天）。 */
export function dayInMonth(month: string, day: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = Math.min(Math.max(1, day), lastDayOfMonth(y, m));
  return `${month}-${String(d).padStart(2, '0')}`;
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

export function monthStart(month: string): string {
  return `${month}-01`;
}

export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`;
}

/** 0=星期日 … 6=星期六 */
export function weekday(s: string): number {
  return toUtc(s).getUTCDay();
}

export function startOfWeek(s: string): string {
  return addDays(s, -weekday(s));
}

/** 結帳期間：截止日 null（或 ≥ 月底）＝整個月；否則＝上月(截止日+1) ～ 本月截止日。 */
export function settlementPeriod(month: string, cutoffDay: number | null | undefined): { start: string; end: string } {
  if (!cutoffDay) return { start: monthStart(month), end: monthEnd(month) };
  const prev = addMonths(month, -1);
  return { start: addDays(dayInMonth(prev, cutoffDay), 1), end: dayInMonth(month, cutoffDay) };
}
