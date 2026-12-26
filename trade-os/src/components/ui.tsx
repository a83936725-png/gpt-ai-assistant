/** 基本介面元件（shadcn/ui 風格，Tailwind 製作；伺服器與瀏覽器元件都能用）。 */
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import type { Tone } from '@/lib/constants';

export function cn(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

const BTN_VARIANTS = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm',
  teal: 'bg-teal-600 text-white hover:bg-teal-700 shadow-sm',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 shadow-sm',
  ghost: 'text-slate-600 hover:bg-slate-100',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  dangerOutline: 'bg-white text-red-600 border border-red-200 hover:bg-red-50',
} as const;
const BTN_SIZES = { sm: 'h-8 px-2.5 text-xs', md: 'h-9 px-3.5 text-sm', lg: 'h-11 px-5 text-base' } as const;
export type ButtonVariant = keyof typeof BTN_VARIANTS;

export function btnClass(variant: ButtonVariant = 'primary', size: keyof typeof BTN_SIZES = 'md', extra?: string) {
  return cn(
    'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors whitespace-nowrap',
    'disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500',
    BTN_VARIANTS[variant], BTN_SIZES[size], extra,
  );
}

export function Button({ variant = 'primary', size = 'md', className, ...p }: ComponentProps<'button'> & { variant?: ButtonVariant; size?: keyof typeof BTN_SIZES }) {
  return <button type="button" {...p} className={btnClass(variant, size, className)} />;
}

export function LinkButton({ variant = 'primary', size = 'md', className, ...p }: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: keyof typeof BTN_SIZES }) {
  return <Link {...p} className={btnClass(variant, size, className)} />;
}

export const inputClass = 'h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-base shadow-sm sm:text-sm placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500';

export function Input({ className, ...p }: ComponentProps<'input'>) {
  return <input {...p} className={cn(inputClass, className)} />;
}

export function Textarea({ className, ...p }: ComponentProps<'textarea'>) {
  return <textarea rows={3} {...p} className={cn(inputClass, 'h-auto py-2', className)} />;
}

export function Select({ className, children, ...p }: ComponentProps<'select'>) {
  return <select {...p} className={cn(inputClass, 'pr-7', className)}>{children}</select>;
}

export function Label({ className, ...p }: ComponentProps<'label'>) {
  return <label {...p} className={cn('mb-1 block text-xs font-medium text-slate-600', className)} />;
}

export function Field({ label, hint, required, children, className }: { label: ReactNode; hint?: ReactNode; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label>{label}{required && <span className="ml-0.5 text-red-500">*</span>}</Label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Card({ className, children, ...p }: ComponentProps<'div'>) {
  // min-w-0：放在格線／橫排裡時，裡面的寬表格在卡片內左右捲動，不會把整頁撐寬（手機上會整頁縮小）
  return <div {...p} className={cn('min-w-0 rounded-lg border border-slate-200 bg-white shadow-sm', className)}>{children}</div>;
}

export function CardHeader({ title, actions, sub, className }: { title: ReactNode; actions?: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3', className)}>
      <div>
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, ...p }: ComponentProps<'div'>) {
  return <div {...p} className={cn('p-4', className)} />;
}

const TONES: Record<Tone, string> = {
  gray: 'bg-slate-100 text-slate-700 ring-slate-200',
  slate: 'bg-slate-200 text-slate-700 ring-slate-300',
  blue: 'bg-blue-50 text-blue-700 ring-blue-200',
  teal: 'bg-teal-50 text-teal-700 ring-teal-200',
  green: 'bg-green-50 text-green-700 ring-green-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  purple: 'bg-violet-50 text-violet-700 ring-violet-200',
};

export function Badge({ tone = 'gray', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', TONES[tone], className)}>{children}</span>;
}

export function StatusBadge({ map, value }: { map: Record<string, { label: string; tone: Tone }>; value: string | null | undefined }) {
  const s = value ? map[value] : undefined;
  return <Badge tone={s?.tone ?? 'gray'}>{s?.label ?? value ?? '—'}</Badge>;
}

export function PageHeader({ title, sub, actions, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && <Link href={back.href} className="mb-1 inline-block text-xs text-slate-500 hover:text-blue-700">← {back.label}</Link>}
        <h1 className="truncate text-xl font-bold text-slate-900">{title}</h1>
        {sub && <div className="mt-1 text-sm text-slate-500">{sub}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function TableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('overflow-x-auto', className)}>{children}</div>;
}

/** 手機版的清單：一筆一張卡片，不用左右滑（電腦版仍用表格，表格外層加 hidden sm:block） */
export function MobileList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('divide-y divide-slate-100 sm:hidden', className)}>{children}</div>;
}

/** 手機卡片：標題（可點）＋右上角狀態，下面兩欄「標籤／內容」 */
export function MobileCard({ href, title, badge, sub, fields, children }: {
  href?: string; title: ReactNode; badge?: ReactNode; sub?: ReactNode;
  fields?: [ReactNode, ReactNode, string?][]; children?: ReactNode;
}) {
  return (
    <div className="px-3 py-2.5 text-sm" data-testid="mobile-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 font-medium">{href ? <Link className="link" href={href}>{title}</Link> : title}</div>
        {badge && <div className="flex shrink-0 flex-wrap justify-end gap-1">{badge}</div>}
      </div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
      {fields && fields.length > 0 && (
        <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          {fields.map(([k, v, cls], i) => (
            <div key={i} className={cn('min-w-0', cls)}>
              <dt className="text-slate-400">{k}</dt>
              <dd className="break-words text-slate-700">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </div>
  );
}

export function Empty({ children = '目前沒有資料' }: { children?: ReactNode }) {
  return <div className="px-4 py-10 text-center text-sm text-slate-400">{children}</div>;
}

export function Alert({ tone = 'amber', children, className }: { tone?: 'amber' | 'red' | 'blue' | 'green'; children: ReactNode; className?: string }) {
  const t = {
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    red: 'border-red-200 bg-red-50 text-red-800',
    blue: 'border-blue-200 bg-blue-50 text-blue-900',
    green: 'border-green-200 bg-green-50 text-green-800',
  }[tone];
  return <div className={cn('rounded-md border px-3 py-2 text-sm', t, className)}>{children}</div>;
}

export function Stat({ label, value, sub, href, tone = 'slate' }: { label: ReactNode; value: ReactNode; sub?: ReactNode; href?: string; tone?: 'slate' | 'blue' | 'teal' | 'red' | 'amber' | 'green' }) {
  const color = { slate: 'text-slate-900', blue: 'text-blue-700', teal: 'text-teal-700', red: 'text-red-600', amber: 'text-amber-700', green: 'text-green-700' }[tone];
  const body = (
    <>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={cn('mt-1 text-xl font-bold tabular-nums', color)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </>
  );
  const cls = 'block rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm';
  return href ? <Link href={href} className={cn(cls, 'transition hover:border-blue-300 hover:shadow')}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function DL({ items, cols = 3 }: { items: [ReactNode, ReactNode][]; cols?: 2 | 3 | 4 }) {
  const c = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' }[cols];
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3', c)}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-slate-500">{k}</dt>
          <dd className="mt-0.5 break-words text-sm text-slate-800">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** GET 篩選列：用網址參數保存條件，可直接分享或重新整理 */
export function FilterBar({ children, action }: { children: ReactNode; action?: string }) {
  return (
    <form method="get" action={action} className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      {children}
      <button type="submit" className={btnClass('primary', 'md')}>篩選</button>
      <Link href={action ?? '?'} className={btnClass('ghost', 'md')}>清除</Link>
    </form>
  );
}

export function FilterSelect({ name, label, value, options, className }: { name: string; label: string; value?: string; options: [string, string][]; className?: string }) {
  return (
    <div className={className}>
      <Label htmlFor={`f-${name}`}>{label}</Label>
      <Select id={`f-${name}`} name={name} defaultValue={value ?? ''} className="min-w-28">
        <option value="">全部</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
    </div>
  );
}

export function FilterInput({ name, label, value, type = 'text', placeholder, className }: { name: string; label: string; value?: string; type?: string; placeholder?: string; className?: string }) {
  return (
    <div className={className}>
      <Label htmlFor={`f-${name}`}>{label}</Label>
      <Input id={`f-${name}`} name={name} type={type} autoComplete="off" defaultValue={value ?? ''} placeholder={placeholder} className={type === 'date' ? 'w-40' : 'w-48'} />
    </div>
  );
}

export function Pager({ page, pages, params }: { page: number; pages: number; params: Record<string, string | undefined> }) {
  if (pages <= 1) return null;
  const href = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) })}`;
  return (
    <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-2 text-sm">
      {page > 1 && <Link className={btnClass('secondary', 'sm')} href={href(page - 1)}>上一頁</Link>}
      <span className="text-slate-500">第 {page} / {pages} 頁</span>
      {page < pages && <Link className={btnClass('secondary', 'sm')} href={href(page + 1)}>下一頁</Link>}
    </div>
  );
}

/** 按鈕式篩選：點一下就切換（保留其他篩選條件） */
export function QuickTabs({ param, value, options, params, label, allLabel = '全部' }: {
  param: string; value?: string; options: [string, ReactNode][]; params: Record<string, string | undefined>; label?: string; allLabel?: string | null;
}) {
  const href = (v: string) => {
    const p = Object.fromEntries(Object.entries(params).filter(([k, x]) => x && k !== 'page' && k !== param)) as Record<string, string>;
    if (v) p[param] = v;
    const qs = new URLSearchParams(p).toString();
    return qs ? `?${qs}` : '?';
  };
  const all: [string, ReactNode][] = allLabel === null ? options : [['', allLabel], ...options];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1">
      {label && <span className="mr-1 text-xs text-slate-500">{label}</span>}
      {all.map(([v, l]) => {
        const active = (value ?? '') === v;
        return (
          <Link key={v || 'all'} href={href(v)} aria-current={active ? 'true' : undefined}
            className={cn('inline-flex h-8 items-center gap-1 rounded-full border px-3 text-sm transition-colors',
              active ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50')}>{l}</Link>
        );
      })}
    </div>
  );
}
