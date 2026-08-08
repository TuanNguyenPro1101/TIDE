// Fixture: must fail linting. Proves the cross-package boundary rule fires.
// Nothing imports this file; it exists only to be linted.
import { openingBalanceLoadSchema } from '../../shared/src';

export const fixture = openingBalanceLoadSchema;
