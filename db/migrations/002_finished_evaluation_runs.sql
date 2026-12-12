-- Abandoned evaluation runs (finished_at null) are not a scorecard.
-- 001_schema.sql creates this view for a fresh database. This migration
-- replaces it on a database that already applied 001.
CREATE OR REPLACE VIEW v_evaluation_metrics AS
SELECT e.evaluation_run_id,
       'band'::text AS slice_type,
       coalesce(e.predicted_band, 'none') AS slice_value,
       count(*) AS records,
       avg(CASE WHEN e.is_correct THEN 1 ELSE 0 END) AS precision
FROM evaluation_result e
JOIN evaluation_run run ON run.evaluation_run_id = e.evaluation_run_id
WHERE run.finished_at IS NOT NULL
GROUP BY 1, 2, 3;
