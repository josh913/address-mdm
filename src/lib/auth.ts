export const SESSION_COOKIE = 'mdm_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

type SessionPayload = { v: 1; exp: number };

export function appPassword(): string | null {
  const value = process.env.APP_PASSWORD;
  if (!value) return null;
  return value;
}

export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/';
  }
  return value;
}

export function requestIsSecure(request: { headers: Headers; nextUrl: { protocol: string } }): boolean {
  const forwarded = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (forwarded) return forwarded === 'https';
  return request.nextUrl.protocol === 'https:';
}

export function requestOrigin(request: { headers: Headers; nextUrl: URL }): string {
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ?? request.headers.get('host');
  const proto = requestIsSecure(request) ? 'https' : 'http';
  if (host) return `${proto}://${host}`;
  return request.nextUrl.origin;
}

export function cookieOptions(secure: boolean): {
  httpOnly: true;
  sameSite: 'lax';
  secure: boolean;
  path: '/';
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export async function passwordMatches(input: string, expected: string): Promise<boolean> {
  const [left, right] = await Promise.all([sha256(input), sha256(expected)]);
  return constantTimeEqual(left, right);
}

/** Token after `Bearer`, or null when the header is not a bearer credential. */
export function bearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(\S.*?)\s*$/i.exec(authorization);
  const token = match?.[1];
  return token ? token : null;
}

/**
 * Compares an Authorization bearer to APP_PASSWORD with passwordMatches,
 * so the check is constant time. A missing or malformed header does not match.
 */
export async function bearerMatches(authorization: string | null, secret: string): Promise<boolean> {
  const token = bearerToken(authorization);
  if (!token || !secret) return false;
  return passwordMatches(token, secret);
}

export async function signSession(secret: string, now = Date.now()): Promise<string> {
  const payload: SessionPayload = { v: 1, exp: now + SESSION_MAX_AGE_SECONDS * 1000 };
  const body = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmac(secret, body);
  return `${body}.${signature}`;
}

export async function readSession(token: string | undefined, secret: string, now = Date.now()): Promise<boolean> {
  if (!token || !secret) return false;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = await hmac(secret, body);
  if (!constantTimeEqual(stringToBytes(signature), stringToBytes(expected))) return false;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body))) as SessionPayload;
    return parsed.v === 1 && typeof parsed.exp === 'number' && parsed.exp > now;
  } catch {
    return false;
  }
}

async function sha256(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return new Uint8Array(digest);
}

async function hmac(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return bytesToBase64Url(new Uint8Array(signature));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function stringToBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}
