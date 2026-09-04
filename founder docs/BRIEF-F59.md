# BRIEF-F59 — the audit chain nobody has ever verified

**Version 1.** Package: `apps/api` (tests) and `tools/`.
Rules that bind: `AGENTS.md` #1, #2, D13.

## Revision

This is **v1**, written against `poc-demo-3` = `ae52a83` on `main`. CI is green on
all four jobs at `ec49151` (run `33756325138`).

**Run `git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here.

## Why this round exists

`audit_log` is hash-chained by a `BEFORE INSERT` trigger
(`0007_audit.sql:33-57`), and `0008` revokes `UPDATE`/`DELETE`/`TRUNCATE` from
`tide_app`. The design intent is a record that cannot be rewritten without
breaking the chain.

**Nothing in this repository has ever checked that chain.** No tool reads
`entry_hash`; `audit_anchor` — created in `0007` precisely so verification need
not replay from row 1 — has never had a row written.

That matters more since the intervention runbook shipped
(`deploy/manual-intervention-runbook.md`): the same owner credential that makes a
manual correction can also rewrite the chain, so `audit_log` is only evidence if
someone can prove it is intact. The runbook says so in its own §9, and the
founder approved this work on that basis. It is a **pilot blocker**, not a
nice-to-have.

## The trap, and it will cost the round if it is not read first

The trigger computes:

```sql
entry_hash = sha256(prev_hash ||'|'|| tenant_id::text ||'|'|| at::text ||'|'||
                    actor ||'|'|| action ||'|'|| object_type ||'|'||
                    object_id ||'|'|| payload_hash)
payload_hash = sha256(payload::text)
```

Two of those are **PostgreSQL text renderings**, not values:

- `at::text` — a `timestamptz` rendered under the session's `DateStyle` and
  `TimeZone`. A JavaScript `Date` formatted in Node will **not** reproduce it.
- `payload::text` — `jsonb` rendered by PostgreSQL, with its own key ordering and
  whitespace. `JSON.stringify` will **not** reproduce it.

So **recompute in SQL**, in the same session that reads the row — or, if you
recompute in Node, prove byte-equality of both renderings against the database
first and say so in the report. This formula was verified by hand on
2026-09-02 in SQL and returned true; that is the only form known to work.

## Scope

**1 — A verifier that walks the chain and names the first divergence.**

For each row in `seq` order: recompute `payload_hash` and `entry_hash`, and check
`prev_hash` equals the predecessor's `entry_hash`. Report the **first** `seq`
where any of the three fails, and which one.

**2 — Anchors, so verification does not replay from row 1 forever.**

`audit_anchor` is `(anchor_id, tenant_id, seq_from, seq_to, root_hash, sealed_at)`
with `CHECK (seq_to >= seq_from)`. **Decide and write down what `root_hash` is**;
the chain is linear, so the defensible answer is *the `entry_hash` at `seq_to`*,
and verification from an anchor starts at `seq_from` with the anchor's own
predecessor as the incoming `prev_hash`. If you choose differently, say why.

The tool writes an anchor **only after a full verify of the range succeeded**, and
a later run verifies from the newest anchor forward. An anchor written over an
unverified range is worse than no anchor.

**3 — It must actually run.** `AGENTS.md`: *"A guard that is never run is not a
guard, whatever it proves"* — nine resolver cases sat in a standalone script for
four months because vitest did not collect them. So the verifier ships as a test
file vitest collects **and** as something a human can run on a laptop against a
real database. The difference between those two outcomes is the file name; check
which one you built.

**4 — It runs as the application role.** Verifying needs `SELECT` only, which
`tide_app` has. **Do not** make the verifier need the owner credential — a tool
that needs the credential it is auditing is not much of an audit.

### Out of scope

Migrations · any change to the trigger or to `0007` · `apps/api/src` product
source · the runbook · CI workflow edits beyond what `pnpm test` already runs.

**No migration.** `audit_anchor` already exists. If you conclude one is needed,
**stop**.

## What must not become possible

Three watched-red controls, each broken on purpose against a real database and
each restored afterwards:

- **A tampered payload is caught.** `UPDATE audit_log SET payload = …` as the
  owner on one row, verify, and the tool names **that** `seq`.
- **A tampered `entry_hash` is caught**, and reported as a hash mismatch rather
  than as a broken link.
- **A deleted row is caught.** Remove a row in the middle; the successor's
  `prev_hash` no longer matches and the tool names the break.

And one that decides whether the tool is worth anything:

- **A clean chain verifies clean.** Run it over the seeded database untouched and
  get a pass, with the number of rows checked printed. A verifier that cannot
  distinguish a good chain from a bad one is a red light nobody will believe.

## Acceptance — machine-readable block first

```
F59_VERDICT                = PASS | FAIL | INCOMPLETE
F59_MIGRATION_ADDED        = NO       # anything else is a stop
F59_RECOMPUTE_LOCATION     = SQL | NODE   # if NODE, the rendering proof
F59_CLEAN_CHAIN_ROWS       = <rows verified on the seeded database>
F59_TAMPERED_PAYLOAD_RED   = <the seq it named>
F59_TAMPERED_HASH_RED      = <the seq it named>
F59_DELETED_ROW_RED        = <the seq it named>
F59_ANCHOR_ROOT_HASH_IS    = <your definition, in one line>
F59_ANCHOR_WRITTEN_AFTER   = <what must succeed before an anchor is written>
F59_RESUMES_FROM_ANCHOR    = YES | NO
F59_COLLECTED_BY_VITEST    = YES | NO
F59_RUNS_AS                = <the role the verifier connects as>
F59_LINT                   = PASS | FAIL | NOT_RUN
F59_TYPECHECK              = PASS | FAIL | NOT_RUN
F59_API_TEST               = PASS | FAIL | NOT_RUN
```

## Ask first — stop, do not rule

A migration is needed · the trigger has to change · the verifier needs the owner
credential · `root_hash` cannot be defined without changing `audit_anchor`.

For ordinary ambiguity, rule and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

Must print `v22.18.0`, in every shell. Bring PostgreSQL up from **your own
worktree**, never the primary checkout, so `tools/agent/dispose.sh` can take it
down. No cluster and no delivery test are needed.

Before handing back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck && pnpm -F api test
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

## Deliverables

The verifier, its anchor handling, the four controls above with their output
pasted, and `founder docs/REPORT-F59.md` — machine-readable block first, then
**what you could not do**, in those words.
