import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { matchAddress } from '../src/lib/match/pipeline';
import { actOnReview } from '../src/lib/review';
import { mockFetch } from './fetch-mock';

function filesWithMasterInsert(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.endsWith('.ts') && !entry.endsWith('.tsx')) continue;
      const text = readFileSync(full, 'utf8');
      if (/INSERT INTO master_address/i.test(text)) found.push(full.split(path.sep).join('/'));
    }
  };
  walk('src');
  walk('scripts');
  return found.sort();
}

describe('DATA-002 no master from parsed input alone', () => {
  it('inserts masters only from the seed load and the verification path', () => {
    expect(filesWithMasterInsert()).toEqual(['src/lib/seed/load.ts', 'src/lib/verify/masters.ts']);
    const verification = readFileSync('src/lib/verify/masters.ts', 'utf8');
    expect(verification).toContain("'verification'");
    expect(verification).not.toContain('raw_input');
  });

  it('does not insert a master for a low score or a rejected review while verification is stubbed', async () => {
    const before = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE origin = 'verification'`,
    );
    const calls: string[] = [];
    const mock = mockFetch(() => {
      calls.push('called');
      throw new Error('network disabled');
    });
    try {
      const low = await matchAddress('99999 Imaginary Lane, Toronto, ON M5C 2G5', 'api');
      expect(low.band).toBe('low');
      expect(low.master_id).toBeNull();
      expect(low.verification_status).toBe('stub');

      const middle = await matchAddress('1730 Eglinton Ave E, Toronto, ON M4A 2X9', 'api');
      expect(middle.decision).toBe('in_review');
      const review = await query<{ review_id: string }>(
        `SELECT review_id FROM review_queue WHERE source_id = $1`,
        [middle.source_id],
      );
      const rejected = await actOnReview(review.rows[0]?.review_id ?? '', 'reject');
      expect(rejected.status).toBe('rejected_to_verification');
      expect(rejected.verification_status).toBe('stub');
      expect(rejected.master_id).toBeNull();
      expect(rejected.outcome_label).toBe('verification stubbed');
    } finally {
      mock.restore();
    }
    expect(calls).toEqual([]);
    const after = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM master_address WHERE origin = 'verification'`,
    );
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });
});
