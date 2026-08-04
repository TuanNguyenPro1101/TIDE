import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // The schema suite owns one database and drops it between runs, so the
    // files must not overlap.
    fileParallelism: false,
    hookTimeout: 60_000,
  },
});
