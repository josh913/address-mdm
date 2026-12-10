import { safeNextPath } from '@/lib/auth';

export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;

export default async function LoginPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const failed = first(params.error) === '1';
  const nextPath = safeNextPath(first(params.next));

  return (
    <main className="login-screen">
      <section className="login-card">
        <p className="eyebrow">Shared access</p>
        <h1>Sign in</h1>
        <p>One password opens the register. It is checked on the server and kept out of the page.</p>
        {failed ? (
          <p className="alert" role="alert">
            That password was refused.
          </p>
        ) : null}
        <form method="post" action="/api/auth/login">
          <input type="hidden" name="next" value={nextPath} />
          <label htmlFor="password">
            Password
            <input id="password" name="password" type="password" autoComplete="current-password" required />
          </label>
          <button type="submit">Sign in</button>
        </form>
      </section>
    </main>
  );
}

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}
