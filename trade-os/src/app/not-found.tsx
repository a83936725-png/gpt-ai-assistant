import Link from 'next/link';

export const metadata = { title: '找不到這一頁' };

/** 找不到頁面（網址打錯、資料已刪除）：中文說明＋回首頁 */
export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="text-4xl font-bold text-slate-300">404</div>
        <h1 className="mt-2 text-lg font-semibold text-slate-900">找不到這一頁</h1>
        <p className="mt-1 text-sm text-slate-500">網址可能打錯了，或這筆資料已經刪除（刪除的資料可以到「系統設定 → 資源回收筒」找回）。</p>
        <div className="mt-4 flex justify-center gap-2">
          <Link href="/" className="inline-flex h-9 items-center rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">回首頁</Link>
          <Link href="/quick" className="inline-flex h-9 items-center rounded-md border border-slate-300 px-4 text-sm text-slate-700 hover:bg-slate-50">快速報價表</Link>
        </div>
      </div>
    </main>
  );
}
