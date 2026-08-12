import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: __dirname,
  resolve: {
    alias: {
      '@tide/calc-engine': path.resolve(__dirname, '../calc-engine/src/index.ts'),
      '@tide/shared': path.resolve(__dirname, '../shared/src/index.ts'),
    },
  },
  optimizeDeps: {
    include: ['react', 'react-dom/client', 'react/jsx-dev-runtime'],
  },
  test: {
    include: ['test/**/*.browser.test.ts'],
    testTimeout: 120_000,
    browser: {
      enabled: true,
      provider: 'playwright',
      headless: true,
      instances: [{ browser: 'chromium' }],
      commands: {
        async wheelOver({ frame, page }, selector: string, deltaY: number) {
          await (await frame()).locator(selector).hover();
          await page.mouse.wheel(0, deltaY);
        },
      },
    },
  },
});
