import 'server-only';
import { canViewCost, getUserFromRequest, type SessionUser } from './auth';
import { audit } from './audit';
import { db } from './db';

/** 匯出用：確認登入（與成本權限），並把 URL 參數轉成物件 */
export async function exportGuard(req: Request, opts: { cost?: boolean } = {}): Promise<{ user: SessionUser; sp: Record<string, string> } | Response> {
  const user = await getUserFromRequest(req);
  if (!user) return new Response('請先登入', { status: 401 });
  if (opts.cost && !canViewCost(user)) return new Response('沒有檢視成本的權限', { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  return { user, sp };
}

export async function logExport(user: SessionUser, entity: string, summary: string, id?: string) {
  await audit(db, user, { action: 'export', entity, id: id ?? null, summary });
}
