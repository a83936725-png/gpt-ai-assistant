'use server';

import { db, tx } from '@/lib/db';
import { act } from '@/lib/act';
import { audit } from '@/lib/audit';
import {
  actionUser, checkPasswordStrength, clientIp, createSession, destroySession, hashPassword, verifyPassword,
} from '@/lib/auth';
import { UserError } from '@/lib/errors';
import { getSettings, setSetting } from '@/lib/settings';
import { parse, z, reqText, optText } from '@/lib/validate';

const DUMMY = '$2b$10$Dz5pHCw/0NM9MGXXfg6FxuV/Q69AUrlbM9ZyABnYLJvyPZOujOKOG';

export async function login(input: { username: string; password: string }) {
  return act(async () => {
    const username = String(input?.username ?? '').trim().slice(0, 60);
    const password = String(input?.password ?? '').slice(0, 200);
    if (!username || !password) throw new UserError('請輸入帳號與密碼');
    const ip = await clientIp();
    const s = await getSettings();
    const recent = await db.one<{ n: number }>(
      "select count(*)::int as n from login_attempts where ip = $1 and not success and created_at > now() - interval '15 minutes'",
      [ip],
    );
    if ((recent?.n ?? 0) >= 20) throw new UserError('嘗試次數過多，請 15 分鐘後再試');
    const u = await db.one<any>('select * from users where lower(username) = lower($1)', [username]);
    const ok = await verifyPassword(password, u?.password_hash ?? DUMMY);
    if (u && u.locked_until && new Date(u.locked_until) > new Date()) {
      await db.q('insert into login_attempts (username, ip, success) values ($1, $2, false)', [username, ip]);
      const mins = Math.ceil((new Date(u.locked_until).getTime() - Date.now()) / 60000);
      throw new UserError(`密碼錯誤次數過多，帳號暫時鎖定，請 ${mins} 分鐘後再試`);
    }
    if (!u || !ok || !u.is_active) {
      await tx(async (t) => {
        await t.q('insert into login_attempts (username, ip, success) values ($1, $2, false)', [username, ip]);
        if (u) {
          const fails = u.failed_attempts + 1;
          const lock = fails >= s.security.max_failed;
          await t.q(
            `update users set failed_attempts = $2, locked_until = case when $3 then now() + ($4 || ' minutes')::interval else locked_until end where id = $1`,
            [u.id, lock ? 0 : fails, lock, String(s.security.lock_minutes)],
          );
          await audit(t, null, { action: 'login_failed', entity: 'session', id: u.id, summary: `${u.display_name} 登入失敗${lock ? '（帳號暫時鎖定）' : ''}`, ip });
        }
      });
      throw new UserError(u && !u.is_active && ok ? '此帳號已停用' : '帳號或密碼錯誤');
    }
    await tx(async (t) => {
      await t.q('update users set failed_attempts = 0, locked_until = null, last_login_at = now() where id = $1', [u.id]);
      await t.q('insert into login_attempts (username, ip, success) values ($1, $2, true)', [username, ip]);
      await t.q('delete from sessions where expires_at < now()');
      await createSession(t, u.id, s.security.session_days);
      await audit(t, u, { action: 'login', entity: 'session', id: u.id, summary: `${u.display_name} 登入`, ip });
    });
  });
}

export async function logout() {
  return act(async () => {
    const u = await actionUser().catch(() => null);
    await destroySession();
    if (u) await audit(db, u, { action: 'logout', entity: 'session', id: u.id, summary: `${u.display_name} 登出` });
  });
}

const setupSchema = z.object({
  setup_key: optText(200),
  company_name: optText(60),
  username: reqText('帳號', 40),
  display_name: reqText('姓名', 40),
  email: optText(200),
  password: z.string(),
  notify_email: optText(200),
});

/** 第一次開通：建立第一位管理者（只有在還沒有任何使用者時可以執行） */
export async function setupSystem(input: unknown) {
  return act(async () => {
    const d = parse(setupSchema, input);
    const key = process.env.SETUP_KEY;
    if (key && d.setup_key !== key) throw new UserError('開通碼不正確');
    checkPasswordStrength(d.password);
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(d.username)) throw new UserError('帳號只能用英文、數字、._-，3～40 字');
    const emails = (d.notify_email || '').split(/[,\s]+/).filter(Boolean);
    for (const e of [...emails, d.email].filter(Boolean)) if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e!)) throw new UserError(`Email 格式錯誤：${e}`);
    await tx(async (t) => {
      await t.q('lock table users in exclusive mode');
      const n = await t.one<{ n: number }>('select count(*)::int as n from users');
      if ((n?.n ?? 0) > 0) throw new UserError('系統已開通，請直接登入');
      const u = await t.one<any>(
        `insert into users (username, display_name, email, password_hash, role, can_view_cost, password_changed_at)
         values ($1, $2, $3, $4, 'admin', true, now()) returning id, display_name`,
        [d.username, d.display_name, d.email, await hashPassword(d.password)],
      );
      const s = await getSettings(t);
      if (d.company_name) await setSetting(t, 'company', { name: d.company_name }, u.id);
      await setSetting(t, 'notify', { ...s.notify, emails: emails.length ? emails : (d.email ? [d.email] : []) }, u.id);
      await audit(t, u, { action: 'create', entity: 'user', id: u.id, summary: `系統開通，建立管理者 ${d.display_name}` });
      await createSession(t, u.id, s.security.session_days);
    });
  });
}

export async function changePassword(input: { current: string; next: string }) {
  return act(async () => {
    const u = await actionUser();
    const row = await db.one<any>('select password_hash from users where id = $1', [u.id]);
    if (!row || !(await verifyPassword(String(input?.current ?? ''), row.password_hash))) throw new UserError('目前密碼不正確');
    checkPasswordStrength(String(input?.next ?? ''));
    await tx(async (t) => {
      await t.q('update users set password_hash = $2, password_changed_at = now(), updated_at = now() where id = $1', [u.id, await hashPassword(input.next)]);
      await t.q('delete from sessions where user_id = $1', [u.id]);
      const s = await getSettings(t);
      await createSession(t, u.id, s.security.session_days);
      await audit(t, u, { action: 'password', entity: 'user', id: u.id, summary: `${u.display_name} 變更密碼（其他裝置已登出）` });
    });
  }, { message: '密碼已更新' });
}

/** 自己的聯絡方式：印在報價單（運費報價單版型）From 底下 */
export async function saveMyQuoteContact(input: { phone?: string; mobile?: string }) {
  return act(async () => {
    const u = await actionUser();
    const clean = (x: unknown) => { const v = String(x ?? '').trim().slice(0, 60); return v || null; };
    const phone = clean(input?.phone);
    const mobile = clean(input?.mobile);
    await tx(async (t) => {
      await t.q('update users set quote_phone = $2, quote_mobile = $3, updated_at = now() where id = $1', [u.id, phone, mobile]);
      await audit(t, u, { action: 'update', entity: 'user', id: u.id, summary: `${u.display_name} 更新報價單上的聯絡方式` });
    });
  }, { message: '已儲存' });
}
