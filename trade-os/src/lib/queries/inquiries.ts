import 'server-only';
import { db } from '../db';
import { isDate } from '../dates';
import { isUuid, likeAny } from '../validate';
import { DEAL_STATUSES, INQUIRY_STATUS } from '../constants';

export interface InquiryFilters {
  q?: string; status?: string; direction?: string; transport?: string; supplier?: string; from?: string; to?: string; deal?: string; customer?: string;
}

export function inquiryWhere(f: InquiryFilters) {
  const where = ['i.deleted_at is null'];
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (f.q?.trim()) {
    const k = p(likeAny(f.q));
    where.push(`(i.inquiry_no ilike ${k} or c.name ilike ${k} or i.product_name ilike ${k} or i.origin ilike ${k} or i.destination ilike ${k}
      or exists (select 1 from cargo_items ci where ci.inquiry_id = i.id and ci.name ilike ${k}))`);
  }
  if (f.status && INQUIRY_STATUS[f.status]) where.push(`i.status = ${p(f.status)}`);
  if (f.deal === 'yes') where.push(`i.status = any(${p(DEAL_STATUSES)})`);
  if (f.deal === 'no') where.push(`not (i.status = any(${p(DEAL_STATUSES)}))`);
  if (f.direction === 'import' || f.direction === 'export') where.push(`i.direction = ${p(f.direction)}`);
  if (f.transport) where.push(`i.transport_mode = ${p(f.transport)}`);
  if (isUuid(f.supplier)) where.push(`exists (select 1 from supplier_quotes sq where sq.inquiry_id = i.id and sq.supplier_id = ${p(f.supplier)} and sq.deleted_at is null)`);
  if (isUuid(f.customer)) where.push(`i.customer_id = ${p(f.customer)}`);
  if (isDate(f.from)) where.push(`i.inquiry_date >= ${p(f.from)}`);
  if (isDate(f.to)) where.push(`i.inquiry_date <= ${p(f.to)}`);
  return { where: where.join(' and '), params };
}

export async function listInquiries(f: InquiryFilters, limit = 50, offset = 0) {
  const { where, params } = inquiryWhere(f);
  const [rows, count] = await Promise.all([
    db.q<any>(
      `select i.*, c.name as customer_name, u.display_name as created_by_name,
          coalesce((select sum(quantity) from cargo_items ci where ci.inquiry_id = i.id), i.bulk_pieces, 0)::int as pieces,
          coalesce((select sum(total_weight_kg) from cargo_items ci where ci.inquiry_id = i.id), i.bulk_weight_kg) as total_weight_kg,
          coalesce((select sum(total_cbm) from cargo_items ci where ci.inquiry_id = i.id), i.bulk_cbm) as total_cbm,
          (select count(*)::int from cargo_attachments a where a.inquiry_id = i.id and a.deleted_at is null) as photo_count,
          (select string_agg(distinct s.name, '、') from supplier_quotes sq join suppliers s on s.id = sq.supplier_id
            where sq.inquiry_id = i.id and sq.deleted_at is null) as supplier_names,
          (select o.id from orders o where o.inquiry_id = i.id and o.deleted_at is null) as order_id
         from inquiries i join customers c on c.id = i.customer_id left join users u on u.id = i.created_by
        where ${where}
        order by i.inquiry_date desc, i.inquiry_no desc
        limit ${Number(limit)} offset ${Number(offset)}`,
      params,
    ),
    db.one<{ n: number }>(`select count(*)::int as n from inquiries i join customers c on c.id = i.customer_id where ${where}`, params),
  ]);
  return { rows, total: count?.n ?? 0 };
}
