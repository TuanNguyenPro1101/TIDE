import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@tide/calc-engine': path.resolve(__dirname, '../calc-engine/src/index.ts'),
      '@tide/shared': path.resolve(__dirname, '../shared/src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    exclude: [
      '**/node_modules/**',
      '**/.git/**',
      '**/dist/**',
      'test/**/*.browser.test.ts',
    ],
  },
});
