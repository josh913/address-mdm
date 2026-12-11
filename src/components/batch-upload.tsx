'use client';

import { useState, type FormEvent } from 'react';
import type { BatchRow } from '@/lib/batch';

export function BatchUpload() {
  const [file, setFile] = useState<File | null>(null);
  const [results, setResults] = useState<BatchRow[] | null>(null);
  const [csv, setCsv] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setResults(null);
    setCsv('');
    if (!file) {
      setError('Choose a CSV file.');
      return;
    }
    setPending(true);
    try {
      const text = await file.text();
      const response = await fetch('/api/batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ csv: text, filename: file.name }),
      });
      const body = (await response.json()) as { results?: BatchRow[]; csv?: string; error?: string };
      if (!response.ok) {
        setError(body.error || 'The batch could not be run');
        return;
      }
      setResults(body.results ?? []);
      setCsv(body.csv ?? '');
    } catch {
      setError('The batch could not be run');
    } finally {
      setPending(false);
    }
  }

  function download() {
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'batch-results.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack">
      <form className="match-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor="batch-file">CSV file, one address per row, up to 500</label>
        <input
          id="batch-file"
          name="file"
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        <div className="match-actions">
          <button type="submit" disabled={pending}>
            {pending ? 'Matching…' : 'Upload'}
          </button>
          {csv ? (
            <button type="button" className="copper-button" onClick={download}>
              Download results
            </button>
          ) : null}
        </div>
      </form>
      {error ? <p className="alert">{error}</p> : null}
      {results ? (
        <div className="table-wrap">
          <table>
            <caption>Batch results</caption>
            <thead>
              <tr>
                <th>Address</th>
                <th>Decision</th>
                <th>Band</th>
                <th>Verification</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {results.map((row, index) => (
                <tr key={`${row.raw_input}-${index}`}>
                  <td>{row.raw_input}</td>
                  <td>{row.decision}</td>
                  <td>{row.band || '—'}</td>
                  <td>{row.verification_status || '—'}</td>
                  <td>{row.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
