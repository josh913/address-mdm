import path from 'node:path';
import { defineConfig } from 'vitest/config';

const TEST_DATABASE_URL = 'postgresql:///address_mdm_test?host=/var/run/postgresql';

export default defineConfig({
  oxc: {
    jsx: {
      runtime: 'automatic',
    },
  },
  test: {
    environment: 'node',
    fileParallelism: false,
    globalSetup: ['./tests/global-setup.ts'],
    setupFiles: ['./tests/register-hooks.ts'],
    hookTimeout: 300_000,
    testTimeout: 300_000,
    env: {
      APP_PASSWORD: 'test-password',
      DATABASE_URL: TEST_DATABASE_URL,
      DATABASE_URL_UNPOOLED: TEST_DATABASE_URL,
    },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
});
