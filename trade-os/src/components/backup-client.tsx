'use client';

import { useState } from 'react';
import { Button, Field, Input } from './ui';
import { ErrorText } from './client';

export function RestoreForm() {
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (!file) { setError('請選擇備份檔'); return; }
        if (!window.confirm('還原會用備份檔「取代全部目前的資料」，而且所有人都需要重新登入。確定要繼續？')) return;
        setPending(true);
        try {
          const fd = new FormData();
          fd.append('file', file);
          fd.append('confirm', confirm);
          const res = await fetch('/api/backup', { method: 'POST', body: fd });
          const body = await res.json().catch(() => ({ ok: false, error: `還原失敗（${res.status}）` }));
          if (!body.ok) { setError(body.error); return; }
          window.alert('還原完成，請用備份裡的帳號重新登入。');
          window.location.href = '/login';
        } catch {
          setError('連線失敗，請再試一次');
        } finally {
          setPending(false);
        }
      }}
    >
      <Field label="備份檔（.json）" required><Input type="file" accept="application/json,.json" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
      <Field label="請輸入「確認還原」" required><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="確認還原" /></Field>
      <ErrorText error={error} />
      <Button type="submit" variant="danger" disabled={pending || confirm !== '確認還原' || !file}>{pending ? '還原中…' : '從備份還原'}</Button>
    </form>
  );
}
