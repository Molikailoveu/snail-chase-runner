import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Worker threads keep the test run self-contained (no child-process fork).
    pool: 'threads',
  },
});
