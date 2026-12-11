import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, appPassword, readSession } from '@/lib/auth';
import { matchAddress } from '@/lib/match/pipeline';
import { MatchInputError, type InputChannel } from '@/lib/match/types';
import { redactSecrets } from '@/lib/pg-client';

export async function POST(request: NextRequest) {
  const secret = appPassword();
  if (!secret) return NextResponse.json({ error: 'Access is not configured' }, { status: 503 });
  const signedIn = await readSession(request.cookies.get(SESSION_COOKIE)?.value, secret);
  if (!signedIn) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: { input?: unknown; channel?: unknown };
  try {
    body = (await request.json()) as { input?: unknown; channel?: unknown };
  } catch {
    return NextResponse.json({ error: 'Enter an address' }, { status: 400 });
  }

  const input = typeof body.input === 'string' ? body.input : '';
  const channel: InputChannel = body.channel === 'ui' ? 'ui' : 'api';
  try {
    const result = await matchAddress(input, channel);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof MatchInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`match failed: ${redactSecrets(message)}`);
    return NextResponse.json({ error: 'The address database is unavailable' }, { status: 503 });
  }
}
