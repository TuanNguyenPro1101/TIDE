import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(path.resolve(__dirname, '../src/styles.css'), 'utf8');

describe('live demo presentation contracts', () => {
  it('keeps navigation controls in a viewport-bound sticky rail', () => {
    expect(styles).toMatch(/\.side-nav\s*\{[\s\S]*position:\s*sticky;[\s\S]*height:\s*100vh;[\s\S]*max-height:\s*100vh;[\s\S]*overflow-y:\s*auto;/);
  });

  it('separates workflow, destructive, and export actions with the spacing scale', () => {
    expect(styles).toMatch(/\.detail-action-groups\s*\{[\s\S]*display:\s*grid;[\s\S]*gap:\s*var\(--space-5\);/);
    expect(styles).toMatch(/\.action-group--destructive\s*\{[\s\S]*padding-top:\s*var\(--space-5\);[\s\S]*border-top:\s*1px solid var\(--color-border-subtle\);/);
    expect(styles).toMatch(/\.export-action\s*\{[\s\S]*display:\s*grid;[\s\S]*margin-top:\s*var\(--space-6\);[\s\S]*border-top:\s*1px solid var\(--color-border-subtle\);/);
  });
});
