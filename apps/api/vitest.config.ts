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
  },
});
