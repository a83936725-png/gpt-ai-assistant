import { redirect } from 'next/navigation';
import { getUser, safeNext } from '@/lib/auth';
import { db } from '@/lib/db';
import { appName, getSettings } from '@/lib/settings';
import { LoginForm } from '@/components/auth/forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: '登入' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const n = await db.one<{ n: number }>('select count(*)::int as n from users');
  if (!n?.n) redirect('/setup');
  const next = safeNext((await searchParams).next);
  if (await getUser()) redirect(next ?? '/');
  const s = await getSettings();
  return (
    <main className="flex min-h-screen items-center justify-center bg-navy-900 p-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-2xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-teal-500 text-lg font-bold text-white">貿</div>
          <h1 className="text-lg font-bold text-slate-900">{appName(s)}</h1>
          <p className="text-xs text-slate-500">進出口小三通管理系統</p>
        </div>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
