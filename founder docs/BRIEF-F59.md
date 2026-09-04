# BRIEF-F59 — an operational verifier for the audit chain, and one question that may stop it

**Version 2.** Package: `apps/api` (tests) and `tools/`.
Rules that bind: `AGENTS.md` #1, #2, D13.

## Revision

This is **v2**, written against `poc-demo-3` = `ae52a83` on `main`. CI is green on
all four jobs at `ec49151` (run `33756325138`). A review returned `NO-GO` on v1
with seven blockers; every one held on the source, and one of them was a false
premise in my own headline.

## Changed from v1

**v2** — **anchors leave this round entirely** (they are mutable by the very role
that would write them, their tenant semantics are undefined against a global
chain, and `root_hash` is Ask-first audit design) · the headline claim *"nobody
has ever verified"* was **false** and is corrected · a new **Part A** measures
whether the chain is verifiable across sessions at all, because the trigger
hashes a timestamp rendering that nothing pins — if it diverges, the round
**stops** and the fix is a migration · the verifier must **refuse to run as the
owner** · the security claim is narrowed to what a recomputation can actually
support.

**Run `git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here.

## Why this round exists, stated honestly

`audit_log` is hash-chained by a `BEFORE INSERT` trigger
(`0007_audit.sql:33-57`), and `0008` revokes `UPDATE`/`DELETE`/`TRUNCATE` from
`tide_app`.

**v1 of this brief said nothing in the repository has ever checked that chain.
That was wrong.** Three collected tests already recompute hashes and links:
`apps/api/test/seeded-audit.integration.test.ts:24`,
`apps/api/test/opening-balance.integration.test.ts:289`, and
`packages/db/test/seed.test.ts:567`. What is missing is not the first hash
verification — it is an **operational verifier**: one that walks the whole chain,
names the first divergence, has tamper controls, and can be run against a
database nobody has just seeded.

**And the security claim has to be narrowed.** A recomputation verifier detects
**accidental or incomplete** rewriting. It cannot prove integrity against the
owner credential the runbook uses: that owner can rewrite a row and recompute
every hash after it. The honest claim is *"detect inconsistency against a root we
already trust"*, and this round does not deliver a trusted root — see the anchors
paragraph below. Say it that way in the report; a guard that claims more than it
measures is the failure this project keeps writing down.

It is still worth doing, and it is still a pilot blocker: the common case is a
mistake or a partial rewrite, not a competent forger, and today nobody can even
answer *"is the chain consistent?"* without writing SQL by hand.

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

## Part A — first, and it may end the round

**Does the chain verify across sessions at all?**

The trigger hashes `NEW.at::text` (`0007_audit.sql:42-49`) — a `timestamptz`
rendered under the **inserting** session's `TimeZone` and `DateStyle`. Nothing
pins either: `packages/db/src/database.ts:31` sets only the connection string,
pool size and statement timeout, and no chart template, compose file or migration
sets them. The writer's session settings are **not recorded anywhere**, so a
verifier in a later session cannot reconstruct them.

v1 of this brief said "recompute in the same session that reads", which is the
wrong session — it is the **writer's** rendering that went into the hash. The
hand check on 2026-09-02 passed only because both sessions happened to share
settings.

**Measure it before building anything.** Insert audit rows with the session at
`TimeZone='UTC'` and again at `TimeZone='Asia/Ho_Chi_Minh'`, and with a
non-default `DateStyle`; then recompute each row's `entry_hash` from a session
with the *other* settings.

- **If the recomputation matches across all combinations**, record that and
  continue to Part B.
- **If any combination diverges, STOP.** The chain is not verifiable across
  sessions, which is a defect in D13's design rather than a gap in tooling, and
  the fix — canonicalising the trigger's preimage — is a migration in a danger
  zone and **Ask first**. Report the exact combination and the two hashes.

Either outcome is a good round. The second is the more valuable one.

## Anchors are out of this round, and here is why so nobody rebuilds them

`audit_anchor` stays empty. Three reasons, all checked on the source:

- **It is mutable by the role that would write it.** `0008` grants
  `SELECT, INSERT, UPDATE, DELETE` on `audit_anchor` to `tide_app` in the general
  table list. An anchor stored beside the chain, writable by the same role, is a
  checkpoint — not an independent seal. A real seal has to leave the database.
- **The chain is global; the anchor is per tenant.** The trigger takes the latest
  row with **no tenant predicate** (`0007_audit.sql:39`), so all tenants share one
  chain. A per-tenant verifier cannot skip interleaved foreign rows and still
  check `prev_hash`; a global verifier can, and then `audit_anchor.tenant_id`
  means nothing.
- **`root_hash` is audit-trail design**, which `AGENTS.md` reserves for the
  founder. v1 delegated it to the implementer. That was wrong.

## Part B — the verifier

**1 — A verifier that walks the chain and names the first divergence.**

For each row in `seq` order: recompute `payload_hash` and `entry_hash`, and check
`prev_hash` equals the predecessor's `entry_hash`. Report the **first** `seq`
where any of the three fails, and which one.

**2 — Never require `seq` to be contiguous.** `BIGSERIAL` values are consumed by
rolled-back transactions, so gaps are normal and harmless. A verifier that treats
a gap as a break will cry wolf on a healthy database and be switched off.

**3 — It must actually run.** `AGENTS.md`: *"A guard that is never run is not a
guard, whatever it proves"* — nine resolver cases sat in a standalone script for
four months because vitest did not collect them. So the verifier ships as a test
file vitest collects **and** as something a human can run on a laptop against a
real database. The difference between those two outcomes is the file name; check
which one you built.

**4 — It refuses to run as the owner, and that refusal is a control.** A tool
that needs the credential it audits is not an audit. `tide_app` is `NOLOGIN`
(`0008_roles_and_grants.sql:16`), so connect with the **runtime login** that
inherits it — the same credential the API uses.

Prose is not enough here: `RUNS_AS` can be filled in while the tool used the owner
URL. **The verifier checks at start-up** that `current_user` is not the schema
owner and that the session cannot `UPDATE audit_log`, and refuses if either
fails. Watch that refusal go red with the owner credential.

### Out of scope

Migrations · any change to the trigger or to `0007` · `apps/api/src` product
source · the runbook · CI workflow edits beyond what `pnpm test` already runs.

**No migration**, and no write to `audit_anchor`. If you conclude either is
needed, **stop** — Part A's failing branch is exactly that stop, and it is the
outcome worth having.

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

- **A `seq` gap is not a break.** Roll back a transaction that consumed a
  sequence value, then verify: it must pass.

And one the review found, which the four above would all miss:

- **A link-only verifier must not pass.** A tool that checks only
  `prev_hash = predecessor.entry_hash` and never recomputes anything would pass
  the tampered-payload control. So the tampered-payload case must be reported as
  a **payload hash mismatch at that row**, not as a broken link at the next one,
  and the report records which.

## Acceptance — machine-readable block first

```
F59_VERDICT                = PASS | FAIL | INCOMPLETE
F59_MIGRATION_ADDED        = NO       # anything else is a stop
F59_CROSS_SESSION_STABLE   = YES | NO | NOT_RUN   # Part A; NO is a stop, and a good outcome
F59_SESSION_COMBINATIONS   = <TimeZone/DateStyle pairs tested>
F59_RECOMPUTE_LOCATION     = SQL | NODE   # if NODE, the rendering proof
F59_CLEAN_CHAIN_ROWS       = <rows verified on the seeded database>
F59_TAMPERED_PAYLOAD_RED   = <seq, and the mismatch type it reported>
F59_TAMPERED_HASH_RED      = <seq, and the mismatch type it reported>
F59_DELETED_ROW_RED        = <the seq it named>
F59_SEQ_GAP_PASSES         = YES | NO
F59_ANCHORS_WRITTEN        = NO          # anything else is a stop
F59_COLLECTED_BY_VITEST    = YES | NO
F59_RUNS_AS                = <current_user the verifier connected as>
F59_OWNER_REFUSAL_RED      = YES | NO    # owner credential, refused at start-up
F59_CLAIM_WORDING          = <the sentence the report uses for what this proves>
F59_LINT                   = PASS | FAIL | NOT_RUN
F59_TYPECHECK              = PASS | FAIL | NOT_RUN
F59_API_TEST               = PASS | FAIL | NOT_RUN
```

## Ask first — stop, do not rule

Part A shows divergence · a migration is needed · the trigger has to change ·
the verifier cannot run without the owner credential · anything that would write
an `audit_anchor` row.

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

Part A's measurement with the session combinations and their hashes; if it
diverged, **that plus a stop is the whole deliverable and it is a good round**.

Otherwise: the verifier, every control in "What must not become possible" with
its output pasted, the owner-refusal red, and `founder docs/REPORT-F59.md` —
machine-readable block first, then **what you could not do**, in those words.

**No `audit_anchor` row is written.** If a deliverable ever reads otherwise
again, that is the brief being wrong.
