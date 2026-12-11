import { MatchTester } from '@/components/match-tester';
import { verificationSettings } from '@/lib/verify/config';

export const dynamic = 'force-dynamic';

export default function MatchPage() {
  const live = verificationSettings().mode === 'live';
  return (
    <main className="register">
      <section className="intro">
        <p className="eyebrow">Match tester</p>
        <h1>Try one address</h1>
        <p className="lede">
          The tester normalizes the text, finds candidates, and shows the score, band, and linked master. A middle
          score waits in the review queue.
          {live
            ? ' A low score is checked with Geoapify. A master is created only when that check confirms the building.'
            : ' A low score records a verification stub and does not create a master.'}
        </p>
      </section>
      <MatchTester />
    </main>
  );
}
