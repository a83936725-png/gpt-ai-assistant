import { db } from '@/lib/db';
import { canViewCost, getUserFromRequest } from '@/lib/auth';
import { json, sameOrigin } from '@/lib/http';
import { readFile } from '@/lib/storage';
import { isUuid } from '@/lib/validate';
import { readCargoWeight } from '@/lib/cargo-list-read';

export const runtime = 'nodejs';

const MAX_BYTES = 4.5 * 1024 * 1024;

/**
 * 讀貨物明細表的總重量，順便讀材積、件數（只讀，不存檔、不改資料）。
 * 傳 file（剛選的檔案）或 attachment_id（已經上傳的明細表）。
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: '來源不正確' }, 403);
  const user = await getUserFromRequest(req);
  if (!user) return json({ error: '請重新登入' }, 401);
  try {
    const form = await req.formData();
    const file = form.get('file');
    const attId = String(form.get('attachment_id') ?? '');
    let data: Buffer; let name: string; let mime: string;
    if (file instanceof Blob) {
      if (file.size > MAX_BYTES) return json({ error: '檔案太大（超過 4.5 MB），讀不到總重' }, 400);
      data = Buffer.from(await file.arrayBuffer());
      name = (file as File).name || 'upload';
      mime = file.type || '';
    } else if (isUuid(attId)) {
      const att = await db.one<any>('select * from cargo_attachments where id = $1 and deleted_at is null', [attId]);
      if (!att) return json({ error: '找不到這個檔案' }, 404);
      if ((att.supplier_quote_id || att.settlement_id || att.category === 'supplier_reply') && !canViewCost(user)) return json({ error: '沒有權限' }, 403);
      const buf = await readFile(db, att);
      if (!buf) return json({ error: '檔案不存在' }, 404);
      data = buf; name = att.file_name; mime = att.mime_type;
    } else {
      return json({ error: '沒有收到檔案' }, 400);
    }
    const r = await readCargoWeight(data, name, mime);
    if (!r.ok) return json({ error: r.error }, 200);
    const m = (x: { v: string; how: string } | null) => (x ? { v: x.v, how: x.how } : null);
    return json({ kind: r.kind, best: r.result.best, others: r.result.others, cbm: m(r.result.cbm), pieces: m(r.result.pieces) });
  } catch (err) {
    console.error('[cargo-list]', err);
    return json({ error: '讀取失敗，請手動填貨重' }, 500);
  }
}
