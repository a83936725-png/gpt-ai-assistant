'use client';

import { useEffect, useState } from 'react';
import { Smartphone, X } from 'lucide-react';

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const KEY = 'install-tip-dismissed';

/** 手機上提示「加到主畫面」：iPhone 教怎麼按，Android 有安裝按鈕；已經裝了或按過「不用了」就不再出現 */
export function InstallTip() {
  const [kind, setKind] = useState<null | 'ios' | 'ios-other' | 'android'>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone;
    const phone = window.matchMedia('(max-width: 767px)').matches || window.matchMedia('(pointer: coarse)').matches;
    if (standalone || !phone || localStorage.getItem(KEY)) return;
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    setKind(ios ? (/CriOS|FxiOS|EdgiOS|Line\//.test(ua) ? 'ios-other' : 'ios') : 'android');
    const on = (e: Event) => { e.preventDefault(); setPrompt(e as Prompt); };
    window.addEventListener('beforeinstallprompt', on);
    return () => window.removeEventListener('beforeinstallprompt', on);
  }, []);
  if (!kind) return null;
  const close = () => { localStorage.setItem(KEY, '1'); setKind(null); };
  return (
    <div role="note" aria-label="加到主畫面" className="mb-4 flex items-start gap-3 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2.5 text-sm text-slate-700">
      <Smartphone size={20} className="mt-0.5 shrink-0 text-blue-700" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="font-medium text-slate-900">把「小三通」加到手機主畫面</div>
        <div className="mt-0.5 text-xs leading-relaxed text-slate-600">
          {kind === 'ios' && <>按 Safari 下方的「分享」<span aria-hidden>（方框加箭頭）</span>→「加入主畫面」→「新增」。以後點圖示就打開，像 App 一樣。</>}
          {kind === 'ios-other' && <>請先用 <b>Safari</b> 打開這個網址，再按「分享」→「加入主畫面」。（LINE、Chrome 裡面不能加）</>}
          {kind === 'android' && (prompt
            ? <>按「安裝」就會在主畫面多一個圖示，點了直接打開。</>
            : <>按瀏覽器右上角「⋮」→「加到主畫面」或「安裝應用程式」。</>)}
        </div>
        {kind === 'android' && prompt && (
          <button type="button" onClick={async () => { await prompt.prompt(); const r = await prompt.userChoice.catch(() => null); if (r?.outcome === 'accepted') close(); setPrompt(null); }}
            className="mt-2 inline-flex h-8 items-center rounded-md bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700">安裝</button>
        )}
      </div>
      <button type="button" onClick={close} aria-label="不用了，不再提示" title="不用了" className="-mr-1 rounded p-1 text-slate-400 hover:bg-white hover:text-slate-600"><X size={16} /></button>
    </div>
  );
}
