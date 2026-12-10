import { Client } from 'pg';
import { migrate } from '../scripts/migrate';
import { runSeed } from '../scripts/seed';
import { ADMIN_DATABASE_URL, TEST_DATABASE_URL } from './database-url';

export default async function setup(): Promise<void> {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.DATABASE_URL_UNPOOLED = TEST_DATABASE_URL;
  delete process.env.VERCEL;

  const admin = new Client({ connectionString: ADMIN_DATABASE_URL });
  await admin.connect();
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'address_mdm_test' AND pid <> pg_backend_pid()`,
  );
  await admin.query('DROP DATABASE IF EXISTS address_mdm_test');
  await admin.query('CREATE DATABASE address_mdm_test');
  await admin.end();

  await migrate(TEST_DATABASE_URL);
  await runSeed({ connectionString: TEST_DATABASE_URL });
}
