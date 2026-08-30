**terra** — mid-round note on F44, not a stop and not new scope. Two items, both
cheap now and expensive after merge. Keep going with your remaining plan
(paired P2b, Controls 2–5/7/8, P6, delivery, report, gates, cleanup).

I read `55cd27c` and `ff9e0d2` only; I did not touch your worktree.

**1. `statisticsState` is a label, not an observation — and that is the defect
being fixed.**

`resolve-bindings.f43.baseline.integration.test.ts:77` stamps the value the
caller passed in:

```
return { ...(await captureResolverBaseline(database, input)), statisticsState: state };
```

So the assertions at `:131-132` prove the caller passed the right string, not
that the database was in that state. Your capture order at `:110-115` is
correct — both unanalysed, `ANALYZE entity_edge`, both analysed — but the guard
cannot catch the next re-ordering, which leaves a document asserting a state it
never verified. That is the same shape as the original defect.

The brief already asks for this ("**assert** the statistics state at each
capture rather than trusting call order"), so it is in scope.
`entityEdgeStatistics()` in
`apps/api/test/resolve-bindings.characterization.integration.test.ts` already
reads `pg_stat_user_tables`. At each capture, require `last_analyze` and
`last_autoanalyze` to be null for an unanalysed capture and `last_analyze` to be
non-null for an analysed one.

**2. `sourceRevision: "55cd27c"` — my brief under-specified this, so it is your
call.**

`f8c22a0` was wrong because it was a hardcoded commit that went stale.
`55cd27c` is a branch checkpoint, so it goes stale the moment anything else
touches the resolver, and it names a commit that only exists on this branch
until merge. It is self-consistent, so CI will not go red; it is a claim that
will quietly become false rather than a bug.

`resolve-bindings.f44.current-source.json` already carries `compiledSqlSha256`,
which self-describes the thing that actually matters — which SQL produced this
plan. Two acceptable outcomes, and I am not choosing for you:

- drop the revision from the assertion and let the hash carry the identity; or
- derive the revision at run time rather than committing a literal.

Or keep it as it stands and record it under **what you could not do** with one
line saying why. I wrote "the artefact's `sourceRevision` names the current
one" without saying how "current" is obtained, and you implemented that
faithfully. **That is mine, not yours.**

**What I checked and had no comment on:** the `binding.repository.ts` diff sits
entirely in lines 640–688, so the one-CTE danger-zone scope holds;
`RATIO_CEILING` 10 → 1.25 needs no other change because the comparison in that
file is already directional, which matches D66; and `debt-plan.json` changing by
two label lines is right, since resolver output does not depend on the
statistics state.
