import { afterAll, describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { DEFAULT_WEIGHTS } from '../src/lib/match/config';
import { summarizeFinishedRuns } from '../src/lib/eval/summary';

const ABANDONED = '72970de2-0000-4000-8000-000000000001';
const BATCH = 'abandoned_run_test';

describe('EVAL-003 ignores unfinished evaluation runs', () => {
  let batchId = '';
  let finishedId = '';

  afterAll(async () => {
    if (!batchId) return;
    await query(`DELETE FROM evaluation_run WHERE dirty_batch_id = $1`, [batchId]);
    await query(`DELETE FROM dirty_batch WHERE dirty_batch_id = $1`, [batchId]);
  });

  it('leaves an abandoned run out of the summary and the metrics view', async () => {
    const master = await query<{ master_id: string }>(
      `SELECT master_id::text FROM master_address WHERE origin = 'seed' AND status = 'active' LIMIT 1`,
    );
    const masterId = master.rows[0]?.master_id ?? '';
    expect(masterId).not.toBe('');

    const batch = await query<{ dirty_batch_id: string }>(
      `INSERT INTO dirty_batch (name, seed, target_volume, mix, generator_version)
       VALUES ($1, 20261210, 1, '{}'::jsonb, 'dirty-gen-1')
       RETURNING dirty_batch_id::text`,
      [BATCH],
    );
    batchId = batch.rows[0]?.dirty_batch_id ?? '';

    const record = await query<{ dirty_record_id: string }>(
      `INSERT INTO dirty_record (
         dirty_batch_id, seq, dirty_text, expected_master_id, is_fake, mutation_types, expected_outcome
       ) VALUES ($1, 1, '1 Test St', $2, false, '{typo}', 'link_existing')
       RETURNING dirty_record_id::text`,
      [batchId, masterId],
    );
    const recordId = record.rows[0]?.dirty_record_id ?? '';

    const finished = await query<{ evaluation_run_id: string }>(
      `INSERT INTO evaluation_run (
         dirty_batch_id, strong_threshold, middle_threshold, weights, verification_mode, finished_at
       ) VALUES ($1, 0.9, 0.7, $2::jsonb, 'stub', now())
       RETURNING evaluation_run_id::text`,
      [batchId, JSON.stringify(DEFAULT_WEIGHTS)],
    );
    finishedId = finished.rows[0]?.evaluation_run_id ?? '';

    await query(
      `INSERT INTO evaluation_run (
         evaluation_run_id, dirty_batch_id, strong_threshold, middle_threshold, weights, verification_mode
       ) VALUES ($1, $2, 0.9, 0.7, $3::jsonb, 'stub')`,
      [ABANDONED, batchId, JSON.stringify(DEFAULT_WEIGHTS)],
    );

    await query(
      `INSERT INTO evaluation_result (
         evaluation_run_id, dirty_record_id, predicted_band, predicted_decision,
         predicted_master_id, expected_master_id, is_correct
       ) VALUES
         ($1, $3, 'strong', 'linked', $4, $4, true),
         ($2, $3, 'strong', 'linked', $4, $4, false)`,
      [finishedId, ABANDONED, recordId, masterId],
    );

    const summary = await summarizeFinishedRuns({ query }, BATCH);
    expect(summary.map((row) => row.evaluation_run_id)).toEqual([finishedId]);
    expect(summary[0]).toMatchObject({ records: 1, correct_auto_links: 1, wrong_auto_links: 0 });

    const view = await query<{ evaluation_run_id: string }>(
      `SELECT evaluation_run_id::text FROM v_evaluation_metrics
       WHERE evaluation_run_id IN ($1, $2)`,
      [finishedId, ABANDONED],
    );
    expect(view.rows.map((row) => row.evaluation_run_id)).toEqual([finishedId]);
    expect(view.rows.some((row) => row.evaluation_run_id === ABANDONED)).toBe(false);
  });
});
