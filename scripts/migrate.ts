import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, redactSecrets, unpooledUrl } from '../src/lib/pg-client';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function splitSql(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let dollar = '';
  let inSingle = false;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index] ?? '';
    const next = sql[index + 1];
    if (dollar) {
      if (sql.startsWith(dollar, index)) {
        current += dollar;
        index += dollar.length - 1;
        dollar = '';
      } else {
        current += char;
      }
      continue;
    }
    if (inSingle) {
      current += char;
      if (char === "'" && next === "'") {
        current += next;
        index += 1;
      } else if (char === "'") {
        inSingle = false;
      }
      continue;
    }
    if (char === "'") {
      inSingle = true;
      current += char;
      continue;
    }
    if (char === '$') {
      const match = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(index));
      if (match) {
        dollar = match[0];
        current += dollar;
        index += dollar.length - 1;
        continue;
      }
    }
    if (char === '-' && next === '-') {
      const end = sql.indexOf('\n', index);
      const comment = sql.slice(index, end === -1 ? sql.length : end);
      current += comment;
      index += comment.length - 1;
      continue;
    }
    if (char === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

export async function migrate(connectionString = unpooledUrl()): Promise<string[]> {
  const client = createClient(connectionString);
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const directory = path.join(root, 'db', 'migrations');
    const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
    for (const filename of files) {
      const existing = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [filename]);
      if (existing.rowCount) continue;
      const sql = await readFile(path.join(directory, filename), 'utf8');
      await client.query('BEGIN');
      try {
        for (const statement of splitSql(sql)) {
          await client.query(statement);
        }
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
        await client.query('COMMIT');
        applied.push(filename);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.end();
  }
  return applied;
}

if (process.argv[1]?.endsWith('migrate.ts')) {
  migrate()
    .then((applied) => {
      console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Migrations already applied');
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Migration failed';
      console.error(redactSecrets(message));
      process.exit(1);
    });
}
