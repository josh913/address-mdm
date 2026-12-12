'use client';

import { useState } from 'react';
import { DEFAULT_WEIGHTS, type MatchWeights } from '@/lib/match/config';
import { formatScorePart, scoreParts } from '@/lib/match/breakdown';
import type { ReviewItem } from '@/lib/review';

export function ReviewOutcome({ label, fullAddress }: { label: string; fullAddress: string | null }) {
  return (
    <p className="note" data-review-outcome={label}>
      {label}
      {fullAddress ? ` — ${fullAddress}` : ''}
    </p>
  );
}

type Outcome = {
  review_id: string;
  label: string;
  full_address: string | null;
};

export function ReviewQueue({
  initialItems,
  weights = DEFAULT_WEIGHTS,
}: {
  initialItems: ReviewItem[];
  /** The weights the matcher used. Defaults are the §5.3 weights. */
  weights?: MatchWeights;
}) {
  const [items, setItems] = useState(initialItems);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [error, setError] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function act(item: ReviewItem, action: 'approve' | 'reject') {
    setError('');
    setPendingId(item.review_id);
    try {
      const response = await fetch('/api/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ review_id: item.review_id, action }),
      });
      const body = (await response.json()) as Outcome & { outcome_label?: string; error?: string };
      if (!response.ok) {
        setError(body.error || 'The review could not be saved');
        return;
      }
      setItems((current) => current.filter((row) => row.review_id !== item.review_id));
      setOutcomes((current) => [
        { review_id: item.review_id, label: body.outcome_label || body.label, full_address: body.full_address },
        ...current,
      ]);
    } catch {
      setError('The review could not be saved');
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="stack">
      {error ? <p className="alert">{error}</p> : null}
      {outcomes.length > 0 ? (
        <div className="stack" aria-live="polite">
          {outcomes.map((outcome) => (
            <ReviewOutcome key={outcome.review_id} label={outcome.label} fullAddress={outcome.full_address} />
          ))}
        </div>
      ) : null}
      {items.length === 0 ? <p className="lede">No addresses are waiting for review.</p> : null}
      {items.map((item) => (
        <article key={item.review_id} className="review-card">
          <h2>{item.raw_input}</h2>
          <dl className="parsed-grid">
            <div>
              <dt>Suggested master</dt>
              <dd>{item.suggested_address ?? 'None'}</dd>
            </div>
            <div>
              <dt>Score</dt>
              <dd className="code">{item.score == null ? '—' : item.score.toFixed(4)}</dd>
            </div>
            <div>
              <dt>Master ID</dt>
              <dd className="code">{item.suggested_master_id ?? '—'}</dd>
            </div>
          </dl>
          {item.component_scores ? (
            <ul className="score-parts">
              {scoreParts(item.component_scores, weights).map((part) => (
                <li
                  key={part.key}
                  data-score-part={part.key}
                  className={part.fullCredit ? 'code' : 'code score-short'}
                >
                  {formatScorePart(part)}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="match-actions">
            <button type="button" disabled={pendingId === item.review_id || !item.suggested_master_id} onClick={() => void act(item, 'approve')}>
              Approve
            </button>
            <button type="button" className="copper-button" disabled={pendingId === item.review_id} onClick={() => void act(item, 'reject')}>
              Reject
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
