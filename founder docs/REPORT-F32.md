STRUCTURAL SURVIVOR: INCONCLUSIVE — stopped at the mandatory F30-base compiled-SQL hash precondition.
SHIP CANDIDATE: INCONCLUSIVE — no F32 candidate was built or measured; the improvement target is unmeasured.

# F32 — stop report

Date: 2026-08-25
Branch: `feature/f32-scoped-period`
Starting revision: `0372f10` (`merge: brief F32 scoped binding period candidate`)
Worktree: `/Users/zik/TIDE-f32-scoped-period`

## Stop condition

The brief required the exact committed F30 base patch to reproduce this
compiled SQL hash before any F32 relation was added:

```text
6acdf43d7de7b5d6eb15fcc50aa8f4d20bb238bda0139b8935cdd69b3d148dbc
```

The patch applied cleanly, but the one-cell F30-base preflight produced a
different compiled SQL hash in both statistics states:

```text
8b4bf025309570b86f86fc13485d8be5b5d0a03b48b512a343399e9d2c2b946c
8b4bf025309570b86f86fc13485d8be5b5d0a03b48b512a343399e9d2c2b946c
```

Per F32, this is a hard stop. I did not diagnose the mismatch, tune the base,
add `scoped_binding_periods`, or run the 36-database sweep.

## Conditions and preflight evidence

The isolated database endpoint was:

```text
postgresql://tide:***@127.0.0.1:15432/tide
```

Only the worktree PostgreSQL service was started. The commands used Node
`22.18.0`; no API process or pg-boss worker was started.

Unmodified-main equality passed:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren","duplicateBinding"]}
```

The current-main one-cell preflight produced the mandated current-main hash
`659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c`:

```text
{"kind":"f30-cell","variant":"main","volume":159,"outputPath":"/private/tmp/f32-main-preflight.json","timing":{"edgeUnanalysed":{"firstExecutionMs":710.383,"observationsMs":[703.627,705.804,702.981],"medianMs":703.627,"maxRelativeSpread":0.003095},"edgeAnalysed":{"firstExecutionMs":5495.217,"observationsMs":[5252.648,5343.81,5277.433],"medianMs":5277.433,"maxRelativeSpread":0.012578}},"blocks":{"edgeUnanalysed":726678,"edgeAnalysed":11488110},"workers":{"edgeUnanalysed":{"aggregation":"sum of Workers Planned/Launched over every plan node","planned":0,"launched":0},"edgeAnalysed":{"aggregation":"sum of Workers Planned/Launched over every plan node","planned":0,"launched":0}}}
```

After applying the exact `founder docs/F32-f30-base.patch`, the F30-base
preflight produced:

```text
{"kind":"f30-cell","variant":"candidate","volume":159,"outputPath":"/private/tmp/f32-f30-preflight.json","timing":{"edgeUnanalysed":{"firstExecutionMs":119.692,"observationsMs":[117.386,115.871,116.518],"medianMs":116.518,"maxRelativeSpread":0.007449},"edgeAnalysed":{"firstExecutionMs":86.374,"observationsMs":[86.815,94.778,85.882],"medianMs":86.815,"maxRelativeSpread":0.091719}},"blocks":{"edgeUnanalysed":3000,"edgeAnalysed":2996},"workers":{"edgeUnanalysed":{"aggregation":"sum of Workers Planned/Launched over every plan node","planned":0,"launched":0},"edgeAnalysed":{"aggregation":"sum of Workers Planned/Launched over every plan node","planned":0,"launched":0}}}
```

The F32 base preflight still resolved 101 bindings, 11 facts and 101 periods,
but its SQL identity was `8b4bf025…`, not the required `6acdf43d…`. Temporary
preflight JSON files were removed after the stop.

## Restoration proof

The exact F30 base patch was restored before handback. SHA-256 before the
temporary patch and after restoration:

```text
e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2  apps/api/src/data/binding.repository.ts
3ca818b6dcd0da4903a272c7d6000917919b0430903488f1b50bb621c5783454  apps/api/src/data/period-coordinate.ts
8b77cdf0ede845a722beb44cb7b398a03fab6e24da66b673799ae0ba51ce1104  apps/api/src/data/submission.repository.ts
```

`git diff --exit-code HEAD --` for all three product files was empty after
restoration. No F32 product relation, candidate patch, measurement artifact, or
new verifier was created.

## Not run because the precondition failed

- candidate equality after the F32 relation;
- the four watched-red offline-verifier controls;
- the 36 fresh-database alternating measurement cells;
- candidate raw-plan, buffer, wall, cold-retry, and integration-duration gates;
- `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm licence-check`, and
  `pnpm dep-check` for a candidate that does not exist;
- `deploy/delivery-test.sh`, as expressly prohibited.

The baseline equality and both preflights ran under Node 22.18.0. This report
does not claim a structural or ship candidate and cannot say anything about the
Kubernetes delivery path. The mismatch should be resolved in a separately
reviewed correction to the F32 brief/base identity before another candidate
measurement.

## Rules relied on

D4/D45/R6 (facts remain INSERT-only), D7 (snapshot and pinned-child semantics),
D11 (tenant-scoped repository boundaries), and the F32 fixed-gate, equality
first, raw-plan, restoration, and stop-on-mismatch rules. No threshold, planner
setting, schema, migration, dependency, timeout, or product contract was
changed.

## Pre-disposal pg-boss check

Run before disposal, while PostgreSQL was still up:

```text
 client_addr | count
-------------+-------
(0 rows)
```
