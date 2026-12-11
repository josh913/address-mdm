import { NextResponse, type NextRequest } from 'next/server';
import { requireSession } from '@/lib/api-guard';
import { BatchInputError, runBatch } from '@/lib/batch';
import { redactSecrets } from '@/lib/pg-client';

export async function POST(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  let body: { csv?: unknown; filename?: unknown };
  try {
    body = (await request.json()) as { csv?: unknown; filename?: unknown };
  } catch {
    return NextResponse.json({ error: 'Choose a CSV file.' }, { status: 400 });
  }
  const csv = typeof body.csv === 'string' ? body.csv : '';
  const filename = typeof body.filename === 'string' ? body.filename : 'batch.csv';
  try {
    const result = await runBatch(csv, filename);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof BatchInputError) return NextResponse.json({ error: error.message }, { status: 400 });
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`batch failed: ${redactSecrets(message)}`);
    return NextResponse.json({ error: 'The batch could not be run' }, { status: 503 });
  }
}
