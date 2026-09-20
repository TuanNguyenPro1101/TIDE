import { fireEvent, screen } from '@testing-library/react';

/**
 * U1 grouped the submission queue and the template catalogue by level; a
 * group collapses by default whenever there is more than one at its level.
 * A test that needs every leaf row in the DOM (rather than exercise the
 * collapse itself) expands every disclosure first. Loops because expanding
 * an outer group can reveal more (still-collapsed) disclosures nested
 * inside it.
 */
export function expandAllGroups(): void {
  let collapsed = screen.queryAllByRole('button', { expanded: false });
  while (collapsed.length > 0) {
    collapsed.forEach((button) => fireEvent.click(button));
    collapsed = screen.queryAllByRole('button', { expanded: false });
  }
}
