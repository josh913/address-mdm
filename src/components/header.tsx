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
        <form method="post" action="/api/auth/logout">
          <button type="submit" className="text-button">
            Sign out
          </button>
        </form>
      ) : null}
    </header>
  );
}
