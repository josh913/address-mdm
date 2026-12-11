import { BatchUpload } from '@/components/batch-upload';

export const dynamic = 'force-dynamic';

export default function BatchPage() {
  return (
    <main className="register">
      <section className="intro">
        <p className="eyebrow">Batch</p>
        <h1>Match a CSV</h1>
        <p className="lede">
          One address per row, up to 500. Each row runs the same pipeline as a single match. Verification calls count
          toward the daily budget. Rows past the cap are marked verification skipped (budget) and wait in the review
          queue.
        </p>
      </section>
      <BatchUpload />
    </main>
  );
}
