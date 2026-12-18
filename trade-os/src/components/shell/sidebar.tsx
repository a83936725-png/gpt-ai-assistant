'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  LayoutDashboard, MessageSquareText, FileText, Handshake, Truck, Users, Factory, Receipt, Wallet, CalendarDays, BarChart3, Settings, Menu, X,
} from 'lucide-react';
import { cn } from '@/components/ui';

export interface NavSupplier { id: string; name: string }

export function Sidebar({ appName, suppliers, canCost, userName }: { appName: string; suppliers: NavSupplier[]; canCost: boolean; userName: string }) {
  const path = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [path]);

  const items = [
    { href: '/', label: '首頁儀表板', icon: LayoutDashboard, exact: true },
    { href: '/inquiries', label: '詢價管理', icon: MessageSquareText },
    { href: '/quotations', label: '報價管理', icon: FileText },
    { href: '/orders', label: '成交案件', icon: Handshake },
    { href: '/shipments', label: '出貨管理', icon: Truck },
    { href: '/customers', label: '客戶管理', icon: Users },
    { href: '/suppliers', label: '廠商管理', icon: Factory, children: true },
    { href: '/receivables', label: '客戶請款', icon: Receipt },
    ...(canCost ? [{ href: '/settlements', label: '廠商結帳', icon: Wallet }] : []),
    { href: '/calendar', label: '行事曆', icon: CalendarDays },
    { href: '/reports', label: '報表中心', icon: BarChart3 },
    { href: '/settings', label: '系統設定', icon: Settings },
  ];
  const isActive = (href: string, exact?: boolean) => (exact ? path === href : path === href || path.startsWith(`${href}/`));

  const nav = (
    <nav className="flex-1 overflow-y-auto px-2 py-3 text-sm">
      {items.map((it) => {
        const Icon = it.icon;
        const active = isActive(it.href, it.exact);
        return (
          <div key={it.href}>
            <Link
              href={it.href}
              className={cn('mb-0.5 flex items-center gap-2.5 rounded-md px-3 py-2 transition-colors',
                active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-navy-800 hover:text-white')}
            >
              <Icon size={17} strokeWidth={2} />
              {it.label}
            </Link>
            {it.children && (
              <div className="mb-1 ml-8 border-l border-navy-700 pl-2">
                {suppliers.map((s) => (
                  <Link key={s.id} href={`/suppliers/${s.id}`} className={cn('block rounded px-2 py-1 text-[13px]', path === `/suppliers/${s.id}` ? 'text-teal-300' : 'text-slate-400 hover:text-white')}>{s.name}</Link>
                ))}
                <Link href="/suppliers?group=other" className={cn('block rounded px-2 py-1 text-[13px]', path === '/suppliers' && sp.get('group') === 'other' ? 'text-teal-300' : 'text-slate-400 hover:text-white')}>其他廠商</Link>
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      <div className="no-print sticky top-0 z-30 flex h-12 items-center justify-between bg-navy-900 px-3 text-white lg:hidden">
        <button type="button" aria-label="開啟選單" onClick={() => setOpen(true)} className="rounded p-1.5 hover:bg-navy-800"><Menu size={20} /></button>
        <span className="truncate text-sm font-semibold">{appName}</span>
        <span className="w-8" />
      </div>
      {open && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn(
        'no-print fixed inset-y-0 left-0 z-50 flex w-60 flex-col bg-navy-900 transition-transform lg:translate-x-0',
        open ? 'translate-x-0' : '-translate-x-full',
      )}>
        <div className="flex h-14 items-center justify-between border-b border-navy-800 px-4">
          <Link href="/" className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-teal-400 text-sm font-bold text-white">貿</span>
            <span className="truncate text-sm font-semibold text-white">{appName}</span>
          </Link>
          <button type="button" aria-label="關閉選單" onClick={() => setOpen(false)} className="rounded p-1 text-slate-400 hover:text-white lg:hidden"><X size={18} /></button>
        </div>
        {nav}
        <div className="border-t border-navy-800 px-4 py-3 text-xs text-slate-400">登入者：{userName}</div>
      </aside>
    </>
  );
}
