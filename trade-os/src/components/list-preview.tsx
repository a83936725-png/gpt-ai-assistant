'use client';

/** 清單「點一下就預覽」：整列可以點，Esc 關閉右側預覽 */
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { cn } from './ui';

export function PreviewRow({ href, active, children }: { href: string; active?: boolean; children: ReactNode }) {
  const router = useRouter();
  return (
    <tr
      aria-selected={active || undefined}
      className={cn('cursor-pointer', active ? 'bg-blue-50 hover:bg-blue-50' : 'hover:bg-slate-50')}
      onClick={(e) => {
        // 列裡面的連結、按鈕照原本的行為
        if ((e.target as HTMLElement).closest('a,button,input,select,textarea,label')) return;
        if (window.getSelection()?.toString()) return; // 正在選取文字時不要跳
        router.push(href, { scroll: false });
      }}
    >
      {children}
    </tr>
  );
}

export function ClosePanelOnEscape({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"]')) return;
      router.push(href, { scroll: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [href, router]);
  return null;
}
