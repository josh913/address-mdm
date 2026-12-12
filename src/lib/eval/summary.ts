import type { QueryResultRow } from 'pg';

export type FinishedRunSummary = {
  evaluation_run_id: string;
  records: number;
  correct_auto_links: number;
  wrong_auto_links: number;
};

type Queryable = {
  query: <T extends QueryResultRow>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;
};

/**
 * One row per finished evaluation of a batch.
 * A run with `finished_at` null is an abandoned connection. Its result rows, if any, are not a scorecard.
 */
export async function summarizeFinishedRuns(db: Queryable, batchName: string): Promise<FinishedRunSummary[]> {
  const result = await db.query<FinishedRunSummary>(
    `SELECT r.evaluation_run_id::text AS evaluation_run_id,
            count(e.dirty_record_id)::int AS records,
            count(e.dirty_record_id) FILTER (WHERE e.predicted_band = 'strong' AND e.is_correct)::int AS correct_auto_links,
            count(e.dirty_record_id) FILTER (WHERE e.predicted_band = 'strong' AND e.is_correct IS NOT TRUE)::int AS wrong_auto_links
     FROM evaluation_run r
     JOIN dirty_batch b ON b.dirty_batch_id = r.dirty_batch_id
     LEFT JOIN evaluation_result e ON e.evaluation_run_id = r.evaluation_run_id
     WHERE b.name = $1 AND r.finished_at IS NOT NULL
     GROUP BY r.evaluation_run_id, r.finished_at
     ORDER BY r.finished_at DESC`,
    [batchName],
  );
  return result.rows;
}
