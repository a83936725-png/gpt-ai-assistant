import { FileText } from 'lucide-react';
import { db } from '@/lib/db';
import { ATTACHMENT_CATEGORY } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { softDelete } from '@/actions/master';
import { ActionButton, FileUploader } from './client';
import { Card, CardHeader, Empty } from './ui';

type Ref = 'inquiry_id' | 'supplier_quote_id' | 'order_id' | 'shipment_id' | 'receivable_id' | 'settlement_id';

export async function loadAttachments(ref: Ref, ids: string[]) {
  if (!ids.length) return [];
  return db.q<any>(
    `select a.*, u.display_name as uploader from cargo_attachments a left join users u on u.id = a.uploaded_by
      where a.${ref} = any($1) and a.deleted_at is null order by a.created_at`,
    [ids],
  );
}

export function Thumbs({ files, size = 'md', canDelete = true }: { files: any[]; size?: 'sm' | 'md'; canDelete?: boolean }) {
  const box = size === 'sm' ? 'h-14 w-14' : 'h-28 w-28';
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <div key={f.id} className={size === 'sm' ? '' : 'w-28'}>
          <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" title={`${f.file_name}（${f.uploader ?? ''} ${fmtDateTime(f.created_at)}）`}
            className={`flex ${box} items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50 hover:border-blue-400`}>
            {f.mime_type.startsWith('image/')
              ? <img src={`/api/files/${f.id}?v=thumb`} alt={f.file_name} loading="lazy" className="h-full w-full object-cover" />
              : <FileText className="text-slate-400" size={size === 'sm' ? 18 : 28} />}
          </a>
          {size === 'md' && (
            <div className="mt-1 flex items-center justify-between gap-1">
              <span className="truncate text-[11px] text-slate-500">{ATTACHMENT_CATEGORY[f.category] ?? ''}</span>
              {canDelete && <ActionButton variant="ghost" confirm={`刪除「${f.file_name}」？（可在資源回收筒復原）`} action={softDelete.bind(null, 'attachment', f.id)} className="!h-6 !px-1 text-[11px] text-red-500">刪除</ActionButton>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export async function AttachmentsCard({ title = '貨物照片與附件', refCol, id, category = 'photo', sub, also }: {
  title?: string; refCol: Ref; id: string; category?: string; sub?: string;
  /** 一併顯示別處傳的檔案（例如成交頁顯示報價時傳的貨物明細表），這裡只看不刪 */
  also?: { refCol: Ref; id: string; category: string; label: string };
}) {
  const files = await loadAttachments(refCol, [id]);
  const extra = also ? (await loadAttachments(also.refCol, [also.id])).filter((f) => f.category === also.category) : [];
  return (
    <Card>
      <CardHeader title={`${title}（${files.length + extra.length}）`} sub={sub ?? '照片永久保存在系統內，不受 LINE／Teams 下載期限影響'} actions={<FileUploader refs={{ [refCol]: id }} category={category} label="上傳照片／檔案" />} />
      <div className="p-4">
        {extra.length > 0 && also && (
          <div className={files.length ? 'mb-4' : ''}>
            <div className="mb-1.5 text-xs text-slate-500">{also.label}</div>
            <Thumbs files={extra} canDelete={false} />
          </div>
        )}
        {files.length ? <Thumbs files={files} /> : !extra.length && <Empty>尚未上傳</Empty>}
      </div>
    </Card>
  );
}
