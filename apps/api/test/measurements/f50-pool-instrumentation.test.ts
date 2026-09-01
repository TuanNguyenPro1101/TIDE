import { describe, expect, it } from 'vitest';

import { isF50WorkerFetch } from './f50-pool-instrumentation';

describe('F50 idle-fetch counter filter', () => {
  it('matches a pg-boss worker fetch but not unrelated pg-boss SQL', () => {
    expect(isF50WorkerFetch(
      'WITH target AS (SELECT j.id FROM pgboss.job j WHERE j.name = $1 AND j.state < $2) SELECT * FROM target FOR UPDATE OF j SKIP LOCKED',
    )).toBe(true);
    expect(isF50WorkerFetch('SELECT name, notify FROM pgboss.queue WHERE name = $1')).toBe(false);
    expect(isF50WorkerFetch('SELECT 1')).toBe(false);
  });
});
