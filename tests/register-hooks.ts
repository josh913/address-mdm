import { afterAll } from 'vitest';
import { closePool } from '../src/lib/db';

afterAll(async () => {
  await closePool();
});
