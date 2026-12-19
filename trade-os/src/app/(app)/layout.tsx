import type { CSSProperties } from 'react';
import { cookies } from 'next/headers';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { appName, getSettings } from '@/lib/settings';
import { Sidebar } from '@/components/shell/sidebar';
import { NAV_COOKIE, NAV_WIDTH } from '@/lib/nav';
import { MobileBar, Topbar } from '@/components/shell/topbar';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [settings, suppliers] = await Promise.all([
    getSettings(),
    db.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name'),
  ]);
  const mini = (await cookies()).get(NAV_COOKIE)?.value === 'mini';
  return (
    <div id="app-shell" className="min-h-screen" style={{ '--nav-w': mini ? NAV_WIDTH.mini : NAV_WIDTH.full } as CSSProperties}>
      {/* 不包 Suspense：選單跟版面一起完成載入，避免頁面已經切換、選單還停在上一頁的狀態 */}
      <Sidebar appName={appName(settings)} suppliers={suppliers} canCost={canViewCost(user)} userName={user.display_name} initialMini={mini} features={settings.features} />
      <div className="transition-[padding] lg:pl-[var(--nav-w)]">
        <Topbar userName={user.display_name} features={settings.features} />
        <main className="mx-auto max-w-[1400px] p-3 pb-[calc(var(--tabbar-h)+1rem)] sm:p-5 sm:pb-[calc(var(--tabbar-h)+1.25rem)] lg:p-6">
          <MobileBar features={settings.features} />
          {children}
        </main>
      </div>
    </div>
  );
}
