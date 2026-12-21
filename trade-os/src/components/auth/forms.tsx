'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { login, setupSystem } from '@/actions/auth';
import { Button, Field, Input } from '@/components/ui';
import { ErrorText, useAction } from '@/components/client';

export function LoginForm({ next }: { next?: string | null }) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ username: '', password: '' });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => { e.preventDefault(); run(() => login(f), { onOk: () => router.replace(next || '/'), refresh: false }); }}
    >
      <Field label="帳號"><Input name="username" autoComplete="username" autoFocus value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
      <Field label="密碼"><Input name="password" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <ErrorText error={error} />
      <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? '登入中…' : '登入'}</Button>
    </form>
  );
}

export function SetupForm({ needKey }: { needKey: boolean }) {
  const router = useRouter();
  const { pending, error, run } = useAction();
  const [f, setF] = useState({ setup_key: '', company_name: '', username: '', display_name: '', email: '', password: '', password2: '', notify_email: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const [local, setLocal] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (f.password !== f.password2) { setLocal('兩次輸入的密碼不一樣'); return; }
        setLocal(null);
        run(() => setupSystem(f), { onOk: () => router.replace('/'), refresh: false });
      }}
    >
      {needKey && <Field label="開通碼" required hint="部署時設定的 SETUP_KEY"><Input value={f.setup_key} onChange={set('setup_key')} /></Field>}
      <Field label="系統名稱" hint="顯示在左上角，例如公司或團隊名稱"><Input value={f.company_name} onChange={set('company_name')} placeholder="Mini Trade OS" /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="管理者帳號" required hint="英文、數字，登入用"><Input autoComplete="username" value={f.username} onChange={set('username')} /></Field>
        <Field label="姓名" required><Input value={f.display_name} onChange={set('display_name')} /></Field>
      </div>
      <Field label="個人 Email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="密碼" required hint="至少 8 碼，含英文與數字"><Input type="password" autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
        <Field label="再輸入一次密碼" required><Input type="password" autoComplete="new-password" value={f.password2} onChange={set('password2')} /></Field>
      </div>
      <Field label="提醒通知寄到哪個 Email" hint="每月結帳、請款、逾期提醒會寄到這裡；多個用逗號分隔，空白則使用個人 Email"><Input value={f.notify_email} onChange={set('notify_email')} /></Field>
      <ErrorText error={local ?? error} />
      <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? '開通中…' : '開通系統'}</Button>
    </form>
  );
}
