# BRIEF-F59 — an operational verifier for the audit chain, and one question that may stop it

**Version 3.** Package: `apps/api` (tests) and `tools/`.
Rules that bind: `AGENTS.md` #1, #2, D13.

## Revision

This is **v3**, written against `poc-demo-3` = `ae52a83` on `main`. CI is green on
all four jobs at `ec49151` (run `33756325138`). A review returned `NO-GO` on v1
with seven blockers; every one held on the source, and one of them was a false
premise in my own headline.

## Changed from v2

**v3** — second review round, five blockers, all held. **Part A gains a
same-settings arm** so a faulty probe cannot be mistaken for a D13 defect, and a
prescribed discriminating instant and output style so the `DateStyle` arm is not
vacuous (`ISO, MDY` and `ISO, DMY` render identically) · the trigger expression is
**pasted verbatim** instead of paraphrased · the header gains an **outcome** field
so the legitimate stop has an honest verdict, and Part-B fields may be `NOT_RUN` ·
the claim drops *"a root we already trust"*, which the brief itself said it does
not deliver · owner refusal checks `session_user` **and** `current_user`, the real
table owner, superuser and `SET ROLE` membership, and `DELETE`/`TRUNCATE` as well
as `UPDATE`, with **two separate negatives** · the `entry_hash` tamper must use a
**different valid** 64-character hex value, or a format checker passes it.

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
every hash after it. v2 of this brief said *"against a root we already trust"* —
which is still too much, because a replay starting from the conventional empty
predecessor checks **internal consistency** and nothing more, and this round
delivers no external root at all.

**This exact sentence goes in the report**, and `F59_CLAIM_WORDING` records it:

> The verifier checks whether the stored chain is internally consistent under the
> established rendering contract, and detects accidental or incomplete rewriting.
> It does not authenticate the chain against an external trusted root or against
> the schema owner.

A `PASS` must never be described as *intact*, *authentic* or *tamper-proof*.

It is still worth doing, and it is still a pilot blocker: the common case is a
mistake or a partial rewrite, not a competent forger, and today nobody can even
answer *"is the chain consistent?"* without writing SQL by hand.

## The trap, and it will cost the round if it is not read first

The trigger computes this, pasted verbatim from
`packages/db/migrations/0007_audit.sql:41-48` — do not work from a paraphrase,
the `convert_to`/`encode` wrapping is part of the preimage:

```sql
NEW.payload_hash := encode(sha256(convert_to(NEW.payload::text, 'UTF8')), 'hex');
NEW.entry_hash := encode(
  sha256(convert_to(
    NEW.prev_hash || '|' || NEW.tenant_id::text || '|' || NEW.at::text || '|'
    || NEW.actor || '|' || NEW.action || '|' || NEW.object_type || '|'
    || NEW.object_id || '|' || NEW.payload_hash,
    'UTF8')),
  'hex');
```

`prev_hash` is `coalesce(previous, '')` — the first row's predecessor is the
empty string, not NULL.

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

**Measure it before building anything, in three arms and in this order.** The
first arm exists so a broken probe cannot be reported as a broken product.

**Arm 1 — validate the probe.** New reader session, **same** `TimeZone` and
`DateStyle` as the writer. Recomputed hashes **must match**. If they do not, the
probe is wrong — wrong separator, wrong encoding, wrong field order — and nothing
after this means anything. Fix the probe before continuing.

**Arm 2 — different settings, with the rendering difference witnessed first.**
Capture `SHOW TimeZone`, `SHOW DateStyle`, the literal `at`, and **both**
`at::text` renderings. **Assert the two text values differ before interpreting a
hash mismatch.** If the renderings are identical, the arm proved nothing and the
settings were badly chosen.

**Arm 3 — a discriminating instant and a discriminating style.** Use
`2026-09-23 17:23:45.678901+00`, writer at `UTC` with `DateStyle 'ISO, MDY'`,
reader at `Asia/Ho_Chi_Minh` with `DateStyle 'SQL, DMY'`, and the reverse. Both
the date representation and the zone must visibly change. **`ISO, MDY` and
`ISO, DMY` render identically** — a probe built on that pair is vacuous and would
report "stable" while the defect is present.

Then:

- **If Arm 1 matches and Arms 2 and 3 also match** across every combination,
  record it and continue to Part B.
- **If Arm 1 matches and Arm 2 or 3 diverges, STOP** with
  `F59_OUTCOME = SETTINGS_DEPENDENT_STOP`. The chain is not verifiable across
  sessions. Report the settings, both `at::text` values and both hashes.

**Do not choose the fix.** There are two, they are not equivalent, and the choice
is the founder's:

- **Containment** — pin `TimeZone` and `DateStyle` for every writer and prove
  what the historical rows were written under. Note that `database.ts` and the
  chart are **not** every writer: seeds, migrations, manual `psql` and owner
  interventions all write too, and a database or role default can still be
  overridden per session.
- **Repair** — canonicalise the trigger's preimage, with a plan for the chain
  already written under the old rule. That is a migration, a danger zone, and
  D13 **Ask first**.

Present both with what each costs. A stop here is a good round, and the more
valuable of the two outcomes.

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

Prose is not enough here: `RUNS_AS` can be filled in while the tool used the
owner URL. **The verifier refuses at start-up**, and the checks are wider than
v2 said:

- inspect **both `session_user` and `current_user`** — `current_user` is the
  effective role and changes under `SET ROLE`, so it alone does not identify the
  login;
- resolve the **actual owner of the `audit_log` table**, not the schema owner;
- refuse a **superuser**, refuse membership in or `SET` access to the table owner,
  and refuse any effective `UPDATE`, `DELETE` **or** `TRUNCATE` — all three are
  revoked by `0008_roles_and_grants.sql:44`, and v2 checked only `UPDATE`.

`has_table_privilege(current_user, 'public.audit_log', 'UPDATE,DELETE,TRUNCATE')`
answers this **without writing anything**; a comma-separated list is true if any
named privilege is held.

**Two separate negatives, because one cannot prove two checks exist.** The owner
credential makes *is-owner* and *can-write* both true at once, so a build missing
either arm still goes red on it. So: (1) the owner credential, and (2) a
non-owner login temporarily granted one forbidden privilege in the disposable
test database. Watch both red.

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
- **A tampered `entry_hash` is caught, and the tamper must be a *valid* value.**
  Replace it with a **different, well-formed 64-character lowercase hex string** —
  not `deadbeef`. A verifier that only checks the shape `^[0-9a-f]{64}$` would
  pass a malformed value and report a mismatch without ever recomputing anything.
  The tool must name **the altered row itself**, not merely its successor's
  broken link, and report it as a hash mismatch rather than a link break.
- **A deleted row is caught.** Remove a row in the middle; the successor's
  `prev_hash` no longer matches and the tool names the break.

And one that decides whether the tool is worth anything:

- **A clean chain verifies clean.** Run it over the seeded database untouched and
  get a pass, with the number of rows checked **and the wall-clock time** printed.
  This is an **O(N) replay** and that is accepted for pilot scale; report the
  number, and **do not invent a scalability threshold** from a single run. A verifier that cannot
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
F59_OUTCOME                = SETTINGS_DEPENDENT_STOP | VERIFIER_PASS | VERIFIER_FAIL | INCOMPLETE
                           # SETTINGS_DEPENDENT_STOP is a successful round.
                           # Every Part-B field below may be NOT_RUN under it.
F59_MIGRATION_ADDED        = NO       # anything else is a stop

# Part A
F59_PROBE_SAME_SETTINGS_OK = YES | NO     # arm 1; NO means fix the probe, not the product
F59_RENDERINGS_DIFFERED    = YES | NO     # arm 2; both at::text values, witnessed
F59_SESSION_COMBINATIONS   = <TimeZone/DateStyle pairs, both directions>
F59_CROSS_SESSION_STABLE   = YES | NO
F59_STOP_OPTIONS_PRESENTED = <containment and repair, with costs>   # only on a stop

# Part B
F59_RECOMPUTE_LOCATION     = SQL | NODE | NOT_RUN   # if NODE, the rendering proof
F59_CLEAN_CHAIN_ROWS       = <rows verified> | NOT_RUN
F59_FULL_REPLAY_MS         = <wall-clock for the full replay> | NOT_RUN
F59_TAMPERED_PAYLOAD_RED   = <seq, and the mismatch type> | NOT_RUN
F59_TAMPERED_HASH_RED      = <seq, the mismatch type, and the valid hex used> | NOT_RUN
F59_DELETED_ROW_RED        = <the seq it named> | NOT_RUN
F59_SEQ_GAP_PASSES         = YES | NO | NOT_RUN
F59_ANCHORS_WRITTEN        = NO           # anything else is a stop
F59_COLLECTED_BY_VITEST    = YES | NO | NOT_RUN
F59_RUNS_AS                = <session_user / current_user> | NOT_RUN
F59_OWNER_REFUSAL_RED      = YES | NO | NOT_RUN    # negative 1, owner credential
F59_GRANTED_REFUSAL_RED    = YES | NO | NOT_RUN    # negative 2, one forbidden privilege
F59_CLAIM_WORDING          = <the sentence, verbatim from this brief>

> The verifier checks whether the stored chain is internally consistent under the
> established rendering contract, and detects accidental or incomplete rewriting.
> It does not authenticate the chain against an external trusted root or against
> the schema owner.

A `PASS` must never be described as *intact*, *authentic* or *tamper-proof*.

It is still worth doing, and it is still a pilot blocker: the common case is a
mistake or a partial rewrite, not a competent forger, and today nobody can even
answer *"is the chain consistent?"* without writing SQL by hand.

## Ask first — stop, do not rule

Part A's arm 2 or 3 diverges — stop with `SETTINGS_DEPENDENT_STOP` and present
**both** fix options with their costs, do not choose one · a migration is needed ·
the trigger has to change · the verifier cannot run without the owner credential ·
anything that would write an `audit_anchor` row.

Arm 1 failing is **not** a stop: it means the probe is wrong. Fix the probe.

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
