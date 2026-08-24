# F29 Round 3 — two-candidate screen

## Result

**Neither candidate survives. Do not implement either one.**

- `entity_scope AS NOT MATERIALIZED` preserved the answer but failed at the
  first gated volume, 159 facts. It improved the unanalysed state, then left
  the analysed state on the bad plan.
- `binding_period AS NOT MATERIALIZED` preserved the answer and made the
  1,159-fact statistics ratio look excellent, but only by making both states
  about 25 times slower than the good baseline. The absolute wall-clock leg
  correctly killed it.

No survivor was implemented. The two temporary source patches were restored;
both product files are byte-identical to `main`.

## Conditions

- Branch `feature/f29-screen`, based on `8a2339f`.
- Node `22.18.0`; pnpm `11.18.0`.
- PostgreSQL `17.10 on aarch64-unknown-linux-musl` in this worktree's Compose
  project, exposed only on host port `15432`.
- One fresh private database per measured `(variant, volume)`.
- Each database followed the fixed protocol: populate; analyse the five named
  tables; excluded warm-up; three unanalysed observations; exactly one
  `ANALYZE entity_edge`; excluded warm-up; three analysed observations.
- No planner GUC, index, schema, migration, dependency, cache, population-path
  `ANALYZE`, seed or product change was introduced.

The host initially exposed Node 24, so the round did not use it. The official
Node 22.18.0 Darwin arm64 archive was downloaded to `/private/tmp`; its computed
SHA-256 and the value in Node's published `SHASUMS256.txt` were identical:

```text
2c12913cba67af77ded8a399df3fd91c2e7f8628c7079da40bb9ff33bf00dfc0  node-v22.18.0-darwin-arm64.tar.gz
```

## Step zero

**Answer: yes. At 159 facts, the plan fingerprint changes when `entity_edge`
is analysed.** The gate therefore applies at both 159 and 1,159 facts.

| state | full fingerprint | candidate fingerprint | coarse fingerprint | candidate/coarse `entity_scope` loops | candidate probes |
|---|---|---|---|---:|---:|
| five tables; edge unanalysed | `27a21c2a…e851c2` | `5041299e…22e08e` | `a6d53260…10ab1b` | 1 / 1 | 381,570 |
| plus `entity_edge` analysed | `79c427c5…c9e1a2` | `6aa37303…232c9` | `15551a54…7c711` | 3,634 / 5,959 | 381,570 |

All three analysed captures were exactly equal on every required structural
witness:

```text
capture count      3
full fingerprint   79c427c5c19bef1a3e4453a62ab7c7990cb7e1f69fe8d13c8d1dcc353bc9e1a2
candidate          6aa37303bd69983df7c392a34d2dcebfe58b611e5dadc9d6ed263b2ff54232c9
coarse             15551a546012d05462a79cea33fa0be240a8a6fd8fbfca393570d1c93ef7c711
candidate loops    3634
coarse loops       5959
candidate probes   381570
```

## Batch equality — run before performance

Candidate 1, exit 0:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren"]}
```

Candidate 2, exit 0:

```text
{"kind":"equality","equal":true,"cases":["normal","nothing","self","parent","children","pinnedChildren","voidedNewest","currencyUnconstrained","currencyUsd"]}
{"kind":"batch-equality","equal":true,"cases":["liveMixedScopes","pinnedChildren"]}
```

Both candidates also returned one canonical result across every warm-up and
recorded execution in each performance database. Within every pre/post pair,
the compiled SQL hash and canonical parameter hash were identical.

## Twelve matrix conditions

`PASS` on a baseline row means a valid reference cell, not that the current
defect is acceptable. Candidate status is the paired volume verdict because the
gate compares the two states.

| variant | facts | edge state | median ms | max relative spread | status |
|---|---:|---|---:|---:|---|
| baseline | 159 | unanalysed | 707.535 | 0.6% | **PASS — valid reference** |
| baseline | 159 | analysed | 5,308.258 | 1.6% | **PASS — valid reference** |
| baseline | 1,159 | unanalysed | 70.964 | 4.7% | **PASS — valid reference** |
| baseline | 1,159 | analysed | 2,436.626 | 0.3% | **PASS — valid reference** |
| `entity_scope NOT MATERIALIZED` | 159 | unanalysed | 239.853 | 1.1% | **FAIL** |
| `entity_scope NOT MATERIALIZED` | 159 | analysed | 5,145.285 | 0.5% | **FAIL** |
| `entity_scope NOT MATERIALIZED` | 1,159 | unanalysed | — | — | **NOT RUN — fail-fast** |
| `entity_scope NOT MATERIALIZED` | 1,159 | analysed | — | — | **NOT RUN — fail-fast** |
| `binding_period NOT MATERIALIZED` | 159 | unanalysed | 106.591 | 0.4% | **INVALID** |
| `binding_period NOT MATERIALIZED` | 159 | analysed | 180.121 | 26.6% | **INVALID** |
| `binding_period NOT MATERIALIZED` | 1,159 | unanalysed | 1,765.792 | 0.4% | **FAIL** |
| `binding_period NOT MATERIALIZED` | 1,159 | analysed | 1,785.781 | 0.3% | **FAIL** |

Candidate 2's 159 cell is invalid, not failed: the analysed triple exceeded the
fixed 20% spread ceiling. It is not converted into a verdict. Candidate 2 is
dead independently because its valid 1,159 cell fails the gate.

## Kill-gate arithmetic

| candidate / volume | output | timing ratio ≤1.25 | absolute wall ≤1.25 | probe ratio ≤2 | analysed probes ≤7,250 | unanalysed probes ≤1,450 | verdict |
|---|---|---:|---:|---:|---:|---:|---|
| `entity_scope NOT MATERIALIZED`, 159 | pass | **21.452 fail** | **7.272 fail** | **5.514 fail** | **381,570 fail** | **69,195 fail** | **DEAD** |
| `entity_scope NOT MATERIALIZED`, 1,159 | pass | — | — | — | — | — | not run, fail-fast |
| `binding_period NOT MATERIALIZED`, 159 | pass | 1.690 | 0.255 | **114 fail** | **59,850 fail** | 525 pass | **INVALID timing cell** |
| `binding_period NOT MATERIALIZED`, 1,159 | pass | 1.011 pass | **25.165 fail** | 1.000 pass | **381,570 fail** | **381,570 fail** | **DEAD** |

The absolute wall leg did the work it was added to do. Without it, candidate 2
at 1,159 would have looked stable on ratio alone while regressing the good state
from 70.964 ms to 1,765.792 ms.

## Probe-instrument boundary found during the screen

Candidate 2's 159 plan moved `fiscal_year` above the fact scan. The existing
`partitionMetrics()` locator therefore returned zero candidate probes even
though the retained `candidates` branch visibly executed fact-partition scans.
Zero was not treated as a pass.

The Round 3 harness now records two values:

- `legacyFiscalYearLocatedProbes`, preserving what the shared Round 1 helper
  reports;
- `candidateFactPartitionProbes`, the same sum of `Actual Loops`, but enumerated
  under the already-normalised `Subquery Scan` alias `candidates`.

The branch-based enumeration reproduced every pre-existing count exactly:

```text
baseline 159                           381570 / 381570
baseline 1159                             725 / 381570
entity_scope NOT MATERIALIZED 159       69195 / 381570
```

For candidate 2 at 159 it exposed the legacy miss:

```text
legacy fiscal_year locator                  0 / 0
candidates-branch fact scan loops         525 / 59850
```

This correction uses the same raw plans, changes no threshold and creates no
extra database. The 159 artifact was mechanically enriched from its retained
raw plan; no measurement was rerun.

## Plan and resource evidence

- Candidate 1 at 159 reduced unanalysed probes from 381,570 to 69,195 and the
  median from 707.535 to 239.853 ms, but analysed probes stayed 381,570 and the
  median stayed 5,145.285 ms. Its analysed coarse branch still recorded
  10,660,732 shared hits.
- Candidate 2 at 1,159 selected 381,570 probes in both states. Candidate/coarse
  shared hits were about 773k / 2.015m in both states: stable, but expensive.
- Shared reads and temporary blocks were zero in every retained plan. JIT was
  absent. Sorts remained in memory; no spill explains any result.
- Full, candidate and coarse fingerprints; fact and index scan types; branch
  blocks; sort/hash runtime details; top nodes by `Actual Rows × Actual Loops`;
  manifests; SQL/parameter hashes; and full raw plans are retained under
  `founder docs/F29-screen-plans/`.

## Recommendation

**Neither candidate works.** The next prototype I would try is not another
planner nudge. Round 2's good plan joins the request, binding-period,
period-scope and entity-scope coordinates before it enters the fact partitions.
Prototype explicit materialised coordinate relations for the `candidates` and
`coarse_candidates` paths, then screen that shape under this same gate. That is
more invasive than a one-word CTE modifier and belongs to a new founder-approved
round; it must not be smuggled into this one.

Stacking the two failed candidates was not attempted. The brief explicitly bans
combining them, and neither independent result justifies overriding that rule.

## Product-source restoration

Before either patch, the source hashes were:

```text
e7d7bc8e92866c28aa251ad6fde4a8ceeb1edec1af8b88b3611dba236fdc4de2  apps/api/src/data/binding.repository.ts
3ca818b6dcd0da4903a272c7d6000917919b0430903488f1b50bb621c5783454  apps/api/src/data/period-coordinate.ts
```

After restoring both candidates, the hashes are identical. `git diff` for both
files is empty.

## Rules relied on

- D4 / D45 / R6: fixtures only insert facts; no fact is updated or deleted.
- D7: the real pinned-children equality fixture preserves snapshot semantics.
- D11: every measurement executes the production tenant-scoped repository
  statement against a private real PostgreSQL database.
- The root evidence rules: distinguishable correctness witnesses, fixed
  thresholds, exact structural counters, explicit invalid cells, and raw plans
  retained rather than inferred from timing.

## Gates and cleanup

All commands below ran on the restored tree under Node 22.18.0:

```text
pnpm lint
exit 0
Design token CSS scan passed: 2 stylesheet(s) checked.

pnpm typecheck
exit 0
Scope: 6 of 7 workspace projects; all six typechecks Done.

pnpm -F api test
exit 0
Test Files  49 passed (49)
Tests       271 passed (271)
Duration    339.15s

Round 1 characterisation inside the full suite
ratio       7.163
spread      0.6%
probes      381570

pnpm licence-check
exit 0
Licence allowlist passed: 301 production packages.

pnpm dep-check
exit 0
Dependency allowlist passed: scanned 7 package.json files.

jq empty founder docs/F29-screen-plans/*.json
exit 0

git diff --check
exit 0
```

The first sandboxed `pnpm licence-check` attempt did not reach the checker:
pnpm received `EPERM` while opening a temporary file in the sibling worktree.
The required escalated rerun above is the licence result; the sandbox failure is
not presented as a product or gate failure.

Final clean-status and disposal output are reported in the handback after the
evidence commit, because recording them in this file would itself make the tree
dirty again.

## Not done / could not prove

- No candidate survived, so 3,000 facts and 19 entities were correctly not run.
- Candidate 1's 1,159 cells were correctly not run after it died at 159.
- Candidate 2's 159 timing cell is invalid; no retry was made because the fixed
  topology allows one database per `(variant, volume)` and the brief says not to
  turn an invalid measurement into a verdict.
- No survivor was implemented.
- No delivery test, merge, push or CI run was performed.
- These local arm64 measurements do not prove 2-CPU-runner safety or CI
  behaviour.

---

## Orchestrator verification (added at merge, not by the round)

Every number above was recomputed from the retained artefacts rather than read
from this report. Medians, spreads, all six gate ratios and all five probe
counts reproduce exactly; both product files are sha256-identical to `main`; the
shared Round 1 instrument is untouched; step zero's three analysed replicates
carry identical fingerprints and differ from the unanalysed one. The verdict
stands. Four things the round did not state, recorded because the next round
needs them.

**1 — The pathology relocates; it does not lift.** The summary says candidate 2
"made both states about 25 times slower", which is true at 1,159 and the
opposite of what happened at 159:

| candidate 2, 159 facts | baseline | candidate | |
|---|---:|---:|---|
| unanalysed | 707.535 ms / 381,570 probes | 106.591 ms / **525** | 6.6× faster |
| analysed | 5,308.258 ms / 381,570 probes | 180.121 ms / 59,850 | 29× faster |

525 probes is **better than the best plan measured anywhere in F29** — the good
baseline plan is 725. So candidate 2 does not fail to help at demo scale; it
moves the bad plan from 159 to 1,159. That strengthens the DEAD verdict rather
than softening it: **fact counts only ever grow**, so a change that wins at 159
and loses at 1,159 wins today and loses permanently. Any future candidate must
be judged on that asymmetry, not on the operating point we happen to sit at.

**2 — A second instrument boundary, of the same class as the one reported.** The
round found that candidate 2 moved `fiscal_year` above the fact scans, making
the legacy locator report zero. Candidate 1 has the same problem in a different
counter: `NOT MATERIALIZED` inlines the CTE, the `CTE Scan` node disappears, and
`candidateEntityScope` reports `nodeCount: 0` in **both** states. It did not
affect the verdict — candidate 1 died on wall-clock — but a zero that means
"unmeasurable" reads exactly like a zero that means "fixed". Two counters have
now failed this way in one round. **A structural counter that a candidate can
delete is not a gate.**

**3 — The two structural counters decouple, which limits Round 2's
attribution.** Candidate 2 at 1,159 holds `entity_scope` loops at **1** in both
states while still performing **381,570** fact probes. Round 2 read
"loops 1 → 3,634" and "probes 725 → 381,570" as one phenomenon; they are
separable. A guard watching loops alone would have called that cell healthy.

**4 — The invalid cell is a warm-up artefact, not instability.** The analysed
triple was `[228.037, 180.121, 179.018]` — a first-observation outlier, with the
remaining two 0.6% apart. One excluded warm-up was not enough for that variant.
The next round should discard the first recorded observation as well, or warm up
twice, **decided before measuring** — never after seeing a spread.

Two smaller notes. The harness changed mid-round: three artefacts carry the node
shape `{loops, rows, indexCond, filter}` and two carry the committed shape
`{actualLoops, actualRows, indexName}`, so the committed instrument does not
reproduce the fields of the first three. Every count still reconciles under both
shapes, but the old shape retained `indexCond` and `filter` — showing F27's
`ps.fiscal_year = fv_7.fiscal_year` in place — which the new one drops; keep
both. And sequential scans on fact partitions appear in every cell including the
baseline, up to 9,765 loops, all emitting zero rows: harmless here, and concrete
evidence that a loop-sum probe metric can be fed by scans rather than probes.
