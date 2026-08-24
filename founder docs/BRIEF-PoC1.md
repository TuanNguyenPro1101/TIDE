# BRIEF-PoC1 — freeze the demo, walk it, and make `UAT.md` tell the truth

**Revision.** `main` is `62c8b0b`; `origin/main` is `031ec4e` with twelve commits
local and unpushed. **The commit that adds this brief is the demo SHA**, and it
carries the tag **`poc-demo-1`**. This brief is one commit behind itself; that is
deliberate and the tag resolves it — work at the tag, not at `main`.

**Round type.** Demo readiness. No product code changes. `apps/api/src/data/`,
`packages/db/` and `packages/calc-engine/` are danger zones and are **not in
scope**: a defect found there is **reported, not fixed**. In this round *nothing*
is fixed — see "What you do when you find a defect".

**Audience for the thing you are checking:** PTSC leadership, not business users.
That is why there is no performance work here.

---

## Why this round exists

`UAT.md` was last walked end to end at **`5847662`, 2026-08-22** (`UAT.md:724`).
Since then roughly thirty commits landed, including two that changed product
source — F27 and the F26 revert. The script has drifted five rounds out of date
once before, while the founder was testing *from* it, and a script describing a
two-round-old product sends the reader hunting for defects that are really
documentation. That makes the real defects look like noise.

The founder demonstrates this to PTSC leadership from a frozen SHA. Everything
below serves that.

## Scope — three things, in this order

### 1. Bring the demo up at the tag, on the machine that will be used

```bash
git checkout poc-demo-1
./tools/demo-up.sh
```

Report the printed URL and the actual URL you used. **`demo-up.sh` once printed
`localhost:8080` while every internal probe called `127.0.0.1:8080` — different
addresses on macOS — so a stale server answered the printed URL while every check
passed.** A status code cannot tell two servers apart; the body can. Check the
body.

### 2. Walk the nine-step demo scenario, in a browser, as a human would

The scenario is `founder docs/PLAN-PoC-Pilot.md` §A2. In order:

| Step | What to do |
|---|---|
| A2.2 | A unit opens its submission, types receipts and payments, watches the closing balance change |
| A2.3 | Drive the balance below the minimum buffer; the live warning must appear; enter an adjustment with a reason |
| A2.4 | Submit; the server recalculates; submitting **without** a reason must be refused with `MIN_CASH_COMMENT_REQUIRED` |
| A2.5 | Parent reviews and **returns** with a comment; the unit edits and resubmits |
| A2.6 | Parent approves |
| A2.7 | Open `DEBT_PLAN` and show the figures arriving from the form just approved |
| A2.8 | Open the provenance of one cell; export Excel and PDF and **open both in a real application** |
| A2.9 | Open the progress dashboard |

You may sign in with the demo accounts `demo-up.sh` prints — `parent-demo`,
`unit-a-demo`, `unit-b-demo`, `unit-c-demo`. That permission covers these
accounts on this local demo and nothing else.

**One capture per step, named for what is in it.** A screenshot filed under a
step it does not show is worse than a missing one: it turns a gap someone could
have closed into a claim someone has to disprove. A verification round once filed
one image under four step names, including the two that were the whole point, and
finding that took a hashing script. **If a step cannot be captured, name the file
`-not-captured` and say why** — that is a good outcome.

**State the conditions beside every number and every claim about the screen:**
viewport in pixels, which account, which period, which unit. A brief of mine once
said the queue showed three rows "in a full desktop viewport" and truncated its
row action; both numbers came from an 800px pane, and at 1440×900 the baseline
was nine rows with nothing truncated. **A measurement without its conditions is
an opinion.**

**Measure and report one number:** wall-clock to open a submission detail, five
times, median, with the conditions above. I have told the founder to expect
**~2.1 seconds** on a clean demo and I want that checked on the real machine
rather than taken from me.

### 3. Make `UAT.md` match what is on the screen at `poc-demo-1`

Walk the whole script — `founder docs/UAT.md`, 740 lines, sections 1 through 5 —
and for **every** divergence between what it promises and what the product does,
correct the script.

- **Preserve the step numbering 1..63.** The founder navigates by number.
- Update the authoritative coverage matrix at `UAT.md:680-694` where a status has
  genuinely changed. Do not upgrade a status you have not personally seen.
- Add an execution-record row for this walk: date, the commit `poc-demo-1`,
  runtime and browser, PASS/FAIL, witness filename.
- Where the script asks for something the product does not do, **say what the
  product does instead** — do not delete the step silently.

## What you do when you find a defect

**Report it. Do not fix it.** Not in product code, not in a config, not "while I
was there". This round's value is an honest picture of the product at one SHA; a
fix folded into it makes the picture untrue and the tag meaningless.

Write each defect with: what you did, what you expected from `UAT.md`, what
happened, the capture filename, and whether it would be visible to leadership
during the nine-step scenario. **That last field is the one the founder needs.**

## Hard bans

- **No `.xls*` file, no export artefact, and nothing from `Báo cáo mẫu Ban TCKT/`
  may be committed.** You will download Excel and PDF exports in A2.8 — open
  them, describe them, screenshot them, and leave them out of the commit. Check
  `git status --short` before committing and again after.
- No product code change, no migration, no seed change, no dependency.
- Do not change any threshold, timeout or budget.
- Do not `git push`, do not merge, do not commit to `main`.
- Do not run `deploy/delivery-test.sh` — it binds 8080 and `demo-up.sh` is
  already there.

## Machine state, measured just now

- **Free:** no containers running; 5432, 8080, 8081, 9000, 15432 and 18080 all
  unbound; one worktree (the primary checkout); no k3d cluster; no stray API
  process.
- **`demo-up.sh` binds 8080, 5432, 8081 and 9000 and cannot be moved off them** —
  the seeded Keycloak realm accepts only 8080 as a redirect target. So this round
  owns those ports; do not start anything else that wants them.
- This round runs from the **primary checkout** on purpose, because the demo is
  what the founder will show. `dispose.sh` refuses to run there — so clean up
  with `./tools/demo-down.sh`, which is scoped to this checkout's Compose project
  and its volumes.
- Node **`22.18.0`** (`.nvmrc`).

## Before you hand back

```bash
./tools/demo-down.sh
git status --short          # must show only UAT.md, the report and the captures
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name='pgboss' group by client_addr;" 2>/dev/null || true
```

One `pgboss` client address is correct. Two means a dev server from an earlier
round is eating jobs — that once cost three rounds chasing an intermittent PDF
bug that was one stray process.

Commit on your own branch. Report: the nine-step walk with one capture each,
the open-detail timing with its conditions, every `UAT.md` divergence you
corrected, every defect you found and did **not** fix, and **what you could not
do**.
