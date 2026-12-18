import Link from 'next/link';
import { DIRECTIONS } from '@/lib/constants';
import { dims, fmtCbm, fmtKg } from '@/lib/format';
import { Card, CardHeader } from './ui';

export function InquirySummary({ inq, items, totals, ch }: { inq: any; items: any[]; totals: any; ch: any }) {
  return (
    <Card className="mb-4">
      <CardHeader title={<>詢價資料（自動帶入）<Link className="link ml-2 text-xs font-normal" href={`/inquiries/${inq.id}`}>{inq.inquiry_no}</Link></>} />
      <div className="grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><span className="text-slate-500">客戶：</span>{inq.customer_name}</div>
        <div><span className="text-slate-500">品名：</span>{inq.product_name}</div>
        <div><span className="text-slate-500">方向／運輸：</span>{DIRECTIONS[inq.direction]}・{inq.transport_mode}</div>
        <div><span className="text-slate-500">路線：</span>{inq.origin ?? '—'} → {inq.destination ?? '—'}</div>
        <div className="sm:col-span-2 lg:col-span-4 text-slate-600">
          {items.map((it) => `${it.name} ${dims(it.length_cm, it.width_cm, it.height_cm)}cm × ${it.quantity}件`).join('；')}
        </div>
        <div><span className="text-slate-500">件數：</span>{totals.pieces}</div>
        <div><span className="text-slate-500">總重量：</span>{fmtKg(totals.total_weight_kg)} KG</div>
        <div><span className="text-slate-500">總材積：</span>{fmtCbm(totals.total_cbm)} CBM</div>
        <div><span className="text-slate-500">計費重量：</span>{fmtKg(ch.chargeable_weight_kg)} KG</div>
      </div>
    </Card>
  );
}
