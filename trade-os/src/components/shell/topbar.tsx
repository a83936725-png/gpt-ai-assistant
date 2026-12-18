'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Plus, LogOut, KeyRound } from 'lucide-react';
import { logout } from '@/actions/auth';
import { btnClass } from '@/components/ui';
import type { Features } from '@/lib/features';

export function Topbar({ userName, features }: { userName: string; features: Features }) {
  const router = useRouter();
  return (
    <header className="no-print sticky top-0 z-20 hidden h-14 items-center gap-3 border-b border-slate-200 bg-white/95 px-6 backdrop-blur lg:flex">
      <form action="/search" className="relative max-w-md flex-1">
        <Search size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input name="q" autoComplete="off" spellCheck={false} aria-label="全站搜尋" placeholder="搜尋客戶、品名、詢價/報價/訂單編號、廠商、起運地、目的地…" className="h-9 w-full rounded-md border border-slate-300 bg-slate-50 pl-8 pr-3 text-sm focus:border-blue-500 focus:bg-white focus:outline-none" />
      </form>
      <div className="ml-auto flex items-center gap-2">
        {features.inquiries
          ? <Link href="/inquiries/new" className={btnClass('primary', 'sm')}><Plus size={14} />新增詢價</Link>
          : <Link href="/quick?new=1" className={btnClass('primary', 'sm')}><Plus size={14} />新增一列</Link>}
        {features.quotations && <Link href="/quotations/new" className={btnClass('teal', 'sm')}><Plus size={14} />新增報價</Link>}
        <span className="mx-2 text-sm text-slate-600">{userName}</span>
        <Link href="/settings/account" title="變更密碼" className={btnClass('ghost', 'sm')}><KeyRound size={15} /></Link>
        <button type="button" title="登出" className={btnClass('ghost', 'sm')} onClick={async () => { await logout(); router.replace('/login'); }}><LogOut size={15} /></button>
      </div>
    </header>
  );
}

export function MobileBar({ features }: { features: Features }) {
  const router = useRouter();
  return (
    <div className="no-print mb-3 flex items-center gap-2 lg:hidden">
      <form action="/search" className="relative flex-1">
        <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input name="q" autoComplete="off" spellCheck={false} aria-label="全站搜尋" placeholder="全站搜尋" className="h-9 w-full rounded-md border border-slate-300 bg-white pl-8 pr-2 text-sm" />
      </form>
      {features.inquiries
        ? <Link href="/inquiries/new" className={btnClass('primary', 'sm')}>＋詢價</Link>
        : <Link href="/quick?new=1" className={btnClass('primary', 'sm')}>＋新增</Link>}
      {features.quotations && <Link href="/quotations/new" className={btnClass('teal', 'sm')}>＋報價</Link>}
      <button type="button" aria-label="登出" className={btnClass('ghost', 'sm')} onClick={async () => { await logout(); router.replace('/login'); }}><LogOut size={15} /></button>
    </div>
  );
}
