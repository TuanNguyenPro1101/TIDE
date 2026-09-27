# BRIEF-F45T — the delivery test's cleanup finishes in bounded time when Docker hangs, and never reads "could not list" as "not there"

**Version 3.** Implementation round. Target model: **luna** (`gpt-6-luna`, effort max),
run through `tools/agent/codex-run.sh`.

## Revision

**v3.** Five second-review faults fixed inline (below). Four were one shape: a
fixture proved the helper, not the call site.

**v2.** Four review faults fixed (below). One of them changes the verdict rule:
§6 is new and is the orchestrator's decision, not yours to revisit.

**v1.** Citations measured at `518bb17` on `main`, which contains F45R
(`6dcbcce`). Your base is the later planning commit that adds this brief;
nothing else is in flight. Record your base SHA.

## Changed from v2

- **Call sites, not only helpers.** T7c/T7d hang `docker network rm` and
  `docker image rm` inside `cleanup()` itself with every earlier call
  answering. T9 runs the start-up check and then `cleanup()` in one shell with
  both resources present, so the flags the check sets are the flags cleanup
  reads. T10 asserts statically that the script's top level calls the start-up
  function before `trap cleanup EXIT` and assigns `*_WAS_PRESENT` nowhere else.
- **T6b/T6c:** start-up with both present (registry listed as `k3d-tide-registry`)
  and mixed — the green sides that T6 alone left open.
- **T8b:** a full `cleanup()` whose delete leaves the cluster present — the
  `FAILED` half of §6.
- **Scope:** the verdict block in `cleanup()` is in scope for §6.

## Changed from v1

- **§6 added — the verdict.** v1 forbade changing `cleanup()`'s exit, so a run
  that passed but could not confirm its cleanup still printed `completed and
  cleaned up` and exited 0. That is a success line without a positive witness.
  It now exits 1 with its own line. The Ask-first item is narrowed accordingly.
- **T7 added:** `docker network rm` and `docker image rm` each hang in their own
  fixture, so leaving either unbounded is red. T4 only proved they are skipped.
- **T5b added:** start-up with a failing **cluster** list, not only registry.
- **T3 tightened:** after the first timeout the fake log holds **no** further
  `k3d` or `docker` invocation of any kind, not merely no `registry list`.

## Why

On 2026-09-27 Docker Desktop's VM (8 GB) hung during a local
`deploy/delivery-test.sh` run. `kubectl rollout status` failed, the EXIT trap
ran `cleanup()`, and `k3d cluster list` then blocked for **30 minutes with no
output** until the processes were killed by hand. `AGENTS.md`: *"A guard that
hangs is not reporting — give every one a timeout so a stall reads as a
failure."* macOS has no `timeout(1)`.

F45R's implementer also recorded a residual as a ruling:
`cluster_exists()` / `registry_exists()` (`deploy/delivery-test.sh:3434-3442`)
are `k3d … list 2>/dev/null | awk …` under `set -o pipefail` (`:3`), so a
**failing** list returns the same non-zero status as "absent". Two consequences:

1. In cleanup, a listing failure prints `NOT_CREATED` — a leak reported as "never
   made", which is the false-negative twin of the false alarm F45R removed.
2. **At start-up** (`:9055-9060`), a listing failure sets
   `CLUSTER_WAS_PRESENT=0` / `REGISTRY_WAS_PRESENT=0` for a cluster or registry
   that may already exist — so cleanup would later **delete something this run
   did not create**, e.g. the founder's `tide-local`. That is the invariant F45
   exists to protect (`AGENTS.md`: `CLUSTER_WAS_PRESENT` and
   `REGISTRY_WAS_PRESENT` "exist so a run never deletes what it did not create").

## The rule, exactly

### 1. Existence has three answers

`cluster_exists` and `registry_exists` answer **present (0)**, **absent (1)**
or **unknown (2)**. Unknown means the list command failed, timed out, or was
skipped because Docker was already found unresponsive. Present/absent are
decided exactly as today (same `awk` matchers, including the `k3d-` registry
alias at `:3436`).

### 2. Start-up refuses on unknown

At `:9055-9060`, if either answer is unknown the script prints one line naming
which list failed and **exits non-zero before building anything and before
`trap cleanup EXIT` is set** (`:9070`), so nothing is created and nothing is
deleted. Extract the start-up check into a function so a fixture can call it;
your ruling on its name.

### 3. Every Docker and k3d call in `cleanup()` is bounded

Add one helper that runs a command with a wall-clock limit — background it,
poll, and on expiry send `TERM`, then `KILL` after a short grace — and returns
`124` on timeout, the command's own status otherwise. Two traps to avoid, both
real:

- **Do not capture a bounded command with `$(…)` over a pipe.** A killed
  command whose child still holds the pipe keeps `$(…)` blocked forever. Send
  its stdout to a temporary file and read the file.
- **One fixture runner fakes `sleep`** (`createFakeCommands`,
  `tools/delivery-test-tests/check-delivery-test.mjs:191`; its `sleep` exits 0
  at once, `:302`). F45's runner (`:477`) does not. A poll loop that counts
  `sleep` calls would expire instantly under the first and correctly under the
  second; decide expiry by `$SECONDS` (or `date`), as `:222` and `:278` already
  do, so the helper behaves the same under both.

Limits, as globals near `:87-94` (precedent: the `F45_Q*` constants there), each
overridable from the environment **only** so fixtures can use 1–2 s:

| Call | Limit |
|---|---|
| `k3d cluster list`, `k3d registry list` | 30 s |
| `k3d cluster delete`, `k3d registry delete` | 120 s |
| `docker network rm` | 30 s |
| `docker image rm -f …` | 120 s |

`helm uninstall … --timeout 120s` and `kubectl delete namespace … --timeout=120s`
(`:3601-3602`) are out of scope: they talk to the cluster's API over the
network, and on the failed run they returned in seconds with "connection
refused".

### 4. After the first Docker timeout, stop calling Docker

The first bounded Docker/k3d call that times out sets a flag. Every later
Docker/k3d call in the same cleanup is **skipped** (not attempted), and the
script prints **once**, on stderr:

- that Docker did not answer within the limit and is probably hung, and
- the exact commands to finish cleanup by hand for what this run owned (only
  the resources whose `*_WAS_PRESENT` is `0`, and this run's image tags).

A fully hung Docker must therefore cost one limit, not the sum of all of them.

### 5. Markers

`f45_dispose_owned` (`:3549-3592`) gains one value:

| State | Marker | Stream |
|---|---|---|
| was_present=1 | `SKIPPED_PREEXISTING` | stdout (unchanged) |
| existence unknown before delete | `UNKNOWN` — no delete attempted | **stderr** |
| absent | `NOT_CREATED` | stdout (unchanged) |
| present → delete → absent | `DELETED` | stdout (unchanged) |
| present → delete → present | `FAILED` | stderr (unchanged) |
| present → delete → unknown | `UNKNOWN` | stderr |

A delete that timed out is judged by the post-check like any other; with the
flag from §4 set, that post-check is skipped and the marker is `UNKNOWN`.

### 6. A run whose cleanup is unconfirmed does not report success

If any F45 marker in this cleanup is `FAILED` or `UNKNOWN`, or §4's flag is set,
then a run that would otherwise exit 0 exits **1**, and instead of
`completed and cleaned up` it prints, on stderr:

`[delivery-test] the run passed, but cleanup could not confirm it removed what it created — see the F45 markers above`

A run that already failed keeps its own non-zero status and its existing
`cleanup completed after failure (exit N)` line. The `STOPPED BEFORE THE END`
check (`:3640-3644`) is unchanged and still comes first.

**Pre-committed, do not loosen:** every F45R fixture K1–K7 stays green
unchanged — in particular K7, whose cleanup is clean, still exits 0.

## Fixtures — in `tools/delivery-test-tests/check-delivery-test.mjs`

Extend F45R's runner (`runF45CleanupFixture`, `:477`) and its fake `k3d`. The
fake needs a **hang** mode that uses `/bin/sleep` by absolute path (so no fake
`sleep` can shorten it) and writes its pid to a file, and a **list-fails**
mode (exit 1, nothing on stdout).

| # | Setup | Expected |
|---|---|---|
| T1 | `cluster list` hangs, limits 1–2 s | helper for the cluster returns within 10 s; `F45_CLUSTER_DELETE=UNKNOWN` on stderr; no delete invoked; the hanging fake's pid is dead afterwards |
| T2 | `cluster list` exits 1 | `UNKNOWN` on stderr, not `NOT_CREATED`; no delete invoked — run for **registry** too |
| T3 | cluster present, `cluster delete` hangs | the hung-Docker message on stderr; cluster marker `UNKNOWN`; **no** `k3d` or `docker` invocation of any kind after the hanging delete (fake log, in order) |
| T4 | `cleanup()` itself (F45R's K7 shape, all commands faked), `cluster list` hangs | completes within 10 s; hung-Docker message **exactly once**; manual commands name `tide-local`, `tide-registry` and this run's image tags; **no** `docker network rm` or `docker image rm` invoked (fake log) |
| T5 | start-up check, `registry list` exits 1 | non-zero; a line naming the registry list; no `k3d … create`/`delete` invoked |
| T5b | start-up check, `cluster list` exits 1 | non-zero; a line naming the cluster list; no `k3d … create`/`delete` invoked |
| T6 | start-up check, both lists answer, both absent | zero; both `*_WAS_PRESENT=0` — the green side of T5 |
| T7a | the bounded helper around `docker network rm`, fake `docker` hangs | returns within 10 s with the timeout status; the hanging pid is dead |
| T7b | the same for `docker image rm -f` | same |
| T8 | `cleanup()` with `status=0`, `DELIVERY_TEST_REACHED_THE_END=1`, `cluster list` hangs | exits **1**; §6's line on stderr; **no** `completed and cleaned up` |
| T8b | `cleanup()`, `status=0`, reached the end, cluster present (was_present=0), `cluster delete` exits 0 and it stays | `FAILED` marker; exits **1**; §6's line; no success line |
| T7c | `cleanup()`, k3d answers (both absent), `docker network rm` hangs | completes within 10 s; the hung-Docker message; the hanging pid dead; exits 1 (§6) |
| T7d | `cleanup()`, k3d and `docker network rm` answer, `docker image rm` hangs | same |
| T6b | start-up check, both present, registry listed as `k3d-tide-registry` | zero; both `*_WAS_PRESENT=1` |
| T6c | start-up check, cluster absent, registry present | zero; `CLUSTER_WAS_PRESENT=0`, `REGISTRY_WAS_PRESENT=1` — then the existing "cluster without registry" refusal (`:9061-9064`) does **not** fire, since that refusal is for the opposite mix |
| T9 | start-up check, then `cleanup()` in the **same** shell, both present, `status=0`, reached the end | both `SKIPPED_PREEXISTING`; no `k3d … delete` in the fake log; exits 0 |
| T10 | static, over `deploy/delivery-test.sh` text | the top level calls the start-up function after the `LIBRARY_ONLY` return and before `trap cleanup EXIT`; no top-level line assigns `CLUSTER_WAS_PRESENT=1` or `REGISTRY_WAS_PRESENT=1` outside it (precedent for a static check over the script: `assertM6DeliveryLegs`, `check-delivery-test.mjs:89`) |

For every fixture, write down the wrong implementation it rejects, break the
source on purpose, watch it go red, restore it. Minimum breaks: remove the bound
(T1 red — the fixture's own 10 s spawn timeout is the witness); unbound
`docker network rm` (T7a red) and `docker image rm` (T7b red) in turn; read a
failed list as absent again (T2 red); drop the skip after the first timeout (T3
or T4 red); start-up treating unknown as absent (T5 and T5b red); keep the old
verdict (T8 red).

## Out of scope — do not touch

`helm`/`kubectl` calls in `cleanup()`; `diagnostics()` and `on_error()`;
`deploy/cluster-setup.sh`; `.github/workflows/`; every fixture outside the F45
cleanup group; any other part of `deploy/delivery-test.sh` beyond the existence
functions, the start-up check, `f45_dispose_owned`, the Docker calls in
`cleanup()`, the verdict block at the end of `cleanup()` (for §6 only), the new
helper and its limit globals. No danger zone is involved.

## Acceptance

```bash
eval "$(fnm env --shell bash)" && fnm use 22.18.0
bash -n deploy/delivery-test.sh
node tools/delivery-test-tests/check-delivery-test.mjs
pnpm lint
pnpm typecheck
```

All green. **Do not run `deploy/delivery-test.sh` itself** — the orchestrator
runs the delivery path.

## Ask first — stop, do not decide

- Any change to `cleanup()`'s exit status or verdict lines **beyond §6**.
- Any path by which cleanup could delete a resource whose `*_WAS_PRESENT` is `1`
  or unknown.

## Machine state

Your worktree is `../TIDE-f45t` on `feature/f45t`, created by the orchestrator.
Network is on; push is blocked for this worktree and every remote ref is
compared after your run. No PostgreSQL is needed. Docker is reachable, but this
round needs none of it: every `k3d`, `docker`, `helm` and `kubectl` call goes to
a fake. Do not start, stop or remove any container, cluster or registry
yourself; `tools/agent/dispose.sh` at the end is the one exception.
