# Prompt for Codex — run rounds P6, P7 and P8

You are implementing three independent rounds in the **TIDE** repository. Each
has a written brief; the briefs are the specification and they were checked
against the code before they were written.

Read `/AGENTS.md` first, then the `AGENTS.md` of any package you touch. They are
normative. If a request contradicts them, stop and say so.

## The three rounds

| Round | Brief | Subject |
|---|---|---|
| P6 | `founder docs/BRIEF-P6.md` | F5 + F6 — a queue that dies at boot must be able to come back |
| P7 | `founder docs/BRIEF-P7.md` | F17 + F18 — objects that no row points at |
| P8 | `founder docs/BRIEF-P8.md` | The liquidity report's default period, and two strings that never reached the locale table |

They touch nearly disjoint areas — P6 the queue services, P7 export and binding
file handling, P8 the web app plus one contract field. **Do them one at a time,
each in its own worktree and its own branch**, so that a stall in one does not
hold the other two:

```bash
tools/agent/worktree.sh new p6-queue-recovery
tools/agent/worktree.sh new p7-orphan-objects
tools/agent/worktree.sh new p8-report-and-strings
```

Hand back **one report per round**. Do not merge them together.

## Machine state, true as of this prompt

- Ports **8080, 8081, 5432, 9000 are free**. Docker is up. Nothing of ours is
  running.
- `pnpm -F api test` needs PostgreSQL on 5432 — `docker compose up -d postgres`
  from the primary checkout is enough. The integration files create and drop
  their own databases through `apps/api/test/support/test-database.ts`, so they
  do not touch demo data.
- `pnpm -F web dev` and `demo-up.sh` serve on **8080** and only 8080; it is the
  sole redirect origin the seeded Keycloak realm accepts.
- **You may open the browser and sign in** with `parent-demo`, `unit-a-demo`,
  `unit-b-demo`, `unit-c-demo`; the password is printed by `demo-up.sh`. P8
  requires a browser leg; P6 and P7 do not.
- Move the delivery test with `TIDE_INGRESS_PORT=18080`. Never set
  `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## CI is red, on purpose, and it is not yours

`Kubernetes delivery path` fails on the forced-queue leg: a recalculation
outruns the 30-second `statement_timeout` on the runner (register item **F21**).
P5 measured it and did not fix it. `validate`, `Gate 1 fixture and browser
parity` and `images` are green.

So when you run the delivery test, **it is expected to fail on that leg**.
Report *where* it failed and confirm it is that leg and not something you
introduced. Do not try to fix F21, and do not push.

## Rules that apply to all three

- **Commit on your own branch.** Never commit to `main`, never merge, never
  push — pushing is the founder's, and it is what starts CI.
- **Every guard ships with a negative fixture you have watched fail.** Break the
  source on purpose, run it, paste the failing output verbatim, restore it. A
  check nobody has seen go red is not a check.
- **Never loosen a pre-committed threshold to make something pass** — the
  reconciler interval or grace, `statement_timeout`, the pool max, `retryLimit`,
  any poll budget, the §5b latency numbers. If one is wrong, say so with the
  measurement beside it.
- **A grant added to make something work is a finding, not a fix.**
- **Stop rather than decide alone** on anything in the Ask-first list of the
  brief you are on, or in `/AGENTS.md`. A correct stop costs one message and is
  the behaviour we most want. **The briefs have been wrong before** — three of
  the last eight rounds found a real error in one. If a brief names a file,
  field or line that does not exist, say so; that is a good outcome, not a
  failure on your part.
- **Report what you could not do.** Never report success for work that is partly
  done.

Before handing each round back, from that round's worktree:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A stray dev server becomes a second `pg-boss` worker against the demo database
and has cost this project three rounds. If you ran `demo-up.sh`, run
`./tools/demo-down.sh`.

## What each report must contain

What changed · which rule IDs it relies on · **every control's output, verbatim**
· the screenshots for P8, one per step, named for what is in them (and
`-not-captured` with a reason where a step could not be captured) · the results
of `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`, `pnpm -F web test` · where
the delivery test failed · and what you could not do.

P7 additionally owes a **written answer**, not a patch, to the three F18
questions in its brief. P8 additionally owes the Part D written answer and a
`UAT.md` update, because it changes what is on screen.
