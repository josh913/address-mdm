'use client';

import { useState } from 'react';

type Report = {
  checked: number;
  verified: number;
  linked: number;
  created: number;
  stillNotFound: number;
  unreadable: number;
};

export function ReassessButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<Report | null>(null);

  async function reassess() {
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/verify/reassess', { method: 'POST' });
      const body = (await response.json()) as Report & { error?: string };
      if (!response.ok) {
        setError(body.error || 'Stored results could not be re-checked');
        return;
      }
      setReport(body);
    } catch {
      setError('Stored results could not be re-checked');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="reassess">
      <button type="button" className="reassess-button" onClick={reassess} disabled={pending} data-reassess-button="">
        {pending ? 'Re-checking…' : 'Re-check stored results'}
      </button>
      {error ? <p className="alert">{error}</p> : null}
      {report ? (
        <p className="note" data-reassess-result="" aria-live="polite">
          Checked {report.checked}. {report.verified} now verified ({report.created} new, {report.linked} linked).{' '}
          {report.stillNotFound} stayed not found.
        </p>
      ) : null}
    </div>
  );
}
