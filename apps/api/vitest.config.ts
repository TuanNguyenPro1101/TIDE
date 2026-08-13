import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@tide/calc-engine': path.resolve(__dirname, '../../packages/calc-engine/src/index.ts'),
      '@tide/db': path.resolve(__dirname, '../../packages/db/src/index.ts'),
      '@tide/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    // Migration 0008 creates the cluster-wide tide_app role. API integration
    // files own separate databases, but they cannot create that role in
    // parallel without a race at the PostgreSQL cluster boundary.
    fileParallelism: false,
    // Every file here migrates and seeds a real database, then drives submit
    // and approve over a 101-binding six-month template. Vitest's 5s default
    // was sized for the old eleven-row form: the same twelve commit cases take
    // 13.9s on an M-series laptop and 71.5s on a CI runner, so CI went red on
    // wall-clock alone while the query-count budgets those tests assert — five
    // materialise round trips, twelve queries per approval — stayed exactly as
    // committed. Raise the clock, never those numbers. Files that already pass
    // an explicit 30/60/120s still win over this default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
