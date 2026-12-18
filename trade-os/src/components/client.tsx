'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { X, Copy, Check, Printer } from 'lucide-react';
import type { ActionResult } from '@/lib/errors';
import { Button, cn, type ButtonVariant } from './ui';

/** 呼叫 Server Action：處理載入中、錯誤訊息、成功後重新整理畫面 */
export function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(<T,>(fn: () => Promise<ActionResult<T>>, opts: { onOk?: (data: T | undefined) => void; refresh?: boolean } = {}) => {
    setError(null);
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) { setError(r.error); return; }
        opts.onOk?.(r.data);
        if (opts.refresh !== false) router.refresh();
      } catch (e) {
        setError('連線失敗，請檢查網路後再試一次');
        console.error(e);
      }
    });
  }, [router]);
  return { pending, error, setError, run };
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>;
}

/** 按鈕 → 確認 → 執行動作 */
export function ActionButton({
  action, confirm, children, variant = 'secondary', size = 'sm', onDone, className, prompt,
}: {
  action: (input?: string) => Promise<ActionResult<any>>;
  confirm?: string;
  prompt?: string;
  children: ReactNode;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  onDone?: (data: any) => void;
  className?: string;
}) {
  const { pending, error, run } = useAction();
  return (
    <span className="inline-flex flex-col">
      <Button
        variant={variant}
        size={size}
        className={className}
        disabled={pending}
        onClick={() => {
          let input: string | undefined;
          if (prompt) {
            const v = window.prompt(prompt);
            if (v === null) return;
            input = v;
          } else if (confirm && !window.confirm(confirm)) return;
          run(() => action(input), { onOk: onDone });
        }}
      >
        {pending ? '處理中…' : children}
      </Button>
      {error && <span className="mt-1 max-w-xs text-xs text-red-600">{error}</span>}
    </span>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-2 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" className={cn('mt-4 w-full rounded-lg bg-white shadow-xl sm:mt-10', wide ? 'max-w-4xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button type="button" aria-label="關閉" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

/** 開啟對話框的按鈕（裡面放表單） */
export function ModalButton({ label, title, children, variant = 'secondary', size = 'sm', wide }: {
  label: ReactNode; title: ReactNode; children: (close: () => void) => ReactNode; variant?: ButtonVariant; size?: 'sm' | 'md'; wide?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>{label}</Button>
      <Modal open={open} onClose={close} title={title} wide={wide}>{open && children(close)}</Modal>
    </>
  );
}

export function CopyButton({ text, label = '複製文字報價' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />}{done ? '已複製' : label}
    </Button>
  );
}

export function PrintButton({ label = '列印 / 存成 PDF' }: { label?: string }) {
  return <Button variant="primary" size="md" onClick={() => window.print()}><Printer size={16} />{label}</Button>;
}

/** 照片自動壓縮：最長邊 2560px、JPEG 品質 0.85（原圖小於 2.5MB 且不超過尺寸就不動） */
export async function compressImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const max = 2560;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 2.5 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
  return blob ?? file;
}

export function FileUploader({ refs, category = 'photo', label = '上傳照片', accept = 'image/*,application/pdf' }: {
  refs: Record<string, string>; category?: string; label?: string; accept?: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    const list = Array.from(files);
    for (let i = 0; i < list.length; i += 1) {
      const f = list[i];
      setBusy(`上傳中 ${i + 1}/${list.length}…`);
      const blob = await compressImage(f);
      const fd = new FormData();
      const name = blob === f ? f.name : f.name.replace(/\.[^.]+$/, '') + '.jpg';
      fd.append('file', blob, name);
      fd.append('category', category);
      Object.entries(refs).forEach(([k, v]) => fd.append(k, v));
      const res = await fetch('/api/files', { method: 'POST', body: fd }).catch(() => null);
      if (!res || !res.ok) {
        const msg = res ? (await res.json().catch(() => ({}))).error : '連線失敗';
        setError(`「${f.name}」上傳失敗：${msg || res?.status}`);
        break;
      }
    }
    setBusy(null);
    if (input.current) input.current.value = '';
    router.refresh();
  };
  return (
    <div className="inline-flex flex-col">
      <label className={cn('inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-blue-300 bg-blue-50 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100', busy && 'pointer-events-none opacity-60')}>
        {busy ?? `＋ ${label}`}
        <input ref={input} type="file" multiple accept={accept} className="sr-only" onChange={(e) => upload(e.target.files)} />
      </label>
      {error && <span className="mt-1 text-xs text-red-600">{error}</span>}
    </div>
  );
}
