# BRIEF-F45R — the delivery test's cleanup says "not created" instead of "FAILED" or "DELETED" for a cluster or registry it never made

**Version 3.** Implementation round. Target model: **luna** (`gpt-6-luna`, effort max),
run through `tools/agent/codex-run.sh`. This is also the pilot round of
`founder docs/SPEC-AGENT-CLI-2026-09-27.md` §6.

## Revision

**v3.** Two second-review faults fixed inline (below). The rule is unchanged.

**v2.** Four review faults fixed (below). The rule is unchanged.

**v1.** Citations measured at `6723715` on `main`. Your base is the later
planning commit that adds this brief; nothing else is in flight. Record your
base SHA.

## Changed from v2

- **K7 added — the seam.** K1–K6 call the helper directly, so a correct helper
  that `cleanup()` never calls would pass them all while the delivery path kept
  printing the false markers. K7 runs `cleanup()` itself, with every command it
  reaches faked.
- The first red run is a **missing-function** red, not a behaviour red — the
  helper does not exist yet. That is expected; the behaviour proof is the break
  list after implementation.

## Changed from v1

- **K6 added.** K2–K4 never tested a delete that *exits 1 yet removes* the
  resource, so an implementation that still trusted a failing exit code passed
  them all. K4 catches one direction of the exit-code lie; K6 the other.
- Acceptance adds `pnpm typecheck` (`AGENTS.md` › Task contract).
- The `git grep` claim now names every file it finds.
- The prompt now permits `dispose.sh` and its documented Docker effects on
  your own compose project, which the "never touch a container" line had
  forbidden.

## Why

CI run 36282481416 (2026-09-27) failed in step 1/7 — `docker build` of the web
image, because the npm registry answered 503 — before
`deploy/cluster-setup.sh` had created anything. Cleanup then printed:

```
[delivery-test] F45_CLUSTER_DELETE=DELETED name=tide-local
[delivery-test] F45_REGISTRY_DELETE=FAILED name=tide-registry
```

Both lines are false. Neither the cluster nor the registry ever existed.
`k3d cluster delete` of an absent cluster exits 0, so the cluster line says
`DELETED`; `k3d registry delete` of an absent registry exits non-zero, so the
registry line says `FAILED` on stderr. A cleanup marker that reads `FAILED` on
a run where nothing leaked teaches the reader to ignore `FAILED`, which is the
line that matters on the run where something did leak.

The mechanism, `deploy/delivery-test.sh`:

- `:67-68` — `CLUSTER_WAS_PRESENT=0`, `REGISTRY_WAS_PRESENT=0`.
- `:3434-3442` — `registry_exists()` and `cluster_exists()`, each an `awk` over
  `k3d registry list` / `k3d cluster list`.
- `:9026-9031` — the two flags are set to 1 before the run when the resource
  already exists.
- `:3548` — `cleanup()`; `:3561-3579` is the block that prints the four marker
  values. It decides `DELETED`/`FAILED` from the **exit code of the delete**,
  never from whether the resource exists.
- `:9055` — the first `docker build`; `:9083` — `bash "$SCRIPT_DIR/cluster-setup.sh"`,
  which is what creates the registry and cluster. Anything that fails between
  `:9040-9041` (the traps) and `:9083` reaches cleanup with nothing created.

No tool or workflow parses these markers: `git grep` finds them in this script,
in old `REPORT-*.md` files, and as prose in `PLAN-CODEX-CLI-2026-09-27.md` and
`SPEC-AGENT-CLI-2026-09-27.md`. None is a parser, so changing the set of values
breaks no consumer.

## The rule, exactly

For each of the cluster and the registry, when `*_WAS_PRESENT` is `0`:

| State at cleanup | Action | Marker | Stream |
|---|---|---|---|
| does not exist | no delete call | `F45_<X>_DELETE=NOT_CREATED name=…` | stdout |
| exists; delete runs; afterwards it **does not exist** | delete | `F45_<X>_DELETE=DELETED name=…` | stdout |
| exists; delete runs; afterwards it **still exists** (whatever the exit code) | delete | `F45_<X>_DELETE=FAILED name=…` | stderr |

`*_WAS_PRESENT=1` keeps today's `SKIPPED_PREEXISTING` and makes no delete call.
`TIDE_KEEP_CLUSTER=1` keeps today's behaviour.

`DELETED` is decided by **absence afterwards**, not by the delete's exit code —
the exit code is exactly what lied in the CI run. This is the "positive
witness" rule in `AGENTS.md` ("a guard's success path needs a positive witness,
not a silent one").

**Pre-committed, do not loosen:** a delete that leaves the resource in place
must still print `FAILED` on stderr. The fix removes a false alarm; it must not
remove a true one.

Shape: extract one helper, e.g. `f45_dispose_owned <kind> <name> <was_present>`
where `<kind>` is `cluster` or `registry`, and call it twice from `cleanup()`.
Your ruling on the name and signature. Keep the order: cluster first, then
registry, then the existing `docker network rm` at `:3580-3585`, unchanged.

## Fixtures — in `tools/delivery-test-tests/check-delivery-test.mjs`

Precedent: the file already sources the script in library mode
(`TIDE_DELIVERY_TEST_LIBRARY_ONLY=1`, `:309-367`, `runFixture`) with fake
commands first on `PATH` (`createFakeCommands`, `:191`). Follow it. Add a fake
`k3d` whose `cluster list` / `registry list` output and `delete` behaviour come
from state files, and which logs every invocation. Call the helper directly —
**not** `cleanup()`, which would reach `helm` and `kubectl`.

K7 is the one exception to "call the helper directly": it runs `cleanup()`
itself, in a subshell (it ends with `exit`), with fake `helm`, `kubectl`,
`docker` and `k3d` first on `PATH`, `status` 0, `DELIVERY_TEST_REACHED_THE_END=1`
and a scratch `TMP_DIR`; both resources absent. It asserts both `NOT_CREATED`
lines, no `k3d … delete` invocation, and that no real `helm`/`kubectl` could have
run (the fakes log every call; assert they were called). Check that
`f63_release_holder` is harmless in library mode before relying on it; if it is
not, that is a ruling, not a stop.

Each fixture asserts the marker **and** the stream **and** whether a delete was
invoked:

| # | Setup | Expected |
|---|---|---|
| K1 | was_present=0, resource absent | `NOT_CREATED` on stdout; no `delete` invoked; nothing on stderr containing `FAILED` |
| K2 | was_present=0, present; delete removes it | `DELETED` on stdout; one `delete` invoked |
| K3 | was_present=0, present; delete exits 1 and it stays | `FAILED` on stderr |
| K4 | was_present=0, present; delete **exits 0** and it stays | `FAILED` on stderr — the exit-code lie, from the other side |
| K5 | was_present=1 | `SKIPPED_PREEXISTING`; no `delete` invoked |
| K6 | was_present=0, present; delete **exits 1** but it is gone afterwards | `DELETED` on stdout — the exit-code lie, from the first side |
| K7 | `cleanup()` itself, both absent, both was_present=0 | `F45_CLUSTER_DELETE=NOT_CREATED` and `F45_REGISTRY_DELETE=NOT_CREATED`; no delete invoked |

Run K1–K4 and K6 for **both** kinds; the defect had two faces (cluster `DELETED`,
registry `FAILED`) and one kind alone cannot show both. K5 once per kind.

Registry names: `registry_exists()` matches both `tide-registry` and
`k3d-tide-registry` (`:3436`). Make the fake list the `k3d-` form in at least
one fixture so the helper is proven through the same matcher the script uses.

For every fixture, write down the wrong implementation it rejects, break the
source on purpose, watch it go red, restore it. Minimum breaks to show:
decide `DELETED` from the exit code again (K4 and K6 red); drop the existence check
before delete (K1 red); print `FAILED` on stdout (K3 red); restore the old inline block in `cleanup()`
while keeping the helper (K7 red).

## Out of scope — do not touch

Everything in `deploy/delivery-test.sh` outside `cleanup()`'s cluster/registry
block and the new helper; `deploy/cluster-setup.sh`; `.github/workflows/`;
every other fixture in `check-delivery-test.mjs`. No danger zone is involved
(`AGENTS.md` › Danger zones).

## Acceptance

```bash
eval "$(fnm env --shell bash)" && fnm use 22.18.0
bash -n deploy/delivery-test.sh
node tools/delivery-test-tests/check-delivery-test.mjs
pnpm lint
pnpm typecheck
```

All green. **Do not run `deploy/delivery-test.sh` itself** — the orchestrator
runs the delivery path; CI runs it again on push.

## Ask first — stop, do not decide

- Any change to what `cleanup()` exits with, or to the `completed and cleaned
  up` / `STOPPED BEFORE THE END` verdict lines.
- Any change that would make the cleanup delete something it did not create.

## Machine state

Your worktree is `../TIDE-f45r` on `feature/f45r`, created by the orchestrator.
Network is on (for `pnpm install`); push is blocked for this worktree and every
remote ref is compared after your run, so do not try. No PostgreSQL is needed.
Docker is reachable but this round needs none of it — do not start, stop or
remove any container, and never touch k3d clusters or registries: every k3d
call in this round goes to your fake.
