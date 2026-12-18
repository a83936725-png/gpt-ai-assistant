import { getUserFromRequest } from '@/lib/auth';
import { audit } from '@/lib/audit';
import { db } from '@/lib/db';
import { today } from '@/lib/dates';
import { UserError } from '@/lib/errors';
import { contentDisposition, json, sameOrigin } from '@/lib/http';
import { exportBackup, restoreBackup } from '@/lib/backup';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** 下載完整備份（管理者） */
export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return new Response('請先登入', { status: 401 });
  if (user.role !== 'admin') return new Response('只有管理者可以備份', { status: 403 });
  const files = new URL(req.url).searchParams.get('files') === '1';
  const data = await exportBackup(files);
  await audit(db, user, { action: 'backup', entity: 'backup', summary: `下載完整備份${files ? '（含資料庫內的照片）' : ''}` });
  return new Response(JSON.stringify(data), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': contentDisposition('attachment', `mini-trade-os-backup-${today()}.json`),
      'Cache-Control': 'no-store',
    },
  });
}

/** 從備份還原（管理者；會取代全部資料，所有人需要重新登入） */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false, error: '來源不正確' }, 403);
  const user = await getUserFromRequest(req);
  if (!user) return json({ ok: false, error: '請先登入' }, 401);
  if (user.role !== 'admin') return json({ ok: false, error: '只有管理者可以還原' }, 403);
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (form?.get('confirm') !== '確認還原') return json({ ok: false, error: '請輸入「確認還原」' }, 400);
  if (!(file instanceof File)) return json({ ok: false, error: '請選擇備份檔' }, 400);
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return json({ ok: false, error: '備份檔格式錯誤（不是 JSON）' }, 400);
  }
  try {
    const counts = await restoreBackup(data);
    await audit(db, null, { action: 'import', entity: 'backup', summary: `${user.display_name} 從備份還原（${file.name}），所有人需重新登入`, after: counts });
    return json({ ok: true, counts });
  } catch (e) {
    if (e instanceof UserError) return json({ ok: false, error: e.message }, 400);
    console.error('[restore]', e);
    return json({ ok: false, error: `還原失敗，資料沒有變動：${(e as Error).message}` }, 500);
  }
}
