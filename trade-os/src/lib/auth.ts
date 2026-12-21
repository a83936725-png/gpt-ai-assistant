/**
 * 登入與權限：每位使用者獨立帳號、密碼以 bcrypt 雜湊保存；
 * 登入後發一組隨機 token 放在 httpOnly cookie，資料庫只存 token 的 SHA-256。
 * 連續輸錯會暫時鎖定帳號，同一個 IP 短時間大量失敗也會被擋。
 */
import 'server-only';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { db, type Db } from './db';
import { UserError } from './errors';

export const COOKIE = 'tos_session';

export interface SessionUser {
  id: string;
  username: string;
  display_name: string;
  email: string | null;
  role: 'admin' | 'staff';
  can_view_cost: boolean;
}

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export function checkPasswordStrength(pw: string) {
  if (typeof pw !== 'string' || pw.length < 8) throw new UserError('密碼至少 8 個字元');
  if (pw.length > 128) throw new UserError('密碼太長');
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new UserError('密碼需同時包含英文字母與數字');
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || null;
}

export async function createSession(t: Db, userId: string, days: number) {
  const token = crypto.randomBytes(32).toString('base64url');
  const h = await headers();
  const expires = new Date(Date.now() + days * 86400_000);
  await t.q(
    'insert into sessions (id, user_id, expires_at, ip, user_agent) values ($1, $2, $3, $4, $5)',
    [sha256(token), userId, expires, await clientIp(), (h.get('user-agent') || '').slice(0, 300)],
  );
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIE !== '1',
    sameSite: 'lax',
    path: '/',
    expires,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.q('delete from sessions where id = $1', [sha256(token)]);
  jar.delete(COOKIE);
}

async function loadUserByToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token || token.length > 100) return null;
  return db.one<SessionUser>(
    `select u.id, u.username, u.display_name, u.email, u.role, u.can_view_cost
       from sessions s join users u on u.id = s.user_id
      where s.id = $1 and s.expires_at > now() and u.is_active`,
    [sha256(token)],
  );
}

/** 目前登入的使用者（同一個請求只查一次資料庫）。 */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  return loadUserByToken(jar.get(COOKIE)?.value);
});

/** 給 Route Handler 用（從 Request 讀 cookie）。 */
export async function getUserFromRequest(req: Request): Promise<SessionUser | null> {
  const cookie = req.headers.get('cookie') || '';
  const m = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  return loadUserByToken(m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : undefined);
}

export function canViewCost(u: SessionUser | null | undefined): boolean {
  return !!u && (u.role === 'admin' || u.can_view_cost);
}

/** 登入後要回去的頁面：只接受站內路徑（/ 開頭、不是 // 或 /\ 開頭），其他一律回首頁 */
export function safeNext(p: string | null | undefined): string | null {
  if (!p || typeof p !== 'string' || p.length > 500) return null;
  if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\') || /[\r\n]/.test(p)) return null;
  if (p === '/' || p.startsWith('/login') || p.startsWith('/setup')) return null;
  return p;
}

/** 沒登入：導向登入頁，並記下原本要開的頁面（從 LINE、Email 點連結進來，登入後直接回到那一頁） */
export async function redirectToLogin(): Promise<never> {
  const next = safeNext((await headers()).get('x-trade-path'));
  redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
}

/** 頁面用：沒登入就導向登入頁。 */
export async function requireUser(): Promise<SessionUser> {
  const u = await getUser();
  if (!u) return redirectToLogin();
  return u;
}

export async function requireCostPage(): Promise<SessionUser> {
  const u = await requireUser();
  if (!canViewCost(u)) redirect('/?denied=cost');
  return u;
}

export async function requireAdminPage(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== 'admin') redirect('/?denied=admin');
  return u;
}

/** Server Action 用：沒登入或沒權限直接丟錯誤（不導頁）。 */
export async function actionUser(opts: { cost?: boolean; admin?: boolean } = {}): Promise<SessionUser> {
  const u = await getUser();
  if (!u) throw new UserError('登入已過期，請重新登入');
  if (opts.admin && u.role !== 'admin') throw new UserError('只有管理者可以執行這個動作');
  if (opts.cost && !canViewCost(u)) throw new UserError('您沒有檢視成本與毛利的權限');
  return u;
}
