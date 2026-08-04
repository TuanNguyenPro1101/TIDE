export const designTokenVars = {
  color: {
    accent: 'var(--color-accent)',
    accentDark: 'var(--color-accent-dark)',
    canvas: 'var(--color-surface-canvas)',
    panel: 'var(--color-surface-panel)',
    text: 'var(--color-text-primary)',
  },
  radius: {
    compact: 'var(--radius-sm)',
    panel: 'var(--radius-lg)',
    action: 'var(--radius-pill)',
  },
  typography: {
    body: 'var(--font-size-body)',
    title: 'var(--font-size-title)',
    display: 'var(--font-size-display)',
  },
} as const;

export type DesignTokenVars = typeof designTokenVars;
