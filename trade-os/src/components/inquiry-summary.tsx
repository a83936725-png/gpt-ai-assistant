import Link from 'next/link';
import { DIRECTIONS } from '@/lib/constants';
import { dims, fmtCbm, fmtKg } from '@/lib/format';
import { D } from '@/lib/calc';
import { Card } from './ui';

/** 報價單上方的貨物資料：一行一行的小標籤，手機上不會佔掉整個畫面；沒填的（件數 0、沒有路線）就不顯示 */
export function InquirySummary({ inq, items, totals, ch, linkInquiry = true }: { inq: any; items: any[]; totals: any; ch: any; linkInquiry?: boolean }) {
  const route = inq.origin || inq.destination ? `${inq.origin ?? '—'} → ${inq.destination ?? '—'}` : '';
  const sized = items.filter((it) => it.length_cm || it.width_cm || it.height_cm);
  const pos = (v: unknown) => v !== null && v !== undefined && v !== '' && D(v as string).gt(0);
  const facts: [string, string][] = [
    ['客戶', inq.customer_name],
    ['品名', inq.product_name],
    ['方向', `${DIRECTIONS[inq.direction] ?? ''}・${inq.transport_mode ?? ''}`],
    ...(route ? [['路線', route] as [string, string]] : []),
    ...(pos(totals.pieces) ? [['件數', String(totals.pieces)] as [string, string]] : []),
    ...(pos(totals.total_weight_kg) ? [['重量', `${fmtKg(totals.total_weight_kg)} KG`] as [string, string]] : []),
    ...(pos(totals.total_cbm) ? [['材積', `${fmtCbm(totals.total_cbm)} CBM`] as [string, string]] : []),
    ...(pos(ch.chargeable_weight_kg) ? [['計費重量', `${fmtKg(ch.chargeable_weight_kg)} KG`] as [string, string]] : []),
  ];
  return (
    <Card className="mb-4 px-4 py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
        <span className="text-xs font-medium text-slate-500">
          貨物資料（自動帶入）{linkInquiry && <Link className="link ml-1 font-normal" href={`/inquiries/${inq.id}`}>{inq.inquiry_no}</Link>}
        </span>
        {facts.map(([k, v]) => <span key={k}><span className="text-slate-500">{k}：</span>{v}</span>)}
      </div>
      {sized.length > 0 && (
        <div className="mt-1 text-xs text-slate-600">
          {sized.map((it) => `${it.name} ${dims(it.length_cm, it.width_cm, it.height_cm)}cm × ${it.quantity}件`).join('；')}
        </div>
      )}
    </Card>
  );
}
