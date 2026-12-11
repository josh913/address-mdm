import { MatchTester } from '@/components/match-tester';

export const dynamic = 'force-dynamic';

export default function MatchPage() {
  return (
    <main className="register">
      <section className="intro">
        <p className="eyebrow">v0.1 match tester</p>
        <h1>Try one address</h1>
        <p className="lede">
          The tester normalizes the text, finds candidates, and shows the score, band, and linked master. A low score
          records a verification stub and does not create a master.
        </p>
      </section>
      <MatchTester />
    </main>
  );
}
