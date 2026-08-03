// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('renders the API health result', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'ok', service: 'api', version: '0.1.0' }),
    }));

    render(<App />);

    expect(await screen.findByText('API đang hoạt động')).toBeTruthy();
    expect(screen.getByText('Sẵn sàng')).toBeTruthy();
  });
});
