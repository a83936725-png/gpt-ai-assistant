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

async function decodeImage(file: Blob) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return null;
  return createImageBitmap(file).catch(() => null);
}

async function drawJpeg(bitmap: ImageBitmap, max: number, quality: number) {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // 透明背景（PNG 截圖）轉 JPEG 時用白底
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
}

/** 照片自動壓縮：最長邊 2048px、JPEG 品質 0.82（手機照片約 0.3～0.8MB）；已經夠小的 JPEG 不動。
 *  iPhone 的 HEIC 若瀏覽器能讀，會一併轉成 JPEG，其他電腦也能看。 */
export async function compressImage(file: File): Promise<Blob> {
  const bitmap = await decodeImage(file);
  if (!bitmap) return file;
  const small = Math.max(bitmap.width, bitmap.height) <= 2048;
  if (small && file.type === 'image/jpeg' && file.size < 1.2 * 1024 * 1024) return file;
  const blob = await drawJpeg(bitmap, 2048, 0.82);
  return blob && blob.size < file.size ? blob : (file.type === 'image/jpeg' || !blob ? file : blob);
}

/** 縮圖：最長邊 480px，列表與手機瀏覽用 */
export async function makeThumb(file: Blob): Promise<Blob | null> {
  const bitmap = await decodeImage(file);
  return bitmap ? drawJpeg(bitmap, 480, 0.72) : null;
}

/** 上傳一個檔案（自動壓縮、產生縮圖）。成功回傳 null，失敗回傳錯誤訊息 */
export async function uploadFile(f: File, fields: Record<string, string>): Promise<string | null> {
  const blob = await compressImage(f);
  const thumb = await makeThumb(blob);
  const fd = new FormData();
  const name = blob === f ? f.name : `${f.name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`;
  fd.append('file', blob, name);
  if (thumb) fd.append('thumb', thumb, 'thumb.jpg');
  Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
  const res = await fetch('/api/files', { method: 'POST', body: fd }).catch(() => null);
  if (res?.ok) return null;
  if (!res) return '連線失敗，請檢查網路後再試';
  if (res.status === 413) return '檔案太大（上限 4MB）';
  const body = await res.json().catch(() => ({}));
  return body.error || `上傳失敗（${res.status}）`;
}

/** 手機／平板（觸控螢幕）才顯示「拍照」按鈕 */
export function useTouchDevice() {
  const [touch, setTouch] = useState(false);
  useEffect(() => { setTouch(window.matchMedia('(pointer: coarse)').matches); }, []);
  return touch;
}

export function FileUploader({ refs, category = 'photo', label = '上傳照片', accept = 'image/*,application/pdf', onPicked }: {
  refs: Record<string, string>; category?: string; label?: string; accept?: string;
  /** 選好檔案時（開始上傳前）通知，例如明細表要順便讀總重 */
  onPicked?: (files: File[]) => void;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const touch = useTouchDevice();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const upload = async (files: FileList | File[] | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    onPicked?.(list);
    setError(null);
    const failed: string[] = [];
    for (let i = 0; i < list.length; i += 1) {
      setBusy(`上傳中 ${i + 1}/${list.length}…`);
      const err = await uploadFile(list[i], { ...refs, category });
      if (err) failed.push(`「${list[i].name}」${err}`);
    }
    setBusy(null);
    if (failed.length) setError(`${failed.length} 個檔案上傳失敗：${failed.join('；')}`);
    if (input.current) input.current.value = '';
    if (camera.current) camera.current.value = '';
    router.refresh();
  };
  // relative：藏著的選檔欄位（sr-only＝absolute）以按鈕為準，放在表格裡也不會跑出去把手機整頁撐寬
  const btn = 'relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-blue-300 bg-blue-50 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100';
  return (
    <div
      className={cn('inline-flex flex-col rounded-md', over && 'ring-2 ring-blue-400 ring-offset-2')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) upload(e.dataTransfer.files); }}
    >
      <div className={cn('flex flex-wrap gap-1.5', busy && 'pointer-events-none opacity-60')}>
        {touch && accept.includes('image') && (
          <label className={btn}>
            拍照
            <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => upload(e.target.files)} />
          </label>
        )}
        <label className={btn} title="可一次選多個檔案，也可以把檔案拖曳到這裡">
          {busy ?? `＋ ${label}`}
          <input ref={input} type="file" multiple accept={accept} className="sr-only" onChange={(e) => upload(e.target.files)} />
        </label>
      </div>
      {error && <span className="mt-1 max-w-xs text-xs text-red-600">{error}</span>}
    </div>
  );
}
