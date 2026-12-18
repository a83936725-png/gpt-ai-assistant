import { db } from '@/lib/db';
import { canViewCost, getUserFromRequest } from '@/lib/auth';
import { contentDisposition } from '@/lib/http';
import { readFile } from '@/lib/storage';
import { isUuid } from '@/lib/validate';

export const runtime = 'nodejs';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUserFromRequest(req);
  if (!user) return new Response('請先登入', { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return new Response('Not found', { status: 404 });
  const att = await db.one<any>('select * from cargo_attachments where id = $1', [id]);
  if (!att) return new Response('Not found', { status: 404 });
  if ((att.supplier_quote_id || att.settlement_id || att.category === 'supplier_reply') && !canViewCost(user)) return new Response('Forbidden', { status: 403 });
  // ?v=thumb：列表用小縮圖；沒有縮圖（舊檔或非圖片）就給原檔
  const wantThumb = new URL(req.url).searchParams.get('v') === 'thumb';
  const thumb = wantThumb ? await readFile(db, att, 'thumb') : null;
  const data = thumb ?? await readFile(db, att);
  if (!data) return new Response('檔案不存在', { status: 404 });
  const mime = thumb ? 'image/jpeg' : att.mime_type;
  const inline = mime.startsWith('image/') || mime === 'application/pdf';
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': mime,
      'Content-Length': String(data.length),
      'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', att.file_name),
      // 檔案上傳後不會再變動，瀏覽器可快取一週（private：只存在使用者自己的裝置）
      'Cache-Control': 'private, max-age=604800',
      ...(mime === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
