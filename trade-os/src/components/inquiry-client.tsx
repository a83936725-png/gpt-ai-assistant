'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { duplicateInquiry, setInquiryStatus } from '@/actions/inquiries';
import { INQUIRY_STATUS, PRE_DEAL_STATUSES } from '@/lib/constants';
import { Button, cn, type ButtonVariant } from './ui';
import { Modal, useAction } from './client';
import { SupplierQuoteForm, type SupplierOption, type SupplierQuoteValue } from './forms/supplier-quote-form';

export function SupplierQuoteButton({ label, title, variant = 'primary', ...props }: {
  label: string; title: string; variant?: ButtonVariant; inquiryId: string; suppliers: SupplierOption[];
  rates: Record<string, string | null>; initial: SupplierQuoteValue; reviseOf?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant={variant} onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        {open && <SupplierQuoteForm {...props} onDone={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

export function InquiryStatusControl({ id, status }: { id: string; status: string }) {
  const { pending, error, run } = useAction();
  const change = (value: string) => {
    if (value === status) return;
    let reason: string | undefined;
    if (value === 'lost' || value === 'cancelled') {
      const r = window.prompt(value === 'lost' ? '標記為「未成交」。未成交原因（可空白）' : '標記為「已取消」。取消原因（可空白）');
      if (r === null) return;
      reason = r;
    }
    run(() => setInquiryStatus(id, value, reason));
  };
  return (
    <span className="inline-flex flex-col">
      <span role="radiogroup" aria-label="變更狀態" className="inline-flex flex-wrap gap-1">
        {PRE_DEAL_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={s === status}
            disabled={pending}
            onClick={() => change(s)}
            className={cn('h-7 rounded-md border px-2 text-xs transition-colors disabled:opacity-50',
              s === status ? 'border-blue-600 bg-blue-600 text-white' : s === 'lost' || s === 'cancelled' ? 'border-slate-300 bg-white text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50')}
          >{INQUIRY_STATUS[s].label}</button>
        ))}
      </span>
      {error && <span className="mt-1 text-xs text-red-600">{error}</span>}
    </span>
  );
}

export function DuplicateButton({ id }: { id: string }) {
  const router = useRouter();
  const { pending, run } = useAction();
  return (
    <Button size="md" variant="secondary" disabled={pending}
      onClick={() => run(() => duplicateInquiry(id), { onOk: (d: any) => router.push(`/inquiries/${d.id}/edit`) })}>
      複製為新詢價
    </Button>
  );
}
