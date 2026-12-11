'use client';

import { useState } from 'react';
import { MatchResult } from '@/components/match-result';
import type { MatchResponse } from '@/lib/match/types';

const EXAMPLES = ['12261 Yonge St, Richmond Hill', '1810 rue masson app 3 montreal'];

export function MatchTester() {
  const [input, setInput] = useState('');
  const [result, setResult] = useState<MatchResponse | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(value: string) {
    const address = value.trim();
    setInput(value);
    setError('');
    setResult(null);
    if (!address) {
      setError('Enter an address');
      return;
    }
    setPending(true);
    try {
      const response = await fetch('/api/match', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: address, channel: 'ui' }),
      });
      const body = (await response.json()) as MatchResponse & { error?: string };
      if (!response.ok) {
        setError(body.error || 'The match could not be run');
        return;
      }
      setResult(body);
    } catch {
      setError('The match could not be run');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="match-tester">
      <form
        className="match-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(input);
        }}
      >
        <label htmlFor="match-input">Address</label>
        <textarea
          id="match-input"
          name="input"
          rows={3}
          value={input}
          placeholder="12261 Yonge St, Richmond Hill"
          autoComplete="off"
          onChange={(event) => setInput(event.target.value)}
        />
        <div className="match-actions">
          <button type="submit" disabled={pending}>
            {pending ? 'Matching…' : 'Match'}
          </button>
          {EXAMPLES.map((example) => (
            <button key={example} type="button" className="ghost-button" disabled={pending} onClick={() => void submit(example)}>
              {example}
            </button>
          ))}
        </div>
      </form>
      {error ? <p className="alert">{error}</p> : null}
      {result ? <MatchResult result={result} /> : null}
    </div>
  );
}
