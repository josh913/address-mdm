import { describe, expect, it } from 'vitest';
import { runSeed } from '../scripts/seed';
import { query } from '../src/lib/db';

describe('SEED-004 load runs on the bot computer', () => {
  it('refuses Vercel and requires the unpooled URL', async () => {
    process.env.VERCEL = '1';
    await expect(runSeed()).rejects.toThrow(/not on Vercel/);
    delete process.env.VERCEL;
    const saved = process.env.DATABASE_URL_UNPOOLED;
    delete process.env.DATABASE_URL_UNPOOLED;
    await expect(runSeed()).rejects.toThrow(/DATABASE_URL_UNPOOLED/);
    process.env.DATABASE_URL_UNPOOLED = saved;
  });

  it('keeps the master count unchanged when the load runs twice', async () => {
    const before = await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address WHERE origin = 'seed'`);
    const report = await runSeed();
    const after = await query<{ n: number }>(`SELECT count(*)::int AS n FROM master_address WHERE origin = 'seed'`);
    expect(before.rows[0]?.n).toBe(87476);
    expect(after.rows[0]?.n).toBe(87476);
    expect(report.mastersStored).toBe(87476);
    expect(report.rowsRead).toBe(89513);
    expect(report.duplicateRows).toBe(2037);
    expect(report.droppedMissingStreet).toBe(0);
    expect(report.droppedOutsideAreas).toBe(0);
    for (const area of report.perArea) {
      expect(area.staged).toBeGreaterThan(0);
      expect(area.masters).toBeGreaterThan(0);
    }
  });
});
