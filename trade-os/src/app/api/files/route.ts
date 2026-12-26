import { tx } from '@/lib/db';
import { audit } from '@/lib/audit';
import { canViewCost, getUserFromRequest } from '@/lib/auth';
import { UserError } from '@/lib/errors';
import { json, sameOrigin } from '@/lib/http';
import { REF_COLUMNS, saveFile, type RefColumn } from '@/lib/storage';
import { isUuid } from '@/lib/validate';
import { ATTACHMENT_CATEGORY } from '@/lib/constants';

export const runtime = 'nodejs';

const TABLE: Record<RefColumn, string> = {
  inquiry_id: 'inquiries', supplier_quote_id: 'supplier_quotes', order_id: 'orders', shipment_id: 'shipments', receivable_id: 'receivables', settlement_id: 'settlements',
};

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: '來源不正確' }, 403);
  const user = await getUserFromRequest(req);
  if (!user) return json({ error: '請重新登入' }, 401);
  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) throw new UserError('沒有收到檔案');
    const category = String(form.get('category') || 'photo');
    if (!ATTACHMENT_CATEGORY[category]) throw new UserError('附件類別錯誤');
    const refs: Partial<Record<RefColumn, string>> = {};
    for (const c of REF_COLUMNS) {
      const v = form.get(c);
      if (v) {
        if (!isUuid(String(v))) throw new UserError('關聯資料錯誤');
        refs[c] = String(v);
      }
    }
    if (!Object.keys(refs).length) throw new UserError('附件必須屬於某一筆資料');
    if ((refs.supplier_quote_id || refs.settlement_id || category === 'supplier_reply') && !canViewCost(user)) throw new UserError('沒有權限');
    const name = (file as File).name || 'upload';
    const data = Buffer.from(await file.arrayBuffer());
    const thumbField = form.get('thumb');
    const thumb = thumbField instanceof Blob && thumbField.size ? Buffer.from(await thumbField.arrayBuffer()) : null;
    let mime = file.type || 'application/octet-stream';
    if (mime === 'application/octet-stream' && /\.(heic|heif)$/i.test(name)) mime = 'image/heic';
    // 有些電腦選 Excel／PDF 時瀏覽器給不出類型：照副檔名補上（仍只收允許的類型）
    else if (mime === 'application/octet-stream' && /\.pdf$/i.test(name)) mime = 'application/pdf';
    else if (mime === 'application/octet-stream' && /\.xlsx$/i.test(name)) mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    else if (mime === 'application/octet-stream' && /\.xls$/i.test(name)) mime = 'application/vnd.ms-excel';
    else if (mime === 'application/octet-stream' && /\.csv$/i.test(name)) mime = 'text/csv';
    const id = await tx(async (t) => {
      for (const [c, v] of Object.entries(refs)) {
        const ok = await t.one(`select 1 from ${TABLE[c as RefColumn]} where id = $1`, [v]);
        if (!ok) throw new UserError('找不到關聯的資料');
      }
      const attId = await saveFile(t, { data, thumb, fileName: name, mime, category, refs, userId: user.id });
      await audit(t, user, { action: 'create', entity: 'attachment', id: attId, summary: `上傳${ATTACHMENT_CATEGORY[category]}「${name}」`, after: { ...refs, category, size: data.length } });
      return attId;
    });
    return json({ id });
  } catch (err) {
    if (err instanceof UserError) return json({ error: err.message }, 400);
    console.error('[upload]', err);
    return json({ error: '上傳失敗，請稍後再試' }, 500);
  }
}
