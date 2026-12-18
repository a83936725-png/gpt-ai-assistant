import crypto from 'node:crypto';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { json } from '@/lib/http';
import { runReminders } from '@/lib/domain/reminders';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** 每天早上 9 點（台北時間）由 Vercel Cron 呼叫；需帶 Authorization: Bearer CRON_SECRET */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization') || '';
  const expected = `Bearer ${secret}`;
  if (!secret || auth.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(expected))) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  const t = today();
  const result = await runReminders(t);
  // 清理過期的登入資料
  await db.q('delete from sessions where expires_at < now()');
  await db.q("delete from login_attempts where created_at < now() - interval '30 days'");
  await db.q(
    "insert into audit_logs (action, entity_type, summary, after) values ('generate', 'notification', $1, $2)",
    [`每日提醒（${t}）：寄出 ${result.sent}、失敗 ${result.failed}、未設定寄信 ${result.skipped}、重複略過 ${result.duplicate}`, JSON.stringify(result)],
  );
  return json({ ok: true, date: t, ...result });
}
