import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, appPassword, bearerMatches, readSession } from '@/lib/auth';

const PRIVATE_NO_STORE = { 'Cache-Control': 'private, no-store' };

/** Returns an error response when the caller is signed out, otherwise null. */
export async function requireSession(request: NextRequest): Promise<NextResponse | null> {
  const secret = appPassword();
  if (!secret) return NextResponse.json({ error: 'Access is not configured' }, { status: 503 });
  const signedIn = await readSession(request.cookies.get(SESSION_COOKIE)?.value, secret);
  if (!signedIn) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return null;
}

/**
 * Session cookie or `Authorization: Bearer <APP_PASSWORD>` (APP-005, D-021).
 * Returns an error response when neither is valid, otherwise null.
 * Every refusal sends `Cache-Control: private, no-store`.
 */
export async function requireHealthAccess(request: NextRequest): Promise<NextResponse | null> {
  const secret = appPassword();
  if (!secret) {
    return NextResponse.json({ error: 'Access is not configured' }, { status: 503, headers: PRIVATE_NO_STORE });
  }
  const signedIn = await readSession(request.cookies.get(SESSION_COOKIE)?.value, secret);
  if (signedIn) return null;
  if (await bearerMatches(request.headers.get('authorization'), secret)) return null;
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: PRIVATE_NO_STORE });
}
