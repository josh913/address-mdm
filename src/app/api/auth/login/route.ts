import { NextResponse, type NextRequest } from 'next/server';
import {
  SESSION_COOKIE,
  appPassword,
  cookieOptions,
  passwordMatches,
  requestIsSecure,
  requestOrigin,
  safeNextPath,
  signSession,
} from '@/lib/auth';

export async function POST(request: NextRequest) {
  const secret = appPassword();
  if (!secret) {
    return NextResponse.json({ error: 'Access is not configured' }, { status: 503 });
  }

  const contentType = request.headers.get('content-type') ?? '';
  let password = '';
  let nextPath = '/';
  const formPost = !contentType.includes('application/json');
  if (formPost) {
    const form = await request.formData();
    password = String(form.get('password') ?? '');
    nextPath = safeNextPath(typeof form.get('next') === 'string' ? String(form.get('next')) : null);
  } else {
    const body = (await request.json().catch(() => null)) as { password?: unknown; next?: unknown } | null;
    password = typeof body?.password === 'string' ? body.password : '';
    nextPath = safeNextPath(typeof body?.next === 'string' ? body.next : null);
  }

  if (!(await passwordMatches(password, secret))) {
    if (formPost) {
      const url = new URL('/login', requestOrigin(request));
      url.searchParams.set('error', '1');
      return NextResponse.redirect(url, 303);
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const token = await signSession(secret);
  const secure = requestIsSecure(request);
  if (formPost) {
    const response = NextResponse.redirect(new URL(nextPath, requestOrigin(request)), 303);
    response.cookies.set(SESSION_COOKIE, token, cookieOptions(secure));
    return response;
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, token, cookieOptions(secure));
  return response;
}
