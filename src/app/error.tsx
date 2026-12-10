'use client';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="error-panel">
      <h1>Something went wrong</h1>
      <p>The page could not be shown. No connection details are included here.</p>
      <button type="button" onClick={() => reset()}>
        Try again
      </button>
    </main>
  );
}
