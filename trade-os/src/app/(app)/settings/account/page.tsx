import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { ROLES } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { Card, CardHeader, DL, PageHeader } from '@/components/ui';
import { ChangePasswordForm, QuoteContactForm } from '@/components/settings-client';

export const metadata = { title: '我的帳號' };

export default async function AccountPage() {
  const user = await requireUser();
  const u = await db.one<any>('select last_login_at, password_changed_at, quote_phone, quote_mobile from users where id = $1', [user.id]);
  return (
    <>
      <PageHeader title="我的帳號" back={{ href: '/settings', label: '系統設定' }} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="帳號資料" />
          <div className="p-4">
            <DL cols={2} items={[
              ['姓名', user.display_name], ['登入帳號', user.username], ['Email', user.email], ['角色', ROLES[user.role]],
              ['可看成本', user.role === 'admin' || user.can_view_cost ? '可以' : '不行'], ['上次登入', fmtDateTime(u?.last_login_at)],
              ['密碼最後變更', fmtDateTime(u?.password_changed_at)],
            ]} />
          </div>
        </Card>
        <Card>
          <CardHeader title="報價單上的聯絡方式" sub="印在報價單 From 底下" />
          <div className="p-4"><QuoteContactForm name={user.display_name} phone={u?.quote_phone ?? ''} mobile={u?.quote_mobile ?? ''} /></div>
        </Card>
        <Card>
          <CardHeader title="變更密碼" sub="變更後其他裝置會被登出" />
          <div className="p-4"><ChangePasswordForm /></div>
        </Card>
      </div>
    </>
  );
}
