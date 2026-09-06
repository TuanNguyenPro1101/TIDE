# Manual intervention runbook — the narrow cases the product does not cover

Rewritten 2026-09-04, B2.6 Part 1. **Supersedes the withdrawn 2026-09-02
version.** That draft carried a backdating route that rule #6 and D7 forbid, and
that would not have worked anyway; a review returned nine blockers and the file
was marked `NOT APPROVED`. Everything about revising a signed figure has since
moved into the product.

## 1. Read this first: most of what this file used to cover is now a product path

**A wrong figure in an approved submission is corrected in the application, not
here.** D68 and F57/F58: the unit finds the error and asks the corporation, the
corporation opens a new version, the unit works it through its own preparer and
approver, and the approved version stays exactly as signed. It records who
authorised it, why, and when.

So the first question for any request is: **can the product do this?** If yes,
the answer is not in this file. Manual intervention is for the cases the product
has no path for, and the list is short.

## 2. What is still in scope

| Case | Mechanism |
|---|---|
| A figure is wrong in a submission **nobody has approved** | Not an intervention. The unit edits its draft |
| A figure is wrong in an **approved** submission | Not an intervention. **The corporation opens a revision** (D68) |
| Reference data is wrong — currency, FX rate, working calendar | Manual, and **each type is its own procedure**; see §6 |
| The wrong person is recorded as approver | Manual, and the recommendation is **not to overwrite the row**; see §5 |
| A submission is stuck in a state no transition leaves | Manual, and **each `from → to` needs its own written procedure**; see §6 |

Anything not in this table stops and comes back to the founder.

## 3. The five rules that do not bend

1. **One transaction.** The before-image, the change and the `audit_log` row
   commit together or not at all. There is no state of the world in which the
   change exists and its record does not.
2. **The before-image is read inside that transaction.** A value copied from an
   earlier query is a statement, not evidence.
3. **Dry run first.** The whole transaction runs once ending in `ROLLBACK`, and
   the founder sees the before and after it produced. Only then does it run again
   ending in `COMMIT`.
4. **The founder confirms the exact SQL.** Description → SQL → founder says go →
   execute. Never description → execute.
5. **Never write `fact_value` by hand.** Rule #1 makes it INSERT-only, and F57
   made the legitimate correction a product path. If a request seems to need a
   fact written here, it is a revision, and it belongs in the application.

## 4. Credential and connection

Run as the **owner** (`tide`), never the runtime credential. `tide_runtime` is a
member of `tide_app`, and `tide_app` is revoked `UPDATE`/`DELETE`/`TRUNCATE` on
`fact_value` and `audit_log` (`0008_roles_and_grants.sql:41,47`) and on
`approval`, `submission_event` and `derivation_snapshot`
(`0024_append_only_approval_records.sql:23-25`). Those revocations are the
product's safety rails and they stay on; the owner is the deliberate exception,
used under this procedure and no other way.

**The owner is an exception to the grants, and not to the triggers.** Since
2026-09-05 four write paths are refused by triggers rather than by privilege,
and a trigger does not care which role you are:

| Refused | Condition |
|---|---|
| `cell_binding`, `platform_call` | the row's `template_version` is not `DRAFT` (`0026`) |
| `consolidation_input` | the consolidated `submission` is `APPROVED` (`0026`) |
| `submission_cell_value` | the submission is not `DRAFT` or `RETURNED` (`0027`) |

Running into one of these as the owner is the control working, not a
misconfiguration. There is a way past — `ALTER TABLE ... DISABLE TRIGGER` is
DDL only the owner can perform — and using it is **a decision, not a step in
this procedure**: it needs its own written approval, in the ticket, before the
session starts, and it belongs in the transcript beside the change. If a
request appears to need one of these writes, treat that as a signal that the
request is a product change rather than a correction.

**And `fact_value` has a rule the loader now enforces:** an opening-balance
entry dated at or behind the watermark of an approved submission for the same
entity, at that period or a later one, is refused. The equivalent write by hand
is not refused — it is **detected**: approval records a fingerprint of every
cell it rendered (`0025`) and a nightly job recomputes and compares. A manual
fact written behind a signed watermark will therefore appear in the next
morning's `render_drift_detected` log line, naming the submission. That is
intended. Do not treat the alarm as a false positive; either the change was
approved and the report says so, or it was not.

```bash
docker compose exec -T postgres psql -U tide -d tide -v ON_ERROR_STOP=1
```

`ON_ERROR_STOP=1` is not optional. Without it a failed statement is skipped and
`COMMIT` still runs, which is exactly how a half-applied correction happens.

Before `BEGIN`, always:

```sql
SELECT current_database(), current_user, inet_server_addr();
```

## 5. The wrong approver, and why the row is not overwritten

`approval` holds who signed and on whose authority. Overwriting it destroys the
record being questioned, which is why `0024` revoked that privilege from the
application. **The recommendation is to leave the row standing and record the
truth beside it** — an `audit_log` entry naming the submission, the row, what is
wrong and what is correct.

The alternative — correct the row and log it — is defensible and is the
**founder's call, per instance**. It is not a standing authorisation.

## 6. What still needs its own procedure before it is used

These are named so nobody improvises them at 11pm:

- **A stuck submission.** `UPDATE submission` state plus a `submission_event` row
  can create states the product cannot reach: `DRAFT` still holding a snapshot or
  approval, `submitted_at` and `is_current` disagreeing, a consolidation pin left
  dangling. **Each `from → to` gets its own written procedure with its
  postconditions**, and the `submission` state machine is `AGENTS.md`
  **Ask first**.
- **Reference data.** Currency, FX rate and working calendar have very different
  blast radii — an FX rate or a calendar change can move many figures and many
  deadlines at once. **Each type is its own procedure**, and each must state how
  to find the reports it affects.

Until a case has its procedure, the answer is **stop and report**, not improvise.

## 7. The transaction template

For the cases in §5 and §6 once they have a procedure. Fill the `\set` values,
run once ending in `ROLLBACK`, show the founder, then run again with `COMMIT`.
Nothing else changes between the two runs.

```sql
\set ON_ERROR_STOP on

\set tenant        '00000000-0000-0000-0000-000000000000'
\set object_type   'approval'
\set object_id     '00000000-0000-0000-0000-000000000000'
\set requested_by  'brian.nguyen@thegeng.com'
\set requested_at  '2026-09-04T09:00:00+07:00'
\set request       'the founder request, verbatim, in his own words'
\set reason        'why this change is correct'

SELECT current_database(), current_user;

BEGIN;

-- 1. Before-image, read here and nowhere else. Narrow it to the rows the
--    procedure changes, and include every row it could affect.
CREATE TEMP TABLE before_image ON COMMIT DROP AS
SELECT * FROM approval
 WHERE tenant_id = :'tenant'::uuid
   AND submission_id = :'object_id'::uuid;

-- 2. The change, from the procedure for this case. Always tenant-scoped.

-- 3. After-image, from the same query as the before-image.
CREATE TEMP TABLE after_image ON COMMIT DROP AS
SELECT * FROM approval
 WHERE tenant_id = :'tenant'::uuid
   AND submission_id = :'object_id'::uuid;

-- 4. The record. The BEFORE INSERT trigger chains this row exactly as it chains
--    one the API writes, including when the owner inserts it.
INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload)
VALUES (
  :'tenant'::uuid,
  'ops:cto',
  'MANUAL_CORRECTION',
  :'object_type',
  :'object_id',
  jsonb_build_object(
    'requested_by',     :'requested_by',
    'requested_at',     :'requested_at',
    'request_verbatim', :'request',
    'reason',           :'reason',
    'executed_by',      'ops:cto',
    'before', (SELECT coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) FROM before_image b),
    'after',  (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM after_image a)
  )
);

SELECT 'before' AS phase, * FROM before_image
UNION ALL
SELECT 'after', * FROM after_image;

ROLLBACK;   -- dry run. Change to COMMIT only after the founder has seen this.
```

`action` is `MANUAL_CORRECTION` and `actor` is `ops:cto`. Both are new vocabulary
in a free-text column; keep them exactly as written so the audit can be filtered
on them.

## 8. What was verified by running it

On 2026-09-02, against a migrated and seeded local database, as the owner, inside
a transaction ending in `ROLLBACK`:

- **An owner-inserted `audit_log` row is chained exactly like one the API
  writes.** `prev_hash` equalled the previous row's `entry_hash`, and
  `entry_hash` recomputed from the trigger's own formula. Both checks returned
  true. This is the claim the whole procedure rests on.
- **`ON_ERROR_STOP=1` stops the script before the audit insert** when a guard
  raises.

The formula that recomputed. It is implemented in
`packages/db/src/audit-chain.ts`, and `at` has been session-independent since
`0028` — a row written before that migration does not reproduce under this
form, and the verifier reports it as unreproducible rather than as forged:

```
entry_hash   = sha256(prev_hash |'|' tenant_id
                      |'|' to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                      |'|' actor |'|' action |'|' object_type |'|' object_id
                      |'|' payload_hash)
payload_hash = sha256(payload::text)
```

## 9. What this procedure does not do

- It does not make a change **detectable from the data**. `audit_log` is the
  whole record.
- It does not **prevent** the same owner credential from rewriting the chain
  afterwards. What changed on 2026-09-06 is that the chain can now be *checked*:
  `pnpm -F @tide/db verify-audit-chain` walks it by its links rather than by
  `seq` — `seq` is `BIGSERIAL`, so a writer chooses where a row lands in a
  sequence-ordered walk — and reports a missing predecessor, a fork, an
  unreachable entry, more than one head, and any disagreement between the link
  order and `seq`. **Run it before the session and again after**, and keep both
  outputs with the ticket: that pair is what turns "chained" into "checked".
  `0028` also made the entry preimage independent of the writing session's
  `DateStyle` and `TimeZone`, so a hash recomputed later actually reproduces —
  before it, an honest row written under different settings and a forged one
  were the same observation.
- It does not defend against an owner who rewrites the **whole** chain
  consistently, because every anchor would be rewritten with it. `audit_anchor`
  has still never had a row; that is deferred with its conditions in
  `founder docs/TODO-DEPENDENCIES-2026-09-06.md` §4, and the short reason is
  that an anchor is only worth anything once it leaves this database.

## 10. Who does what

| | |
|---|---|
| Receives the request, decides it is worth doing | Founder |
| Confirms the product cannot do it | CTO |
| Writes the SQL, runs the dry run, presents before and after | CTO |
| Approves the exact SQL, and §5 per instance | Founder |
| Executes with `COMMIT` | CTO |
| Notifies the affected unit when anything they signed is touched | Founder |

There is no on-call rota to write. With one founder and one CTO the rota is those
two people, and a correction happens when both are available — which is also the
right constraint for a change to signed data.
