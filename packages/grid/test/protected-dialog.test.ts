// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const overrideCss = readFileSync(resolve(process.cwd(), 'src/univer-overrides.css'), 'utf8');

describe('protected-cell dialog presentation', () => {
  it('hides the vendor close control and centers its confirmation action', () => {
    const style = document.createElement('style');
    style.textContent = overrideCss;
    document.head.append(style);
    const dialog = document.createElement('div');
    dialog.className = 'sheet-permission-user-dialog';
    const close = document.createElement('button');
    const footer = document.createElement('div');
    footer.className = 'univer-flex univer-justify-end univer-gap-2';
    footer.append(document.createElement('button'));
    dialog.append(close, footer);
    document.body.append(dialog);

    expect(getComputedStyle(close).display).toBe('none');
    expect(getComputedStyle(footer).justifyContent).toBe('center');

    dialog.remove();
    style.remove();
  });
});
