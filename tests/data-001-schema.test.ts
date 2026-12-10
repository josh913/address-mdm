import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { migrate, splitSql } from '../scripts/migrate';
import { TEST_DATABASE_URL } from './database-url';

describe('DATA-001 schema as in docs/SCHEMA.md', () => {
  it('keeps the migration identical to the SQL in the schema doc', () => {
    const schema = readFileSync('docs/SCHEMA.md', 'utf8');
    const blocks = [...schema.matchAll(/```sql\n([\s\S]*?)```/g)].map((match) => match[1]?.trim() ?? '');
    const migration = readFileSync('db/migrations/001_schema.sql', 'utf8');
    expect(migration).toBe(`${blocks.join('\n\n')}\n`);
    const statements = splitSql(migration);
    expect(statements.some((statement) => statement.includes('immutable_unaccent'))).toBe(true);
    expect(statements.some((statement) => statement.startsWith('CREATE VIEW v_evaluation_metrics'))).toBe(true);
    expect(statements.every((statement) => !statement.includes('$$ SELECT') || statement.includes('$$;') || statement.endsWith('$$'))).toBe(true);
  });

  it('creates the extensions, tables, view, and trigram GIN indexes', async () => {
    await migrate(TEST_DATABASE_URL);
    const extensions = await query<{ extname: string }>(
      `SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm', 'unaccent', 'fuzzystrmatch') ORDER BY extname`,
    );
    expect(extensions.rows.map((row) => row.extname)).toEqual(['fuzzystrmatch', 'pg_trgm', 'unaccent']);

    const tables = await query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual(
      [
        'abbreviation',
        'city_alias',
        'dirty_batch',
        'dirty_record',
        'evaluation_result',
        'evaluation_run',
        'master_address',
        'match_candidate',
        'review_queue',
        'schema_migrations',
        'source_address',
      ].sort(),
    );

    const views = await query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.views WHERE table_schema = 'public'`,
    );
    expect(views.rows.map((row) => row.table_name)).toContain('v_evaluation_metrics');

    const indexes = await query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname IN ('ma_street_key_trgm', 'ma_match_key_trgm')
       ORDER BY indexname`,
    );
    expect(indexes.rows).toHaveLength(2);
    expect(indexes.rows.every((row) => row.indexdef.includes('gin_trgm_ops'))).toBe(true);

    const fn = await query(`SELECT proname FROM pg_proc WHERE proname = 'immutable_unaccent'`);
    expect(fn.rowCount).toBe(1);

    const rejected = query(
      `INSERT INTO master_address (
         country, street_number, street_name, city, province_state, full_address, street_key, match_key, origin
       ) VALUES ('CA', '1', 'MAIN', 'TORONTO', 'ON', '1 MAIN', '1 MAIN', '1 MAIN', 'manual')`,
    );
    await expect(rejected).rejects.toThrow(/origin/);
  });
});
