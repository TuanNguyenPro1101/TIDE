STRUCTURAL SURVIVOR: INCONCLUSIVE — the candidate preflight failed the required experimental-isolation control: the two scoped_binding_periods CTE consumers ran 3,634 and 5,959 loops, not one.
SHIP CANDIDATE: INCONCLUSIVE — the mandatory stop occurred before the 36-cell sweep, integration gate, and improvement target.

# F32 — scoped binding periods: preflight stop report

Date: 2026-08-25
Branch: `feature/f32-scoped-period`
Worktree: `/Users/zik/TIDE-f32-scoped-period`
Starting product revision: local `main` `2478dd3`, merged into this branch as `13ec9f7`
Database endpoint: `postgresql://tide:***@127.0.0.1:15432/tide`
Runtime: Node `22.18.0`; PostgreSQL `17.10`; Apple-silicon Compose PostgreSQL; one fresh private database per preflight cell.

## Why the round stopped

The corrected F32 base precondition passed. The exact committed F30 base patch had the required SHA-256:

```text
b1c02000139c091e329fba148f37996cf4ed0ed9661b3e60893041ee768d9cbf  founder docs/F32-f30-base.patch
```

Applying it reproduced the required source and compiled-query identities:

```text
a40755bd18a450f14be89fc279e5ed7b9e0f88a57590ad1c98f09a85e6c12a6c  apps/api/src/data/binding.repository.ts
6acdf43d7de7b5d6eb15fcc50aa8f4d20bb238bda0139b8935cdd69b3d148dbc  compiled SQL
```

The corrected F30-base Node 22 preflight output was:

```text
{"kind":"f30-cell","variant":"candidate","volume":159,"outputPath":"/private/tmp/f32-f30-corrected-preflight.json","timing":{"edgeUnanalysed":{"firstExecutionMs":120.095,"observationsMs":[117.636,114.784,118.113],"medianMs":117.636,"maxRelativeSpread":0.024241},"edgeAnalysed":{"firstExecutionMs":85.987,"observationsMs":[87.256,86.585,86.894],"medianMs":86.894,"maxRelativeSpread":0.004166}},"blocks":{"edgeUnanalysed":3000,"edgeAnalysed":2996},"workers":{"edgeUnanalysed":{"aggregation":"sum of Workers Planned/Launched over every plan node","planned":0,"launched":0},"edgeAnalysed":{"aggregation":"sum of Workers Planned/Launched over every plan node","planned":0,"launched":0}}}
```

The final F32 candidate was then built exactly on that corrected base. It added
one `scoped_binding_periods AS MATERIALIZED` relation, carrying the required
eight columns with `SELECT DISTINCT`, and changed both F30 coordinate
relations to consume it. During handback formatting, the committed patch lost
the leading context marker on its final line and no longer applied. Independent
acceptance repaired that evidence-only context line. The corrected reproducible
full diff from starting `main` is:

```text
63a530805ffdc251b8a8e99a51c53f5ecd4abd2bdb095ab28de6e6313940697c  founder docs/F32-candidate.patch
bbfa8d72c7133e783a1d1309f8515cf8e3cee2801ea7d2f5d91e9522f9f23626  candidate apps/api/src/data/binding.repository.ts
772620cd814fec1c9dfda2cedd247116d7ae901c6a828e99839269bf676d1331  candidate compiled SQL
```

The candidate preflight produced correct output and coordinate witnesses, but
failed the brief's structural experimental-isolation condition:

```text
{"kind":"f32-cell","variant":"candidate","volume":159,"replicate":1,"statisticsState":"unanalysed","orderIndex":0,"medianMs":43.159,"firstExecutionMs":49.274,"compiledSqlSha256":"772620cd814fec1c9dfda2cedd247116d7ae901c6a828e99839269bf676d1331","canonicalOutputSha256":"c5228820b986f561cecf3abba497c6f830f175dc305cc5c98e2056993fecd0ae","rawPlanRootRows":112,"planSummary":{"rootActualRows":112,"rootActualLoops":1,"sharedBlocks":3000,"tempReadBlocks":0,"tempWrittenBlocks":0,"workersPlanned":0,"workersLaunched":0,"jit":null,"factPartitionLoops":927},"outputPath":"/private/tmp/f32-candidate-preflight.json"}
```

Raw-plan evidence from that artifact:

```text
scoped_binding_periods producer: Actual Rows 105, Actual Loops 1
normal_coordinates producer: Actual Rows 725, Actual Loops 1
coarse_coordinates producer: Actual Rows 202, Actual Loops 1
scoped_binding_periods CTE Scan: Plan.Plans[10].Plans[0].Plans[0].Plans[1], Actual Rows 105, Actual Loops 3634
scoped_binding_periods CTE Scan: Plan.Plans[11].Plans[0].Plans[0].Plans[0].Plans[1], Actual Rows 105, Actual Loops 5959
fact-partition loops: 927
root shared blocks: 3000
temporary blocks: 0 read / 0 written
workers: 0 planned / 0 launched
JIT: absent
resolution witness: 11 facts, 101 periods
```

The brief requires exactly two scoped CTE-scan consumers, one under each
coordinate producer, and requires each consumer to execute once. The
producer did execute once, but the consumers did not. This is an
experimental-isolation mismatch, not evidence that the product result is
wrong. Per the brief, it makes both verdicts `INCONCLUSIVE`. I did not change
the join type or otherwise tune the failed candidate.

## Independent acceptance rerun

The orchestrator created a separate worktree at commit `238d375`, corrected
only the broken patch-file context marker, applied that patch cleanly, and ran
the exact committed F32 cell instrument under Node 22.18.0 against a fresh
worktree PostgreSQL database. The rerun independently reproduced the candidate
source and compiled SQL hashes above and returned:

```text
{"kind":"f32-cell","variant":"candidate","volume":159,"replicate":1,"statisticsState":"unanalysed","orderIndex":0,"medianMs":43.055,"firstExecutionMs":54.416,"compiledSqlSha256":"772620cd814fec1c9dfda2cedd247116d7ae901c6a828e99839269bf676d1331","rawPlanRootRows":112,"planSummary":{"rootActualRows":112,"rootActualLoops":1,"sharedBlocks":3000,"tempReadBlocks":0,"tempWrittenBlocks":0,"workersPlanned":0,"workersLaunched":0,"jit":null,"factPartitionLoops":927}}
```

Reading the rerun's raw plan, not the summary, reproduced the two decisive CTE
scans exactly: 105 rows at 3,634 loops and 105 rows at 5,959 loops. The normal
and coarse producers remained 725/1 and 202/1, and fact-partition loops remained
927. The candidate source was then reversed to the three starting hashes below.
This independently confirms the `INCONCLUSIVE` verdict; the failed patch file
was a handback-evidence defect, not the cause of the structural stop.

Independent acceptance then ran the restored-source gates under Node 22.18.0:

```text
pnpm lint: PASS
pnpm typecheck: PASS
pnpm licence-check: PASS — 301 production packages
pnpm dep-check: PASS — 7 package.json files
pnpm -F api test: PASS — 49 files, 271 tests, 334.11 s
```

No delivery test was run; the brief expressly excludes it and the candidate is
not a structural survivor.

## Equality

Unmodified-main equality was run under Node 22 before candidate construction:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren","duplicateBinding"]}
```

The candidate equality was also run before the preflight and was green for the
same nine scalar cases and three batch cases. The preflight stopped after a
construction-only join-order correction to put the scoped relation first; I
did not rerun equality after that correction because the structural stop had
already fired. Therefore final-candidate equality is not claimed.

The equality fixture would still accept a wrong implementation that preserves
the characterised 11-fact/period witnesses while changing an unrepresented
binding, scope, currency, or duplicate-input case. The matrix is a
characterisation, not an exhaustive proof.

## Pinned-input constraint review

I inspected the relevant constraints and write path before timing:

- `entity_edge` has primary key `(hv_id, child_entity_id)`, so an active
  hierarchy contributes at most one parent edge for each child entity.
- `submission_live_version_idx` permits one current submission for
  `(tv_id, entity_id, period_id, scenario_id, kind)`.
- `refreshConsolidationInputs` deletes the consolidated row's inputs and
  reinserts only current approved unit submissions reached through the active
  hierarchy.
- An approved submission's `snapshot_id` is immutable in the consolidation
  path, and its `derivation_snapshot` supplies the paired
  `fact_watermark`/snapshot identity.

Together, the repository-produced pinned-input workload has one current child
submission and therefore one watermark/snapshot for each
`(binding_id, entity_id, period_id)`. The `consolidation_input` table's own
primary key is only `(consolidated_submission_id, child_submission_id)`; it
does not independently enforce one row per child entity. That is an
application/write-path invariant, not a new database guarantee. I did not
change it or broaden the candidate semantics.

## Main control preflight

A separate main control cell under Node 22, volume 159, unanalysed, produced:

```text
{"kind":"f32-cell","variant":"main","volume":159,"replicate":1,"statisticsState":"unanalysed","orderIndex":0,"medianMs":710.787,"firstExecutionMs":711.006,"compiledSqlSha256":"659369e6eb70fd6d42b0ef62d91957626c09f53788ade712dd029540e755d12c","canonicalOutputSha256":"ba2c25214ab036a07b86ee3b02b50cc7679dab9fbbeb5a1ef21f0741483e60cb","rawPlanRootRows":112,"planSummary":{"rootActualRows":112,"rootActualLoops":1,"sharedBlocks":726678,"tempReadBlocks":0,"tempWrittenBlocks":0,"workersPlanned":0,"workersLaunched":0,"jit":null,"factPartitionLoops":384810},"outputPath":"/private/tmp/f32-main-preflight.json"}
```

This is preflight evidence only, not a main-vs-candidate gate.

## Not run after the mandatory stop

- the final candidate equality after the construction-only join-order correction;
- the offline verifier and its four watched-red controls;
- the exact 36-cell alternating, fresh-database sweep;
- candidate cold-retry, replicate-spread, fingerprint, buffer, wall-clock, and
  integration-duration gates;
- the 3 main and 3 candidate runs of
  `pnpm exec vitest run test/submission.commit.integration.test.ts --reporter=default`;
- `pnpm -F api test`, `pnpm licence-check`, and `pnpm dep-check` were not run by
  the implementation after the mandatory preflight stop; independent
  acceptance later ran all three on restored product source, as recorded above;
- `deploy/delivery-test.sh`, as expressly prohibited.

Restored-source static hygiene was run under Node 22.18.0:

```text
pnpm lint: PASS
pnpm typecheck: PASS
```

The Kubernetes delivery path remains unproven by this round. No local result here
can close the CI-only runner failure.

## Restoration proof

After reversing the one frozen full candidate patch, all three product files
match their starting hashes:

```text
e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2  apps/api/src/data/binding.repository.ts
3ca818b6dcd0da4903a272c7d6000917919b0430903488f1b50bb621c5783454  apps/api/src/data/period-coordinate.ts
8b77cdf0ede845a722beb44cb7b398a03fab6e24da66b673799ae0ba51ce1104  apps/api/src/data/submission.repository.ts
```

The first attempt at F32 stopped correctly because an older canonical-base
identity did not match. That history is retained here as provenance; the
corrected base preflight above passed, so the final stop is the independent
candidate structural failure.

## Evidence committed

- `founder docs/F32-f30-base.patch` (canonical corrected base)
- `founder docs/F32-candidate.patch` (reproducible full candidate diff,
  corrected during independent acceptance and retained although the candidate
  is restored)
- `apps/api/test/measurements/resolve-bindings.f32-cell.ts` (per-cell raw
  artifact instrument used for the stopped preflight)
- this report

## Rules relied on

D4/D45/R6 (facts remain INSERT-only), D7 (snapshot and pinned-child semantics),
D11 (tenant-scoped repository boundaries), and F32's equality-first,
experimental-isolation, raw-plan, fixed-threshold, byte-restoration, and
stop-on-failure rules. No threshold, planner setting, schema, migration,
dependency, timeout, product contract, or source outside the authorised
candidate file was changed.

## Pre-disposal pg-boss check

Run while PostgreSQL was still up, before disposal:

```text
 client_addr | count
-------------+-------
(0 rows)
```
