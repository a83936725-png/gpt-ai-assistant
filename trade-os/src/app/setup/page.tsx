import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { SetupForm } from '@/components/auth/forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: '開通系統' };

export default async function SetupPage() {
  const n = await db.one<{ n: number }>('select count(*)::int as n from users');
  if (n?.n) redirect('/login');
  return (
    <main className="flex min-h-screen items-center justify-center bg-navy-900 p-4">
      <div className="w-full max-w-xl rounded-xl bg-white p-6 shadow-2xl">
        <h1 className="text-lg font-bold text-slate-900">開通系統</h1>
        <p className="mb-5 mt-1 text-sm text-slate-500">建立第一位管理者帳號。開通後，第二位使用者請到「系統設定 → 帳號與權限」新增。</p>
        <SetupForm needKey={!!process.env.SETUP_KEY} />
      </div>
    </main>
  );
}
