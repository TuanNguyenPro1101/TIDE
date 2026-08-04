// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TypographySpec } from '../src/design/TypographySpec';

afterEach(() => {
  cleanup();
});

describe('typography visual check', () => {
  it('renders the diacritic-dense sample at every display token', () => {
    render(<TypographySpec />);

    expect(screen.getAllByText('ẫ ộ ự ằ — Hồ sơ cần bổ sung')).toHaveLength(7);
  });
});
