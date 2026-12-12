import { ReviewQueue } from '@/components/review-queue';
import { matchConfig } from '@/lib/match/config';
import { listPendingReviews } from '@/lib/review';
import { redactSecrets } from '@/lib/pg-client';

export const dynamic = 'force-dynamic';

export default async function ReviewPage() {
  let items: Awaited<ReturnType<typeof listPendingReviews>> | null = null;
  try {
    items = await listPendingReviews();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`review queue failed: ${redactSecrets(message)}`);
  }

  if (!items) {
    return (
      <main className="error-panel">
        <h1>The review queue could not be loaded</h1>
        <p>The address database is unavailable. Apply the migrations, then try again.</p>
      </main>
    );
  }

  return (
    <main className="register">
      <section className="intro">
        <p className="eyebrow">Review</p>
        <h1>Decide the middle band</h1>
        <p className="lede">
          Approve links the input to the suggested master. Reject sends it to verification. A rejected address does not
          become a master unless verification confirms the building.
        </p>
      </section>
      <ReviewQueue initialItems={items} weights={matchConfig().weights} />
    </main>
  );
}
