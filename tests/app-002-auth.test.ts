import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it } from 'vitest';
import { POST as login } from '../src/app/api/auth/login/route';
import { GET as masters } from '../src/app/api/masters/route';
import { SESSION_COOKIE, cookieOptions, passwordMatches, readSession, signSession } from '../src/lib/auth';
import { proxy } from '../src/proxy';

const FIXTURE = 'test-password';

afterEach(() => {
  process.env.APP_PASSWORD = FIXTURE;
});

describe('APP-002 shared-password gate', () => {
  it('refuses a page and an API route when there is no session', async () => {
    const page = await proxy(new NextRequest('http://localhost/'));
    expect(page.status).toBe(307);
    expect(page.headers.get('location')).toContain('/login');

    const api = await proxy(new NextRequest('http://localhost/api/masters'));
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: 'Unauthorized' });

    const direct = await masters(new NextRequest('http://localhost/api/masters'));
    expect(direct.status).toBe(401);
  });

  it('sets a signed httpOnly cookie for the right password and refuses the wrong one', async () => {
    const wrong = await login(
      new NextRequest('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: 'nope' }),
      }),
    );
    expect(wrong.status).toBe(401);
    expect(wrong.cookies.get(SESSION_COOKIE)).toBeUndefined();
    expect(JSON.stringify(await wrong.json())).not.toContain('nope');

    const right = await login(
      new NextRequest('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: FIXTURE }),
      }),
    );
    expect(right.status).toBe(200);
    const cookie = right.cookies.get(SESSION_COOKIE);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.httpOnly).toBe(true);
    expect(await readSession(cookie?.value, FIXTURE)).toBe(true);

    const signed = await proxy(
      new NextRequest('http://localhost/', { headers: { cookie: `${SESSION_COOKIE}=${cookie?.value}` } }),
    );
    expect(signed.status).toBe(200);

    const form = await login(
      new NextRequest('http://127.0.0.1:3456/api/auth/login', {
        method: 'POST',
        headers: { host: '127.0.0.1:3456', 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ password: FIXTURE, next: '/' }),
      }),
    );
    expect(form.status).toBe(303);
    expect(form.headers.get('location')).toBe('http://127.0.0.1:3456/');
    expect(form.cookies.get(SESSION_COOKIE)?.secure).toBe(false);

    const httpsForm = await login(
      new NextRequest('http://127.0.0.1:3456/api/auth/login', {
        method: 'POST',
        headers: {
          host: 'mdm.example',
          'x-forwarded-proto': 'https',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ password: FIXTURE, next: '/' }),
      }),
    );
    expect(httpsForm.headers.get('location')).toBe('https://mdm.example/');
    expect(httpsForm.cookies.get(SESSION_COOKIE)?.secure).toBe(true);
    expect(cookieOptions(true).secure).toBe(true);

    const tampered = await proxy(
      new NextRequest('http://localhost/api/masters', {
        headers: { cookie: `${SESSION_COOKIE}=${cookie?.value}x` },
      }),
    );
    expect(tampered.status).toBe(401);
  });

  it('fails closed when APP_PASSWORD is not set and does not treat a lookalike as equal', async () => {
    delete process.env.APP_PASSWORD;
    const response = await proxy(new NextRequest('http://localhost/api/masters'));
    expect(response.status).toBe(503);
    expect(await passwordMatches('test-password', 'test-passworD')).toBe(false);
    const token = await signSession('other-secret');
    expect(await readSession(token, 'test-password')).toBe(false);
  });
});
