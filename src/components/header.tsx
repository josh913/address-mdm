import Link from 'next/link';

export function Header({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="site-header">
      <Link className="wordmark" href="/">
        <span className="wordmark-mark" aria-hidden="true">
          AR
        </span>
        <span>
          <strong>Address MDM</strong>
          <small>Master register</small>
        </span>
      </Link>
      {signedIn ? (
        <div className="header-actions">
          <nav className="site-nav" aria-label="Primary">
            <Link href="/">Masters</Link>
            <Link href="/match">Match</Link>
            <Link href="/review">Review</Link>
            <Link href="/batch">Batch</Link>
            <Link href="/stats">Stats</Link>
          </nav>
          <form method="post" action="/api/auth/logout">
            <button type="submit" className="text-button">
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </header>
  );
}
