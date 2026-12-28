import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';
import { SESSION_COOKIE_PREFIX } from '@pos/core/session-cookie';

const PUBLIC_ROUTES = ['/auth/login', '/auth/register', '/api/auth/', '/api/v1/', '/invitacion/', '/confirmar-correo', '/avisos/apagar', '/api/health', '/api/ready'];

const isPublicRoute = (pathname: string) => PUBLIC_ROUTES.some((route) => pathname.startsWith(route));

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/confirmar-correo') || pathname.startsWith('/avisos/apagar')) {
    const response = NextResponse.next();
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  }

  if (isPublicRoute(pathname)) {
    return NextResponse.next();
  }

  if (!getSessionCookie(request, { cookiePrefix: SESSION_COOKIE_PREFIX })) {
    const loginUrl = new URL('/auth/login', request.url);
    loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$).*)',
  ],
};
