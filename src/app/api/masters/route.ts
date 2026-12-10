import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, appPassword, readSession } from '@/lib/auth';
import { searchMasters } from '@/lib/masters';
import { redactSecrets } from '@/lib/pg-client';

export async function GET(request: NextRequest) {
  const secret = appPassword();
  if (!secret) return NextResponse.json({ error: 'Access is not configured' }, { status: 503 });
  const signedIn = await readSession(request.cookies.get(SESSION_COOKIE)?.value, secret);
  if (!signedIn) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const params = request.nextUrl.searchParams;
  const page = Number(params.get('page') ?? '1');
  try {
    const result = await searchMasters({
      q: params.get('q') ?? '',
      city: params.get('city') ?? '',
      postalArea: params.get('postal_area') ?? '',
      origin: params.get('origin') ?? '',
      page: Number.isFinite(page) ? page : 1,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`master search failed: ${redactSecrets(message)}`);
    return NextResponse.json({ error: 'The address database is unavailable' }, { status: 503 });
  }
}
