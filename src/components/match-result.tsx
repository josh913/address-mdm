import { GeoapifyCredit } from '@/components/attribution';
import type { MatchResponse } from '@/lib/match/types';

const SCORE_LABELS: Array<[keyof MatchResponse['candidates'][number]['component_scores'], string]> = [
  ['street_number', 'Number'],
  ['street_name', 'Street'],
  ['postal_code', 'Postal'],
  ['unit', 'Unit'],
  ['street_type', 'Type'],
  ['direction', 'Direction'],
  ['city', 'City'],
];

export function MatchResult({ result }: { result: MatchResponse }) {
  const parsed = [
    ['Unit', result.parsed.unit],
    ['Street number', result.parsed.street_number],
    ['Suffix', result.parsed.street_number_suffix],
    ['Street name', result.parsed.street_name],
    ['Street type', result.parsed.street_type],
    ['Direction', result.parsed.street_direction],
    ['City', cityLabel(result)],
    ['Province', result.parsed.province_state],
    ['Postal code', result.parsed.postal_code],
    ['Country', result.parsed.country],
  ];

  return (
    <div className="match-result" aria-live="polite">
      <section className="match-summary">
        <p className={`band band-${result.band}`}>{bandLabel(result.band)}</p>
        <dl>
          <div>
            <dt>Decision</dt>
            <dd>{decisionLabel(result.decision)}</dd>
          </div>
          <div>
            <dt>Score</dt>
            <dd className="code">{result.score == null ? '—' : result.score.toFixed(4)}</dd>
          </div>
          <div>
            <dt>Blocking layer</dt>
            <dd>{layerLabel(result.blocking_layer)}</dd>
          </div>
          <div>
            <dt>Verification</dt>
            <dd>{verificationLabel(result.verification_status)}</dd>
          </div>
          <div>
            <dt>Linked master</dt>
            <dd>{result.linked_master ? result.linked_master.full_address : 'None'}</dd>
          </div>
          <div>
            <dt>Master ID</dt>
            <dd className="code">{result.master_id ?? '—'}</dd>
          </div>
        </dl>
        {result.guard === 'unit_conflict' ? (
          <p className="note">Both sides have a unit and they differ, so the band is capped at review.</p>
        ) : null}
        {result.guard === 'unit_missing' ? (
          <p className="note">The input has no unit and this building has unit records, so it is not auto-linked.</p>
        ) : null}
        {result.verification_status === 'stub' ? (
          <p className="note">Verification is stubbed. No provider was called and no master was created.</p>
        ) : null}
        {result.verification_note ? <p className="note">{result.verification_note}</p> : null}
        {result.verification_status === 'not_found' ? <p className="note">not found</p> : null}
        {result.decision === 'new_master' ? <p className="note">verified and new master</p> : null}
        {result.match_method === 'verification_linked' ? <p className="note">verified and linked</p> : null}
        {showCredit(result.verification_status) ? <GeoapifyCredit /> : null}
      </section>

      <section>
        <h2>Parsed components</h2>
        <p className="result-count">
          Normalized: <span className="code">{result.normalized_text || '—'}</span>
        </p>
        <dl className="parsed-grid">
          {parsed.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || '—'}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="table-wrap">
        <table>
          <caption>Top candidates</caption>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Address</th>
              <th>Score</th>
              {SCORE_LABELS.map(([key, label]) => (
                <th key={key}>{label}</th>
              ))}
              <th>Master ID</th>
            </tr>
          </thead>
          <tbody>
            {result.candidates.length === 0 ? (
              <tr>
                <td colSpan={11} className="empty">
                  No candidates in this blocking layer.
                </td>
              </tr>
            ) : (
              result.candidates.map((candidate) => (
                <tr key={candidate.master_id}>
                  <td>{candidate.rank}</td>
                  <td>{candidate.full_address}</td>
                  <td className="code">{candidate.total_score.toFixed(4)}</td>
                  {SCORE_LABELS.map(([key]) => (
                    <td key={key} className="code">
                      {candidate.component_scores[key].toFixed(2)}
                    </td>
                  ))}
                  <td className="code">{candidate.master_id}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function cityLabel(result: MatchResponse): string | null {
  const city = result.parsed.city;
  const input = result.parsed.city_input;
  if (city && input && input !== city) return `${input} → ${city}`;
  return city ?? input;
}

function bandLabel(band: MatchResponse['band']): string {
  if (band === 'strong') return 'Strong link';
  if (band === 'middle') return 'Review';
  return 'Low — verification';
}

function decisionLabel(decision: MatchResponse['decision']): string {
  if (decision === 'linked') return 'Linked';
  if (decision === 'in_review') return 'In review';
  if (decision === 'new_master') return 'New master';
  return 'Unresolved';
}

function verificationLabel(status: MatchResponse['verification_status']): string {
  if (status === 'not_called') return 'Not called';
  if (status === 'stub') return 'Stub';
  if (status === 'verified') return 'Verified';
  if (status === 'not_found') return 'Not found';
  if (status === 'skipped_budget') return 'verification skipped (budget)';
  if (status === 'error') return 'Error';
  return 'Partial';
}

function showCredit(status: MatchResponse['verification_status']): boolean {
  return status !== 'not_called' && status !== 'stub';
}

function layerLabel(layer: MatchResponse['blocking_layer']): string {
  if (layer === 'postal') return 'Postal code';
  if (layer === 'fsa') return 'FSA';
  if (layer === 'city_alias') return 'City alias';
  if (layer === 'province_fallback') return 'Province fallback';
  return 'None';
}
