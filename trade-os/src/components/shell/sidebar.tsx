'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState, type ComponentType } from 'react';
import {
  LayoutDashboard, Table2, MessageSquareText, Truck, Wallet, Users, CalendarDays, BarChart3, Settings, Menu, X, ChevronDown, ChevronsLeft, ChevronsRight,
} from 'lucide-react';
import { cn } from '@/components/ui';
import { NAV_COOKIE, NAV_WIDTH } from '@/lib/nav';
import type { Features } from '@/lib/features';

export interface NavSupplier { id: string; name: string }
type Icon = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
interface Leaf { href: string; label: string }
interface Entry { key: string; label: string; icon: Icon; href?: string; exact?: boolean; children?: Leaf[] }


/** 左側選單：分組、可展開子項目；桌機可縮成只有圖示 */
export function Sidebar({ appName, suppliers, canCost, userName, initialMini, features }: {
  appName: string; suppliers: NavSupplier[]; canCost: boolean; userName: string; initialMini: boolean; features: Features;
}) {
  const path = usePathname();
  const sp = useSearchParams();
  const [drawer, setDrawer] = useState(false);
  const [mini, setMini] = useState(initialMini);

  const entries: Entry[] = [
    { key: 'home', label: '首頁', icon: LayoutDashboard, href: '/', exact: true },
    { key: 'quick', label: '快速報價表', icon: Table2, href: '/quick' },
    // 詢價管理、報價管理可以在「系統設定 → 一般設定 → 功能開關」打開或藏起來
    ...(features.inquiries || features.quotations ? [{
      key: 'sales', label: features.inquiries && features.quotations ? '詢價／報價' : features.inquiries ? '詢價' : '報價', icon: MessageSquareText,
      children: [...(features.inquiries ? [{ href: '/inquiries', label: '詢價管理' }] : []), ...(features.quotations ? [{ href: '/quotations', label: '報價管理' }] : [])],
    }] : []),
    { key: 'deal', label: '成交／出貨', icon: Truck, children: [{ href: '/orders', label: '成交案件' }, { href: '/shipments', label: '出貨管理' }] },
    {
      key: 'money', label: '請款／結帳', icon: Wallet,
      children: [{ href: '/receivables', label: '客戶請款' }, ...(canCost ? [{ href: '/settlements', label: '廠商結帳' }] : [])],
    },
    {
      key: 'people', label: '客戶／廠商', icon: Users,
      children: [
        { href: '/customers', label: '客戶' },
        ...suppliers.map((s) => ({ href: `/suppliers/${s.id}`, label: s.name })),
        { href: '/suppliers?group=other', label: '其他廠商' },
        { href: '/suppliers', label: '全部廠商' },
      ],
    },
    { key: 'calendar', label: '行事曆', icon: CalendarDays, href: '/calendar' },
    { key: 'reports', label: '報表', icon: BarChart3, href: '/reports' },
  ];

  const leafActive = (href: string) => {
    const [p, q] = href.split('?');
    if (p === '/suppliers') {
      const group = sp.get('group');
      return path === '/suppliers' && (q ? `group=${group}` === q : !group);
    }
    return path === p || path.startsWith(`${p}/`);
  };
  const entryActive = (e: Entry) => (e.href ? (e.exact ? path === e.href : leafActive(e.href)) : !!e.children?.some((c) => leafActive(c.href)));

  const activeGroup = entries.find((e) => e.children && entryActive(e))?.key;
  const [open, setOpen] = useState<Set<string>>(() => new Set(activeGroup ? [activeGroup] : []));
  useEffect(() => {
    setDrawer(false);
    if (activeGroup) setOpen((s) => (s.has(activeGroup) ? s : new Set(s).add(activeGroup)));
  }, [path, activeGroup]);
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const setMiniMode = (v: boolean) => {
    setMini(v);
    document.cookie = `${NAV_COOKIE}=${v ? 'mini' : 'full'}; path=/; max-age=31536000; samesite=lax`;
    document.getElementById('app-shell')?.style.setProperty('--nav-w', v ? NAV_WIDTH.mini : NAV_WIDTH.full);
  };

  const itemCls = (active: boolean) => cn(
    'group/item relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13.5px] transition-colors',
    active ? 'bg-white/10 font-medium text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
  );
  const bar = (active: boolean) => active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-teal-400" />;

  /** 展開的選單（手機抽屜、桌機一般寬度） */
  const fullNav = (
    <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
      {entries.map((e) => {
        const Icon = e.icon;
        const active = entryActive(e);
        if (!e.children) {
          return (
            <Link key={e.key} href={e.href!} className={itemCls(active)}>
              {bar(active)}<Icon size={16} strokeWidth={2} className="shrink-0 opacity-90" />{e.label}
            </Link>
          );
        }
        const isOpen = open.has(e.key);
        return (
          <div key={e.key}>
            <button type="button" aria-expanded={isOpen} onClick={() => toggle(e.key)} className={itemCls(false)}>
              <Icon size={16} strokeWidth={2} className={cn('shrink-0 opacity-90', active && 'text-teal-300')} />
              <span className={cn('flex-1 text-left', active && 'text-white')}>{e.label}</span>
              <ChevronDown size={14} className={cn('shrink-0 text-slate-500 transition-transform', isOpen && 'rotate-180')} />
            </button>
            {isOpen && (
              <div className="mb-1 mt-0.5 space-y-0.5 pl-[1.9rem]">
                {e.children.map((c) => {
                  const a = leafActive(c.href);
                  return (
                    <Link key={c.href} href={c.href} className={cn('relative block rounded-md px-2.5 py-1 text-[13px]', a ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white')}>
                      {bar(a)}{c.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  /** 縮小的選單：只有圖示，滑過去顯示名稱或子選單 */
  const miniNav = (
    <nav className="flex-1 space-y-1 px-2 py-3">
      {entries.map((e) => {
        const Icon = e.icon;
        const active = entryActive(e);
        const flyout = (
          <div className="invisible absolute left-full top-0 z-50 ml-2 min-w-36 rounded-md bg-navy-900 py-1 text-[13px] shadow-xl ring-1 ring-white/10 group-hover/mini:visible group-focus-within/mini:visible">
            {e.children ? (
              <>
                <div className="px-3 pb-1 pt-1.5 text-xs text-slate-400">{e.label}</div>
                {e.children.map((c) => (
                  <Link key={c.href} href={c.href} className={cn('block px-3 py-1.5', leafActive(c.href) ? 'text-teal-300' : 'text-slate-200 hover:bg-white/10')}>{c.label}</Link>
                ))}
              </>
            ) : <span className="block whitespace-nowrap px-3 py-1.5 text-slate-100">{e.label}</span>}
          </div>
        );
        const cls = cn('relative flex h-10 w-full items-center justify-center rounded-md', active ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white');
        return (
          <div key={e.key} className="group/mini relative">
            {e.href
              ? <Link href={e.href} aria-label={e.label} className={cls}>{bar(active)}<Icon size={18} strokeWidth={2} /></Link>
              : <button type="button" aria-label={e.label} className={cls}>{bar(active)}<Icon size={18} strokeWidth={2} /></button>}
            {flyout}
          </div>
        );
      })}
    </nav>
  );

  const settingsActive = path === '/settings' || path.startsWith('/settings/');

  return (
    <>
      <div className="no-print sticky top-0 z-30 flex h-12 items-center justify-between bg-navy-900 px-3 text-white lg:hidden">
        <button type="button" aria-label="開啟選單" onClick={() => setDrawer(true)} className="rounded p-1.5 hover:bg-navy-800"><Menu size={20} /></button>
        <span className="truncate text-sm font-semibold">{appName}</span>
        <span className="w-8" />
      </div>
      {drawer && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setDrawer(false)} />}
      <aside
        className={cn(
          'no-print fixed inset-y-0 left-0 z-50 flex w-[13.5rem] flex-col bg-navy-900 transition-[transform,width] lg:translate-x-0',
          drawer ? 'translate-x-0' : '-translate-x-full',
          mini && 'lg:w-16',
        )}
      >
        <div className={cn('flex h-14 shrink-0 items-center border-b border-white/5', mini ? 'lg:justify-center lg:px-0' : '', 'justify-between px-3')}>
          <Link href="/" className="flex min-w-0 items-center gap-2" title={appName}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-blue-500 to-teal-400 text-sm font-bold text-white">貿</span>
            <span className={cn('truncate text-sm font-semibold text-white', mini && 'lg:hidden')}>{appName}</span>
          </Link>
          <button type="button" aria-label="關閉選單" onClick={() => setDrawer(false)} className="rounded p-1 text-slate-400 hover:text-white lg:hidden"><X size={18} /></button>
        </div>
        <div className={cn('flex min-h-0 flex-1 flex-col', mini && 'lg:hidden')}>{fullNav}</div>
        {mini && <div className="hidden min-h-0 flex-1 flex-col lg:flex">{miniNav}</div>}
        <div className="shrink-0 border-t border-white/5 px-2 py-2">
          <Link href="/settings" aria-label="系統設定" title="系統設定" className={cn(itemCls(settingsActive), mini && 'lg:h-10 lg:justify-center lg:px-0')}>
            {bar(settingsActive)}<Settings size={16} strokeWidth={2} className="shrink-0" /><span className={cn(mini && 'lg:hidden')}>系統設定</span>
          </Link>
          <button
            type="button"
            onClick={() => setMiniMode(!mini)}
            title={mini ? '展開選單' : '收合選單'}
            className={cn('mt-0.5 hidden w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[12.5px] text-slate-500 hover:bg-white/5 hover:text-slate-200 lg:flex', mini && 'justify-center px-0')}
          >
            {mini ? <ChevronsRight size={16} /> : <><ChevronsLeft size={16} />收合選單</>}
          </button>
          <div className={cn('truncate px-2.5 pt-1 text-[11px] text-slate-500', mini && 'lg:hidden')}>登入者：{userName}</div>
        </div>
      </aside>
    </>
  );
}
