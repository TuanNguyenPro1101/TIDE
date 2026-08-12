import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const favicon = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');

describe('web document identity', () => {
  it('gives the browser tab a product title and a resolvable favicon', () => {
    expect(indexHtml).toMatch(/<title>TIDE<\/title>/);
    expect(indexHtml).toContain('href="/favicon.svg"');
    expect(favicon.trimStart()).toMatch(/^<svg\b/);
  });
});
