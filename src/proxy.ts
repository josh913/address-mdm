import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, appPassword, bearerMatches, readSession, safeNextPath } from '@/lib/auth';

const PUBLIC_PATHS = new Set(['/login', '/api/auth/login', '/api/auth/logout']);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const secret = appPassword();
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  let signedIn = secret ? await readSession(token, secret) : false;
  if (!signedIn && secret && pathname === '/api/health') {
    signedIn = await bearerMatches(request.headers.get('authorization'), secret);
  }
  if (signedIn) {
    const response = NextResponse.next();
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      { error: secret ? 'Unauthorized' : 'Access is not configured' },
      {
        status: secret ? 401 : 503,
        headers: { 'Cache-Control': pathname === '/api/health' ? 'private, no-store' : 'no-store' },
      },
    );
  }

  const login = request.nextUrl.clone();
  login.pathname = '/login';
  login.search = '';
  login.searchParams.set('next', safeNextPath(pathname));
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
