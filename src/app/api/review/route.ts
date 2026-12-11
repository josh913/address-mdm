import { NextResponse, type NextRequest } from 'next/server';
import { requireSession } from '@/lib/api-guard';
import { redactSecrets } from '@/lib/pg-client';
import { ReviewError, actOnReview } from '@/lib/review';

export async function POST(request: NextRequest) {
  const denied = await requireSession(request);
  if (denied) return denied;

  let body: { review_id?: unknown; action?: unknown; note?: unknown };
  try {
    body = (await request.json()) as { review_id?: unknown; action?: unknown; note?: unknown };
  } catch {
    return NextResponse.json({ error: 'Choose a review item' }, { status: 400 });
  }

  const reviewId = typeof body.review_id === 'string' ? body.review_id : '';
  const action = body.action === 'approve' || body.action === 'reject' ? body.action : null;
  const note = typeof body.note === 'string' ? body.note : undefined;
  if (!action) return NextResponse.json({ error: 'Choose approve or reject' }, { status: 400 });

  try {
    const result = await actOnReview(reviewId, action, note);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ReviewError) return NextResponse.json({ error: error.message }, { status: error.status });
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`review failed: ${redactSecrets(message)}`);
    return NextResponse.json({ error: 'The review could not be saved' }, { status: 503 });
  }
}
