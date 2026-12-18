import { Download } from 'lucide-react';
import { requireAdminPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { fmtDateTime } from '@/lib/format';
import { storageDriver } from '@/lib/storage';
import { Alert, Card, CardHeader, PageHeader, btnClass } from '@/components/ui';
import { RestoreForm } from '@/components/backup-client';

export const metadata = { title: '備份與還原' };

export default async function BackupPage() {
  await requireAdminPage();
  const last = await db.one<any>("select created_at, user_name from audit_logs where entity_type = 'backup' and action = 'backup' order by created_at desc limit 1");
  const files = await db.one<{ n: number; bytes: string }>("select count(*)::int as n, coalesce(sum(size_bytes), 0) as bytes from cargo_attachments where storage = 'db'");
  return (
    <>
      <PageHeader title="備份與還原" back={{ href: '/settings', label: '系統設定' }} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="下載備份" sub={last ? `上次備份：${fmtDateTime(last.created_at)}（${last.user_name}）` : '尚未備份過'} />
          <div className="space-y-3 p-4 text-sm">
            <p>備份包含所有客戶、廠商、詢價、報價（含歷史版本）、成交、出貨、請款、結帳、收付款、行事曆、設定、使用者與操作紀錄。建議每月下載一次並另外保存。</p>
            <div className="flex flex-wrap gap-2">
              <a className={btnClass('primary')} href="/api/backup"><Download size={15} />下載備份（不含照片）</a>
              {(files?.n ?? 0) > 0 && <a className={btnClass('secondary')} href="/api/backup?files=1"><Download size={15} />下載備份（含資料庫內的 {files?.n} 個檔案）</a>}
            </div>
            {storageDriver() === 'supabase'
              ? <Alert tone="blue">照片存在 Supabase Storage，由 Supabase 保存，備份檔只記錄檔案資訊。</Alert>
              : <Alert tone="blue">目前照片存在資料庫內。檔案很多時備份檔會很大，建議另外設定 Supabase Storage。</Alert>}
            <Alert tone="blue">使用 Supabase 時，Supabase 也會每天自動備份資料庫（可在 Supabase 後台還原）。</Alert>
          </div>
        </Card>
        <Card>
          <CardHeader title="從備份還原" sub="會取代全部目前的資料" />
          <div className="space-y-3 p-4 text-sm">
            <Alert tone="red">還原後目前的資料會被備份檔內容取代，所有人都會被登出，請先下載一份目前的備份再還原。上傳檔案大小上限約 4MB。</Alert>
            <RestoreForm />
          </div>
        </Card>
      </div>
    </>
  );
}
