/** 寄信：優先使用 Resend（RESEND_API_KEY），其次 SMTP（SMTP_HOST…）。金鑰只在伺服器端。 */
import 'server-only';

export interface MailInput { to: string; subject: string; html: string; text: string }

export function mailConfigured(): string | null {
  if (process.env.RESEND_API_KEY) return 'resend';
  if (process.env.SMTP_HOST && process.env.SMTP_USER) return 'smtp';
  return null;
}

export async function sendMail(m: MailInput): Promise<{ provider: string; id: string | null }> {
  const from = process.env.MAIL_FROM || 'Mini Trade OS <onboarding@resend.dev>';
  if (process.env.RESEND_API_KEY) {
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
    const nodemailer = (await import('nodemailer')).default;
    const port = Number(process.env.SMTP_PORT || 465);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    const info = await transport.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: m.to, subject: m.subject, html: m.html, text: m.text });
    return { provider: 'smtp', id: info.messageId ?? null };
  }
  throw new Error('尚未設定寄信服務（請設定 RESEND_API_KEY，或 SMTP_HOST / SMTP_USER / SMTP_PASS）');
}
