Implement `founder docs/BRIEF-F51.md` on `main`, **version 2**. Read the brief
in full before writing anything; it is the specification and this prompt only
tells you how to run the round.

Model: **terra**. Work in your own worktree —
`tools/agent/worktree.sh new f51-deployment-surface` — on your own branch. Never
commit to `main`, never merge, never push.

Before you start, read `AGENTS.md` and `apps/api/AGENTS.md`. The brief is v2
because a review returned seven blockers and an advisory against v1 and every
one held on the source; if you find an eighth, that is the protocol working —
say so.

## What this round is

F50 found the configuration that makes the queued submit path meet the gate, and
none of it can be switched on. This round wires four variables — poll `0.5`,
notify `false`, batch `1`, `DATABASE_MAX_CONNECTIONS` `10` — and, more
importantly, makes it impossible to lose the next one.

It changes **no application source**. Not even for a fixture.

## The five things most likely to go wrong

**One — the chart does not roll the pods, and that is the whole point.**
`api-deployment.yaml:17` has `checksum/api-secret` and no ConfigMap checksum, so
a Helm upgrade can change every value while the running pod keeps its old
environment. Add `checksum/api-config`, prove the **pod-template hash moves** on
a value change, and prove on a live cluster that **every old API pod UID is
gone** — a name can be reused, a UID cannot. Then remove the now-redundant
manual restart in `upgrade_submit_timeout()` (`delivery-test.sh:3283-3290`),
which is called from ten sites that must all still pass.

**Two — the guard must read wiring, not key names.** Render Helm with a unique
sentinel per key→values-path mapping; assert each sentinel lands in the rendered
ConfigMap or Secret **and** that the Deployment's `envFrom` (`:39-42`) mounts
that object. Resolve Compose with `docker compose config --format json` and
inspect `services.api.environment`, never the file text. Coverage and exclusions
must be exhaustive and disjoint over the schema's 22 keys.

**Three — five negatives, all watched red, none of them editing real source.**
Missing key, stale exclusion, wrong values path, missing `envFrom`, wrong Compose
service. Give the guard **overridable fixture paths** for the schema, chart
directory and Compose file. Editing `packages/shared/src/index.ts` to make a
fixture fail is out of scope even temporarily.

**Four — pod environment is not proof the process read the value.** Run the
shipped `loadEnvironment()` (`apps/api/src/config.ts:3`) inside a running
container and print the four parsed values, and add a queued-path timing witness
showing the configured poll reached the worker. If the timing witness cannot be
made reliable through the ingress, **say so and name which claim you are
actually making** — an honestly missing leg beats a proxy dressed as proof.

**Five — if F45 Q2 goes red, diagnose it.** It samples every 50 ms, not two
seconds, so there is no basis for calling a red "calibration" without evidence.
Do not weaken the guard, widen a window, or slow the poll to make it pass.
Report `DELIVERY_FAILED` with the failing assertion, the observed timings and
your diagnosis.

## Decided, and not yours or mine to revisit

Poll `0.5`, notify `false`, batch `1`, admission **stays 2**. The reasoning is
in the brief. Deploying `0.5` **deliberately overrides the schema fallback of
`2`** in both the chart and Compose — that is the round's purpose, not a
mistake to correct.

The gate — `p95 < 2,000 ms`, `max < 3,000 ms` — predates this round and is not
yours or mine to move. This round does **not** close B1.2's C3 cell, and the
report says so.

If you find evidence that one of the four values is wrong, **stop** rather than
ruling: a wrong number in a chart outlives the round that wrote it.

## Rulings, not stalls

For ordinary ambiguity, decide and record it in the session report:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`. A wrong
ruling costs one visible, reversible thing. A round parked on a question I could
have answered costs the whole round.

**Stop and ask** for the brief's **Ask first** list, for a danger zone, and
where the brief contradicts itself or `AGENTS.md`. A correct stop is the
protocol working and the cost is mine.

## Machine

Free right now, and I checked rather than assumed: nothing listening on 5432,
8080, 8081, 9000 or 15432, `docker ps` empty, one worktree.

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

Must print `v22.18.0`, in **every** shell including a background job's.

This round needs a Docker socket, `helm`, and `docker compose config`. The
delivery test brings up its own k3d cluster and registry and disposes of them;
it and `demo-up.sh` both bind 8080 and cannot both run, and the delivery test
can be moved to another ingress port (18080 has been used).

**If you run the delivery test more than once, check `k3d cluster list` and
`k3d registry list` by hand before handing back** — `CLUSTER_WAS_PRESENT` cannot
tell the founder's cluster from your own first run, and F47 leaked one exactly
that way. Say what you found and whether it was yours. Never set
`TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Before you hand back

```bash
pnpm lint && pnpm typecheck && pnpm -F api test
```

Then, from your worktree:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

and the `pgboss` client-address query from `AGENTS.md`. One address is correct;
two means a stray process is eating your jobs.

## Deliverables

- The chart, Compose and `api-deployment.yaml` changes, with the polling
  fragility written into the `values.yaml` comment in the exact terms the brief
  gives — the sleep returns when a **complete worker iteration** drops below
  roughly 400 ms, not when "recalculation gets faster".
- The completeness guard, its five fixtures, its root scripts, and its step in
  the CI `validate` job. There is no `pnpm validate` script; do not invent one.
- The delivery-test legs: rollout proof, parse-in-container, timing witness.
- `founder docs/REPORT-F51.md` — machine-readable block first, exactly the field
  list in the brief, `NOT_RUN` on anything you did not reach, and
  `F51_APP_SOURCE_UNCHANGED` kept distinct from
  `F51_DEPLOYED_BEHAVIOUR_CHANGED`, which is always `YES`.
- **What you could not do**, in those words, at the end.

Report what changed, which rule IDs it relies on, and never report success for
work that is partly done.
