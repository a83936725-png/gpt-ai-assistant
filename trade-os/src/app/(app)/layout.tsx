import { Suspense } from 'react';
import { canViewCost, requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { appName, getSettings } from '@/lib/settings';
import { Sidebar } from '@/components/shell/sidebar';
import { MobileBar, Topbar } from '@/components/shell/topbar';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [settings, suppliers] = await Promise.all([
    getSettings(),
    db.q<{ id: string; name: string }>('select id, name from suppliers where is_core and deleted_at is null order by sort_order, name'),
  ]);
  return (
    <div className="min-h-screen">
      <Suspense>
        <Sidebar appName={appName(settings)} suppliers={suppliers} canCost={canViewCost(user)} userName={user.display_name} />
      </Suspense>
      <div className="lg:pl-60">
        <Topbar userName={user.display_name} />
        <main className="mx-auto max-w-[1400px] p-3 sm:p-5 lg:p-6">
          <MobileBar />
          {children}
        </main>
      </div>
    </div>
  );
}
