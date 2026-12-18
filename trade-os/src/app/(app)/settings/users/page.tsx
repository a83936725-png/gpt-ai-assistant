import { requireAdminPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { ROLES } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { Badge, Card, PageHeader, TableWrap } from '@/components/ui';
import { UserAdminActions, UserButton } from '@/components/settings-client';

export const metadata = { title: '帳號與權限' };

export default async function UsersPage() {
  await requireAdminPage();
  const users = await db.q<any>(
    `select id, username, display_name, email, role, can_view_cost, is_active, failed_attempts, locked_until, last_login_at,
            (locked_until is not null and locked_until > now()) as locked,
            (select count(*)::int from sessions s where s.user_id = u.id and s.expires_at > now()) as sessions
       from users u order by is_active desc, role, display_name`,
  );
  return (
    <>
      <PageHeader title="帳號與權限" back={{ href: '/settings', label: '系統設定' }} sub="管理者可以看全部資料；業務人員可以設定是否能看成本、毛利與廠商結帳" actions={<UserButton label="＋ 新增使用者" />} />
      <Card>
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>姓名</th><th>帳號</th><th>Email</th><th>角色</th><th>成本權限</th><th>狀態</th><th>上次登入</th><th>登入中裝置</th><th /></tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id}>
                <td className="font-medium">{u.display_name}</td>
                <td>{u.username}</td>
                <td>{u.email ?? '—'}</td>
                <td>{ROLES[u.role]}</td>
                <td>{u.role === 'admin' || u.can_view_cost ? <Badge tone="teal">可看成本</Badge> : <Badge>不可看成本</Badge>}</td>
                <td>{!u.is_active ? <Badge tone="red">已停用</Badge> : u.locked ? <Badge tone="amber">登入鎖定中</Badge> : <Badge tone="green">啟用</Badge>}</td>
                <td className="whitespace-nowrap text-xs">{fmtDateTime(u.last_login_at)}</td>
                <td className="num">{u.sessions}</td>
                <td className="whitespace-nowrap">
                  <span className="inline-flex flex-wrap gap-1">
                    <UserButton label="編輯" user={{ id: u.id, username: u.username, display_name: u.display_name, email: u.email, role: u.role, can_view_cost: u.can_view_cost, is_active: u.is_active }} />
                    <UserAdminActions id={u.id} locked={u.locked} />
                  </span>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </TableWrap>
      </Card>
    </>
  );
}
