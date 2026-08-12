import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(path.resolve(__dirname, '../src/styles.css'), 'utf8');

describe('live demo presentation contracts', () => {
  it('keeps navigation controls in a viewport-bound sticky rail', () => {
    expect(styles).toMatch(/\.side-nav\s*\{[\s\S]*position:\s*sticky;[\s\S]*height:\s*100vh;[\s\S]*max-height:\s*100vh;[\s\S]*overflow-y:\s*auto;/);
  });

  it('contains the grid wheel surface and keeps action buttons grouped', () => {
    expect(styles).toMatch(/\.tide-grid__canvas\s*\{[\s\S]*overscroll-behavior:\s*contain;/);
    expect(styles).toMatch(/\.detail-action-group\s*\{[\s\S]*display:\s*grid;[\s\S]*gap:\s*var\(--space-3\);/);
  });
});
