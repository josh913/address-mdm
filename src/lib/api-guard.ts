import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, appPassword, readSession } from '@/lib/auth';

/** Returns an error response when the caller is signed out, otherwise null. */
export async function requireSession(request: NextRequest): Promise<NextResponse | null> {
  const secret = appPassword();
  if (!secret) return NextResponse.json({ error: 'Access is not configured' }, { status: 503 });
  const signedIn = await readSession(request.cookies.get(SESSION_COOKIE)?.value, secret);
  if (!signedIn) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return null;
}
