import Link from 'next/link';
import { Archive, Bell, Calculator, ClipboardList, KeyRound, Settings2, Trash2, Users, Wallet } from 'lucide-react';
import { canViewCost, requireUser } from '@/lib/auth';
import { mailConfigured } from '@/lib/mail';
import { storageDriver } from '@/lib/storage';
import { Alert, PageHeader } from '@/components/ui';

export const metadata = { title: '系統設定' };

export default async function SettingsPage() {
  const user = await requireUser();
  const admin = user.role === 'admin';
  const cost = canViewCost(user);
  const items = [
    { href: '/settings/account', icon: KeyRound, title: '我的帳號', sub: '變更密碼', show: true },
    { href: '/settings/users', icon: Users, title: '帳號與權限', sub: '新增使用者、是否可看成本、停用、重設密碼', show: admin },
    { href: '/settings/rules', icon: Calculator, title: '計費規則', sub: '各廠商的材積重量、計費重量、最低計費與進位方式', show: cost },
    { href: '/settings/settlement', icon: Wallet, title: '結帳規則', sub: '每月結帳提醒日、結帳截止日、依據日期', show: admin },
    { href: '/settings/reminders', icon: Bell, title: 'Email 提醒', sub: '通知 Email、提醒時間、測試信、寄送紀錄', show: admin },
    { href: '/settings/general', icon: Settings2, title: '一般設定', sub: '系統名稱、運輸方式、預設匯率、報價條款、編號、登入安全', show: admin },
    { href: '/settings/audit', icon: ClipboardList, title: '操作紀錄', sub: '誰在什麼時間修改了什麼', show: admin },
    { href: '/settings/trash', icon: Trash2, title: '資源回收筒', sub: '復原刪除的資料', show: true },
    { href: '/settings/backup', icon: Archive, title: '備份與還原', sub: '下載完整備份、從備份還原', show: admin },
  ].filter((x) => x.show);
  const mail = mailConfigured();
  return (
    <>
      <PageHeader title="系統設定" />
      {admin && !mail && <Alert className="mb-3">尚未設定寄信服務，Email 提醒不會寄出。請在 Vercel 環境變數設定 RESEND_API_KEY 與 MAIL_FROM（或 SMTP_HOST / SMTP_USER / SMTP_PASS）。</Alert>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <Link key={it.href} href={it.href} className="flex gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow">
              <Icon className="mt-0.5 shrink-0 text-blue-600" size={22} />
              <div><div className="font-semibold">{it.title}</div><div className="text-sm text-slate-500">{it.sub}</div></div>
            </Link>
          );
        })}
      </div>
      {admin && (
        <div className="mt-6 text-xs text-slate-400">
          寄信服務：{mail ?? '未設定'}・照片儲存：{storageDriver() === 'supabase' ? 'Supabase Storage' : '資料庫'}・時區：Asia/Taipei
        </div>
      )}
    </>
  );
}
