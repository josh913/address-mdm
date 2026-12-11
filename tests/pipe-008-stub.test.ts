import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';

describe('PIPE-008 verification stub mode', () => {
  it('does not call Geoapify or insert a master when a fake address is low', async () => {
    const before = await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address`);
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new Error('network disabled');
    }) as typeof fetch;

    try {
      const result = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
      expect(result.band).toBe('low');
      expect(result.decision).toBe('unresolved');
      expect(result.master_id).toBeNull();
      expect(result.verification_status).toBe('stub');
      expect(result.match_method).toBeNull();
    } finally {
      globalThis.fetch = original;
    }

    expect(calls).toEqual([]);
    const after = await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address`);
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
    const created = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE origin = 'verification'`,
    );
    expect(created.rows[0]?.n).toBe(0);

    const stored = await query<{ verification_status: string; verification_provider: string | null }>(
      `SELECT verification_status, verification_provider
       FROM source_address
       WHERE raw_input = '99999 Imaginary Lane, Toronto, ON M5C 2G5'
       ORDER BY created_at DESC
       LIMIT 1`,
    );
    expect(stored.rows[0]?.verification_status).toBe('stub');
    expect(stored.rows[0]?.verification_provider).toBeNull();
  });
});
