import { NextResponse, type NextRequest } from 'next/server';
import { requireSession } from '@/lib/api-guard';
import { redactSecrets } from '@/lib/pg-client';
import { reassessStoredNotFound } from '@/lib/verify/reassess';

export async function POST(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  try {
    const report = await reassessStoredNotFound();
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`reassess failed: ${redactSecrets(message)}`);
    return NextResponse.json({ error: 'Stored results could not be re-checked' }, { status: 503 });
  }
}
