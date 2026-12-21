import { NextResponse, type NextRequest } from 'next/server';

/**
 * 記下使用者要開的頁面（給「沒登入 → 登入後回到原本那一頁」用）。
 * 只加一個內部 header，不檢查登入、不改任何回應；登入檢查還是在頁面的 requireUser。
 */
export function proxy(req: NextRequest) {
  const h = new Headers(req.headers);
  h.set('x-trade-path', `${req.nextUrl.pathname}${req.nextUrl.search}`);
  return NextResponse.next({ request: { headers: h } });
}

export const config = {
  matcher: ['/((?!api/|_next/|login|setup|manifest\\.webmanifest|icon|apple-icon|favicon).*)'],
};
