import { StatsPanel } from '@/components/stats-panel';
import { redactSecrets } from '@/lib/pg-client';
import { loadStats } from '@/lib/stats';

export const dynamic = 'force-dynamic';

export default async function StatsPage() {
  let stats: Awaited<ReturnType<typeof loadStats>> | null = null;
  try {
    stats = await loadStats();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    console.error(`stats failed: ${redactSecrets(message)}`);
  }

  if (!stats) {
    return (
      <main className="error-panel">
        <h1>The stats could not be loaded</h1>
        <p>The address database is unavailable. Apply the migrations, then try again.</p>
      </main>
    );
  }

  return (
    <main className="register">
      <section className="intro">
        <p className="eyebrow">Stats</p>
        <h1>What the register holds</h1>
        <p className="lede">Masters, match decisions, the review backlog, and today&apos;s verification calls.</p>
      </section>
      <StatsPanel stats={stats} />
    </main>
  );
}
