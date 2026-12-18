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
  const data = await readFile(db, att);
  if (!data) return new Response('檔案不存在', { status: 404 });
  const inline = att.mime_type.startsWith('image/') || att.mime_type === 'application/pdf';
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': att.mime_type,
      'Content-Length': String(data.length),
      'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', att.file_name),
      'Cache-Control': 'private, max-age=86400',
      ...(att.mime_type === 'application/pdf' ? {} : { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
