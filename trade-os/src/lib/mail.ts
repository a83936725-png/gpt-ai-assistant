/**
 * 寄信：優先順序
 *   1. Vercel 環境變數 RESEND_API_KEY
 *   2. Vercel 環境變數 SMTP_HOST / SMTP_USER / SMTP_PASS
 *   3. 系統設定裡填的寄信帳號（Gmail 應用程式密碼或其他 SMTP，密碼加密保存）
 * 金鑰與密碼只在伺服器端使用。
 */
import 'server-only';
import { db } from './db';
import { open } from './secret-box';

export interface MailInput { to: string; subject: string; html: string; text: string }

export interface MailAccountRow {
  provider: 'gmail' | 'smtp';
  host: string;
  port: number;
  username: string;
  secret_enc: string;
  from_name: string | null;
  verified_at: string | null;
  updated_at: string;
}

export const GMAIL = { host: 'smtp.gmail.com', port: 465 } as const;

export async function getMailAccount(): Promise<MailAccountRow | null> {
  try {
    return await db.one<MailAccountRow>('select provider, host, port, username, secret_enc, from_name, verified_at, updated_at from mail_account where id = 1');
  } catch {
    return null; // 尚未套用 migration 時
  }
}

export type MailSource = 'resend' | 'smtp' | 'account';

/** 目前用哪一種方式寄信；都沒有設定時回傳 null */
export async function mailConfigured(): Promise<MailSource | null> {
  if (process.env.RESEND_API_KEY) return 'resend';
  if (process.env.SMTP_HOST && process.env.SMTP_USER) return 'smtp';
  return (await getMailAccount()) ? 'account' : null;
}

export const MAIL_SOURCE_LABEL: Record<MailSource, string> = {
  resend: 'Resend（Vercel 環境變數）',
  smtp: 'SMTP（Vercel 環境變數）',
  account: '系統設定的寄信帳號',
};

export interface SmtpConfig { host: string; port: number; user: string; pass: string; from: string }

export async function smtpTransport(c: Pick<SmtpConfig, 'host' | 'port' | 'user' | 'pass'>) {
  const nodemailer = (await import('nodemailer')).default;
  return nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: c.port === 465,
    auth: { user: c.user, pass: c.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

/** 把 SMTP 常見錯誤翻成看得懂的中文 */
export function explainSmtpError(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string };
  const msg = String(err?.message || e);
  if (err?.code === 'EAUTH' || err?.responseCode === 535 || /Username and Password not accepted|Invalid login|BadCredentials/i.test(msg)) {
    return '帳號或應用程式密碼不正確。Gmail 要用「應用程式密碼」（16 個字母），不是平常登入的密碼。';
  }
  if (/Application-specific password required|534/i.test(msg)) {
    return 'Gmail 要求使用「應用程式密碼」：請先開啟兩步驟驗證，再建立應用程式密碼。';
  }
  if (err?.code === 'ETIMEDOUT' || err?.code === 'ECONNECTION' || err?.code === 'ESOCKET' || err?.code === 'ENOTFOUND') {
    return `連不到寄信伺服器（${err.code}），請確認主機與連接埠。`;
  }
  return msg.slice(0, 300);
}

export async function sendMail(m: MailInput): Promise<{ provider: string; id: string | null }> {
  if (process.env.RESEND_API_KEY) {
    const from = process.env.MAIL_FROM || 'Mini Trade OS <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(body as any)?.message || JSON.stringify(body).slice(0, 200)}`);
    return { provider: 'resend', id: (body as any)?.id ?? null };
  }
  if (process.env.SMTP_HOST && process.env.SMTP_USER) {
    const transport = await smtpTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 465), user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '',
    });
    try {
      const info = await transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: m.to, subject: m.subject, html: m.html, text: m.text });
      return { provider: 'smtp', id: info.messageId ?? null };
    } catch (e) {
      throw new Error(explainSmtpError(e));
    }
  }
  const acc = await getMailAccount();
  if (acc) {
    const transport = await smtpTransport({ host: acc.host, port: acc.port, user: acc.username, pass: open(acc.secret_enc) });
    const name = (acc.from_name || '').replace(/["<>\r\n]/g, '').trim();
    try {
      const info = await transport.sendMail({ from: name ? `"${name}" <${acc.username}>` : acc.username, to: m.to, subject: m.subject, html: m.html, text: m.text });
      return { provider: acc.provider, id: info.messageId ?? null };
    } catch (e) {
      throw new Error(explainSmtpError(e));
    }
  }
  throw new Error('尚未設定寄信帳號（請到「系統設定 → Email 提醒」填寫）');
}
