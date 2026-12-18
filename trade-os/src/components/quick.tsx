'use client';

/**
 * 按鈕式快速輸入：常用選項一律用按鈕點選，少打字、少下拉選單。
 * - Segmented：單選按鈕組（幣別、計價方式、狀態…）
 * - Chips：常用值快速帶入（常用客戶、地點、收費名稱…）
 * - DateQuick：日期 + 「今天／+3天／+7天」等按鈕
 * - NumberQuick：數字 + 常用數值按鈕（付款天數 0/7/30…）
 */
import { cn } from './ui';
import { Input } from './ui';

export function Segmented({ options, value, onChange, name, size = 'md', disabled, allowEmpty }: {
  options: [string, string][];
  value: string;
  onChange: (v: string) => void;
  name: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  allowEmpty?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="flex flex-wrap gap-1">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled}
          onClick={() => onChange(allowEmpty && value === v ? '' : v)}
          className={cn(
            'rounded-md border transition-colors disabled:opacity-50',
            size === 'sm' ? 'h-7 px-2 text-xs' : 'h-9 px-3 text-sm',
            value === v ? 'border-blue-600 bg-blue-600 text-white shadow-sm' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50',
          )}
        >{l}</button>
      ))}
    </div>
  );
}

export function Chips({ items, onPick, label, active }: { items: string[]; onPick: (v: string) => void; label?: string; active?: string }) {
  if (!items.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {label && <span className="text-[11px] text-slate-400">{label}</span>}
      {items.map((x) => (
        <button
          key={x}
          type="button"
          onClick={() => onPick(x)}
          className={cn('h-6 rounded-full border px-2 text-xs transition-colors',
            active === x ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-teal-400 hover:bg-teal-50')}
        >{x}</button>
      ))}
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
function shift(base: string, days: number) {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export function todayTaipei() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** quick: [標籤, 從今天(或 base)加幾天]；clear=顯示「清除」 */
export function DateQuick({ value, onChange, quick = [['今天', 0]], base, disabled, clear, ariaLabel }: {
  value: string;
  onChange: (v: string) => void;
  quick?: [string, number][];
  base?: string;
  disabled?: boolean;
  clear?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div>
      <Input type="date" aria-label={ariaLabel} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      {!disabled && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {quick.map(([l, n]) => {
            const v = shift(base || todayTaipei(), n);
            return (
              <button key={l} type="button" onClick={() => onChange(v)}
                className={cn('h-6 rounded-full border px-2 text-xs', value === v ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-blue-50')}>{l}</button>
            );
          })}
          {clear && value && <button type="button" onClick={() => onChange('')} className="h-6 rounded-full px-2 text-xs text-slate-400 hover:text-red-600">清除</button>}
        </div>
      )}
    </div>
  );
}

export function NumberQuick({ value, onChange, quick, suffix = '', disabled, ariaLabel }: {
  value: string;
  onChange: (v: string) => void;
  quick: (string | number)[];
  suffix?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div>
      <Input inputMode="decimal" aria-label={ariaLabel} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      {!disabled && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {quick.map((q) => (
            <button key={q} type="button" onClick={() => onChange(String(q))}
              className={cn('h-6 rounded-full border px-2 text-xs', value === String(q) ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-blue-50')}>{q}{suffix}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 開關按鈕（是／否） */
export function Toggle({ value, onChange, on = '是', off = '否', disabled, label }: { value: boolean; onChange: (v: boolean) => void; on?: string; off?: string; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={value} aria-label={label} disabled={disabled} onClick={() => onChange(!value)}
      className={cn('inline-flex h-9 items-center gap-2 rounded-full border px-1 pr-3 text-sm transition-colors disabled:opacity-50',
        value ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-300 bg-white text-slate-600')}>
      <span className={cn('h-7 w-7 rounded-full shadow-sm transition-colors', value ? 'bg-teal-600' : 'bg-slate-300')} />
      {value ? on : off}
    </button>
  );
}

/** 多選按鈕組 */
export function MultiPick<T extends string | number>({ options, value, onChange, name }: { options: [T, string][]; value: T[]; onChange: (v: T[]) => void; name: string }) {
  return (
    <div role="group" aria-label={name} className="flex flex-wrap gap-1">
      {options.map(([v, l]) => {
        const on = value.includes(v);
        return (
          <button key={String(v)} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])}
            className={cn('h-8 rounded-md border px-3 text-sm transition-colors', on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-blue-50')}>{l}</button>
        );
      })}
    </div>
  );
}

/** 標籤清單（可新增、刪除），例如 Email、運輸方式 */
export function TagList({ value, onChange, placeholder, type = 'text' }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; type?: string }) {
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap gap-1">
        {value.map((x) => (
          <span key={x} className="inline-flex h-7 items-center gap-1 rounded-full border border-slate-300 bg-slate-50 pl-3 pr-1 text-sm">
            {x}
            <button type="button" aria-label={`移除 ${x}`} onClick={() => onChange(value.filter((y) => y !== x))} className="h-5 w-5 rounded-full text-slate-400 hover:bg-red-100 hover:text-red-600">×</button>
          </span>
        ))}
        {!value.length && <span className="text-xs text-slate-400">（尚未設定）</span>}
      </div>
      <Input
        type={type}
        placeholder={placeholder}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const v = e.currentTarget.value.trim();
          if (v && !value.includes(v)) onChange([...value, v]);
          e.currentTarget.value = '';
        }}
        onBlur={(e) => {
          const v = e.currentTarget.value.trim();
          if (v && !value.includes(v)) onChange([...value, v]);
          e.currentTarget.value = '';
        }}
      />
      <div className="mt-1 text-[11px] text-slate-400">輸入後按 Enter 加入</div>
    </div>
  );
}

export const CURRENCY_OPTIONS: [string, string][] = [['TWD', 'TWD 台幣'], ['CNY', 'CNY 人民幣'], ['USD', 'USD 美元']];
