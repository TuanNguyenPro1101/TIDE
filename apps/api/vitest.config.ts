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
  },
});
