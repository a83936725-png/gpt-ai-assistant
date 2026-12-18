import { requireAdminPage } from '@/lib/auth';
import { db } from '@/lib/db';
import { REMINDER_TYPES } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { MAIL_SOURCE_LABEL, getMailAccount, mailConfigured } from '@/lib/mail';
import { canEncrypt } from '@/lib/secret-box';
import { appName, getSettings, notifyEmails } from '@/lib/settings';
import { Alert, Badge, Card, CardHeader, Empty, PageHeader, TableWrap } from '@/components/ui';
import { MailAccountForm, MailTools, NotifyEmailsForm, ReminderRuleForm } from '@/components/settings-client';

export const metadata = { title: 'Email 提醒' };

export default async function RemindersPage() {
  const user = await requireAdminPage();
  const [s, rules, logs] = await Promise.all([
    getSettings(),
    db.q<any>('select * from reminder_rules'),
    db.q<any>('select * from notifications order by created_at desc limit 100'),
  ]);
  const envEmails = (process.env.NOTIFY_EMAIL || '').split(/[,\s]+/).filter(Boolean);
  const [mail, account] = await Promise.all([mailConfigured(), getMailAccount()]);
  const envSource = mail === 'resend' || mail === 'smtp' ? MAIL_SOURCE_LABEL[mail] : null;
  return (
    <>
      <PageHeader title="Email 提醒" back={{ href: '/settings', label: '系統設定' }} sub="每天早上 9 點（台北時間）自動檢查並寄出提醒；同一件事同一天只寄一次" />
      {!mail && <Alert className="mb-3">還沒設定寄信帳號，提醒信不會寄出。照下面 1 → 2 → 3 做一次就好。</Alert>}
      {!process.env.CRON_SECRET && <Alert className="mb-3">尚未設定 CRON_SECRET，每日自動提醒不會執行（可先用下方「立即執行」）。</Alert>}
      <Card className="mb-4">
        <CardHeader title="1. 寄信帳號" sub="系統用這個信箱寄出提醒信（建議用 Gmail）" />
        <div className="p-4">
          <MailAccountForm
            account={account ? { provider: account.provider, username: account.username, from_name: account.from_name, host: account.host, port: account.port, verified_at: account.verified_at ? String(account.verified_at) : null } : null}
            envSource={envSource}
            canEncrypt={canEncrypt()}
            defaultFromName={appName(s)}
          />
        </div>
      </Card>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="2. 通知 Email（收件人）" sub="所有提醒預設寄到這些信箱，例如小微的信箱" />
          <div className="p-4"><NotifyEmailsForm emails={s.notify.emails} envFallback={envEmails} /></div>
        </Card>
        <Card>
          <CardHeader title="3. 寄測試信" sub={`寄信方式：${mail ? MAIL_SOURCE_LABEL[mail] : '未設定'}`} />
          <div className="p-4"><MailTools defaultTo={notifyEmails(s)[0] ?? user.email ?? ''} /></div>
        </Card>
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        {Object.entries(REMINDER_TYPES).map(([k, v]) => {
          const r = rules.find((x) => x.rule_type === k);
          return (
            <Card key={k} className="p-4">
              <ReminderRuleForm type={k} label={v.label} hint={v.hint} value={{ enabled: r?.enabled ?? false, lead_days: r?.lead_days ?? [], recipients: r?.recipients ?? [] }} />
            </Card>
          );
        })}
      </div>
      <Card>
        <CardHeader title="寄送紀錄（最近 100 筆）" />
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>時間</th><th>類型</th><th>收件人</th><th>主旨</th><th className="num">項目</th><th>狀態</th><th>次數</th><th>錯誤</th></tr></thead>
            <tbody>{logs.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap text-xs">{fmtDateTime(l.sent_at ?? l.updated_at)}</td>
                <td className="text-xs">{REMINDER_TYPES[l.rule_type]?.label ?? l.rule_type}</td>
                <td>{l.recipient}</td>
                <td className="max-w-72 truncate" title={l.body ?? ''}>{l.subject}</td>
                <td className="num">{l.item_count}</td>
                <td>{l.status === 'sent' ? <Badge tone="green">已寄出</Badge> : l.status === 'skipped' ? <Badge tone="amber">未寄（未設定）</Badge> : <Badge tone="red">失敗</Badge>}</td>
                <td className="num">{l.attempts}</td>
                <td className="max-w-60 truncate text-xs text-red-600" title={l.error ?? ''}>{l.status === 'sent' ? '' : l.error}</td>
              </tr>
            ))}</tbody>
          </table>
          {!logs.length && <Empty>還沒有寄送紀錄</Empty>}
        </TableWrap>
      </Card>
    </>
  );
}
