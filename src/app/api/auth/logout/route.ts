import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, requestOrigin } from '@/lib/auth';

export async function POST(request: NextRequest) {
  const response = NextResponse.redirect(new URL('/login', requestOrigin(request)), 303);
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
  return response;
}
