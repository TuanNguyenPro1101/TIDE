# Manual intervention runbook — correcting data that the product will not

> **NOT APPROVED. Do not follow §4 route C, §5 classes 3, 5, 6 or 7, or §6's
> template as written.** A review on 2026-09-02 returned nine blockers and the
> three that decide it were verified on the source:
>
> **1. Route C is the thing rule #6 forbids, and a chat ruling cannot permit it.**
> `AGENTS.md:209` — *"Approved data is immutable (R6). Editing means a new
> version"* — and `packages/db/AGENTS.md:93-95` — *"Detail records edited later
> must not silently restate an approved report"*. Route C is that sentence
> almost verbatim. Precedence is `AGENTS.md` > `ENGINEERING-DECISIONS.md` >
> `ROADMAP.md` > chat, and `AGENTS.md` says to stop and ask when a request
> contradicts it. The correct response to the founder's ruling was to name the
> conflict, not to build the mechanism.
>
> **2. Route C would not even work for the facts most likely to be wrong.** The
> resolver's predicate is `fv.valid_from <= es.fact_watermark OR (es.snapshot_id
> IS NOT NULL AND fv.snapshot_id = es.snapshot_id)`
> (`binding.repository.ts:574-577`), ordered `valid_from DESC, fact_id DESC`. A
> server-recalculated approved fact is written *after* the watermark and pinned
> by `snapshot_id` (`submission.repository.ts:886-888`), so it enters through the
> snapshot branch and outranks any backdated row. The approved figure does not
> move.
>
> **3. The before/after in §6 measures a proxy.** It reads `fact_current`, which
> the runbook calls "the same view the product reads". It is not: the resolver
> reads `fact_value` directly and picks its live row with its own
> `row_number()` partition plus the watermark predicate
> (`binding.repository.ts:546-583`). A total from `fact_current` does not prove
> what the approved report shows.
>
> Six further blockers stand and are not restated here: the dry-run/commit TOCTOU
> gap, `route` being a JSON string unconnected to the SQL actually run, `is_void`
> missing from the template's column list so class 4 is unimplementable, the
> owner who makes the correction also being able to rewrite the chain that is
> supposed to be the evidence, and classes 6 and 7 being one-line instructions
> for changes that need a procedure each.
>
> **What survives and is worth keeping:** route A, `ON_ERROR_STOP`, the single
> transaction, the before-image read inside it, deriving the coordinate from the
> row being superseded, the exactly-one-component guard, never `UPDATE`/`DELETE`
> on `fact_value`, and the verified fact that an owner-inserted `audit_log` row is
> chained by the trigger.
>
> **Where a wrong signed figure actually goes:** a new version. `0009`'s own
> comment says so — *"A revision of something already approved is a VISIBLE new
> version"* — and the schema carries `supersedes_id` for it. The application
> **never writes that column** (read in nine places, written in none) and
> `commit.service.ts:145` refuses `APPROVED → DRAFT`. That gap is the real
> blocker, and backdating was a way around it rather than a solution to it.

The procedure for changing data by hand in the database, and the record that
change has to leave. Written 2026-09-02, B2.6 Part 1.

**Status: awaiting founder approval of §5, the change classes.** Everything else
is derived from the schema and needs no decision.

## 1. When this applies

The founder decided on 2026-09-01 that fixing an approved submission is a manual
database procedure, not a product feature. In practice a request arrives like
this: **the founder describes the problem, the CTO performs the change, and what
the founder needs is a record complete enough to answer a question about it
months later.**

The founder's ruling, 2026-09-02, and it is the frame for everything below:

> Freeze-on-approve is correct for users. An administrator may change anything,
> on condition there is a protocol and a log that can be traced back.

This runbook is that protocol.

**It does not apply** to anything the product can do. If a unit can fix its own
figure by editing a draft, that is not an intervention — send them to the screen.
The cheapest correction is always the one nobody has to record.

## 2. The five rules that do not bend

1. **One transaction.** The before-image, the change, and the `audit_log` row
   commit together or not at all. There is no state of the world in which the
   change exists and its record does not.
2. **The before-image is read inside that transaction.** A value copied from an
   earlier query is a statement, not evidence.
3. **Dry run first.** The whole transaction runs once ending in `ROLLBACK`, and
   the founder sees the before and after that produced. Only then does it run
   again ending in `COMMIT`.
4. **The founder confirms the exact SQL.** A change to signed financial data is
   irreversible in the sense that matters — someone has already relied on the old
   number. Description → SQL → founder says go → execute. Never description →
   execute.
5. **`audit_log` is the only evidence.** See §4: neither retroactive route leaves
   a trace in the data itself. If the audit row is missing or wrong, the change
   is untraceable, whatever anyone remembers.

## 3. Credential and connection

Run as the **owner** (`tide`), not the runtime credential. `tide_runtime` is a
member of `tide_app`, and `tide_app` is revoked `UPDATE`/`DELETE`/`TRUNCATE` on
`fact_value` and `audit_log` (`0008_roles_and_grants.sql:41,47`) and on
`approval`, `submission_event` and `derivation_snapshot`
(`0024_append_only_approval_records.sql:23-25`). Those revocations are the
product's safety rails and they stay on; the owner is the deliberate exception,
used under this procedure and no other way.

Local demo database:

```bash
docker compose exec -T postgres psql -U tide -d tide -v ON_ERROR_STOP=1
```

`ON_ERROR_STOP=1` is not optional. Without it a failed statement is skipped and
`COMMIT` still runs, which is exactly how a half-applied correction happens.

## 4. How a correction actually reaches a figure

`derivation_snapshot` does **not** store a copy of the numbers. It stores a
`fact_watermark` (`0003_fact_store.sql:124`), and the resolver filters
`fv.valid_from <= es.fact_watermark` (`binding.repository.ts:576`, `:671`). An
approved figure is *recomputed* from the facts that existed at that instant.

`fact_value.valid_from` defaults to `now()` (`0003_fact_store.sql:39`) and is a
writable column. That gives three routes, and they differ exactly where it
matters.

| Route | What you do | Approved report | Cell provenance panel | Trace left in the data |
|---|---|---|---|---|
| **A** | New fact row, `valid_from` left to default | **Unchanged** | Does not show it — cell history is watermark-bound (`submission.repository.ts:889-891`) | A new row in an append-only table. Clean |
| **B** | `UPDATE derivation_snapshot` to move the watermark | Restated | Shows nothing | **None.** The table keeps no history, so the old watermark is gone permanently |
| **C** | New fact row with `valid_from` set below the watermark | Restated | **Shows it**, with `created_by` and `reason` | A new row — but `fact_value` has no physical insert time separate from `valid_from`, so a backdated row is indistinguishable from a historical one |

**Route A is the default and it is what freeze-on-approve means mechanically.**
Nobody has to remember a rule: a fact inserted today is simply after the
watermark.

**Route B is not used.** It erases the only record of what a submission was
approved against, and `0024` revoked exactly that privilege from the application
for exactly that reason. Using the owner to do what a migration just forbade sets
the precedent that the migration is advisory. If a case appears that genuinely
needs it, stop and put it to the founder as its own decision.

**Route C is the retroactive route**, used only when the signed figure itself
must be restated — a number that already left the building wrong. It requires the
founder's approval **per instance**, not a standing approval.

Both B and C are invisible in the data. That is not a flaw to be fixed here; it
is the reason rule 5 exists and the reason the chain verifier (B2.6 Part 2) is
part of this work rather than an extra.

## 5. Change classes — **the part that needs founder approval**

| # | The request sounds like | Mechanism | Route |
|---|---|---|---|
| 1 | "This number is wrong" — submission not yet approved | None. The unit edits the draft | **Not an intervention** |
| 2 | "This number is wrong, it is already approved, fix it from now on" | New `fact_value` row at the same coordinate | **A** |
| 3 | "This number is wrong and the signed report has to show the right one" | New `fact_value` row, `valid_from` below the watermark | **C** — founder approves this instance |
| 4 | "This component should not be there at all" | Superseding row with `is_void = TRUE` — `fact_cell` filters `is_void = FALSE` | **A** or **C** by the same test as 2 vs 3 |
| 5 | "The wrong person is recorded as approver" | `approval` is append-only for the app; the owner could `UPDATE` it. **Recommendation: do not.** Insert an `audit_log` entry stating the correction and leave the row | **Record only** |
| 6 | "This submission is stuck in a state it should not be in" | `UPDATE submission` state plus a `submission_event` row, both inside the transaction | **State fix** |
| 7 | "Reference data is wrong" — currency, fx rate, calendar | Ordinary `UPDATE`; use an admin screen if one exists | **A**-shaped, still logged |

Two things the founder should weigh in on:

- **Class 3's bar.** "The signed report has to show the right one" should mean the
  wrong number reached someone outside TIDE. If it only reached a screen, class 2
  is enough and costs nothing.
- **Class 5.** The recommendation is to leave a wrong approver row standing and
  record the truth beside it, because `approval` is the record of who signed and
  overwriting it destroys the thing being questioned. The alternative — correct
  the row and log it — is defensible; it is the founder's call.

## 6. The transaction template

Fill the `\set` values, run it once with `ROLLBACK`, show the founder, then run
it with `COMMIT`. Nothing else changes between the two runs.

```sql
\set ON_ERROR_STOP on

-- The coordinate being corrected. All nine columns of the live-row key have to
-- be pinned, not just the indicator: one coordinate routinely holds several
-- components and rewriting all of them is the single easiest way to turn a
-- correction into a corruption. psql substitutes an unset variable as its own
-- name, which fails on a cast — but check them rather than relying on that.
\set tenant        '00000000-0000-0000-0000-000000000000'
\set entity        '00000000-0000-0000-0000-000000000000'
\set period        '00000000-0000-0000-0000-000000000000'
\set indicator     '00000000-0000-0000-0000-000000000000'
\set scenario      '00000000-0000-0000-0000-000000000000'
\set dim_tuple     '00000000-0000-0000-0000-000000000000'
\set source_type   'INPUT'
\set component_key ''
\set currency      'VND'
\set new_value     '0'

\set submission    '00000000-0000-0000-0000-000000000000'
\set route         'A'
\set requested_by  'brian.nguyen@thegeng.com'
\set requested_at  '2026-09-02T09:00:00+07:00'
\set request       'the founder request, verbatim, in his own words'
\set reason        'why this change is correct'

BEGIN;

-- 1. Before-image of the WHOLE cell, read here and nowhere else. The record
--    shows every component, because the cell's value is their sum.
CREATE TEMP TABLE before_image ON COMMIT DROP AS
SELECT * FROM fact_current
 WHERE tenant_id    = :'tenant'::uuid
   AND entity_id    = :'entity'::uuid
   AND period_id    = :'period'::uuid
   AND indicator_id = :'indicator'::uuid
   AND scenario_id  = :'scenario'::uuid
   AND dim_tuple_id = :'dim_tuple'::uuid;

-- 2. The one component being changed.
CREATE TEMP TABLE target_row ON COMMIT DROP AS
SELECT * FROM before_image
 WHERE source_type   = :'source_type'
   AND component_key = :'component_key'
   AND currency_code = :'currency';

-- 3. Refuse to continue unless that is exactly one row. fact_current's key
--    makes two impossible, so what this really catches is ZERO: a mistyped
--    source_type, component_key or currency inserts nothing, and step 6 then
--    writes an audit record of a correction that did not happen.
DO $$
DECLARE matched integer;
BEGIN
  SELECT count(*) INTO matched FROM target_row;
  IF matched <> 1 THEN
    RAISE EXCEPTION
      'target_row matched % rows, expected exactly 1 — check source_type, component_key and currency', matched;
  END IF;
END $$;

-- 4. The change. The coordinate is copied from the row being superseded, never
--    retyped, so it cannot drift from the live-row key.
INSERT INTO fact_value (
  tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  fiscal_year, source_type, component_key, value_num, currency_code,
  created_by, reason
  -- , valid_from   -- route C only, and strictly below the watermark
)
SELECT tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
       fiscal_year, source_type, component_key,
       :'new_value'::numeric, currency_code,
       'ops:cto', :'reason'
  FROM target_row;

-- 5. After-image, from the same view the product reads.
CREATE TEMP TABLE after_image ON COMMIT DROP AS
SELECT * FROM fact_current
 WHERE tenant_id    = :'tenant'::uuid
   AND entity_id    = :'entity'::uuid
   AND period_id    = :'period'::uuid
   AND indicator_id = :'indicator'::uuid
   AND scenario_id  = :'scenario'::uuid
   AND dim_tuple_id = :'dim_tuple'::uuid;

-- 6. The record. The BEFORE INSERT trigger chains this row exactly as it
--    chains one the API writes, including when the owner inserts it.
INSERT INTO audit_log (tenant_id, actor, action, object_type, object_id, payload)
VALUES (
  :'tenant'::uuid,
  'ops:cto',
  'MANUAL_CORRECTION',
  'submission',
  :'submission',
  jsonb_build_object(
    'route',            :'route',
    'requested_by',     :'requested_by',
    'requested_at',     :'requested_at',
    'request_verbatim', :'request',
    'reason',           :'reason',
    'executed_by',      'ops:cto',
    'before', (SELECT coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) FROM before_image b),
    'after',  (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM after_image a)
  )
);

-- 7. What the founder is shown: the cell total before and after, not only rows.
SELECT 'before' AS phase, currency_code, sum(value_num) AS cell_total, count(*) AS components
  FROM before_image WHERE is_void = FALSE GROUP BY currency_code
UNION ALL
SELECT 'after', currency_code, sum(value_num), count(*)
  FROM after_image WHERE is_void = FALSE GROUP BY currency_code;

ROLLBACK;   -- dry run. Change to COMMIT only after the founder has seen this.
```

`action` is `MANUAL_CORRECTION` and `actor` is `ops:cto`. Both are new vocabulary
in a free-text column; keep them exactly as written so the audit can be filtered
on them.

## 7. Traps, each of which has already cost this project a round somewhere

- **`fact_cell` sums live components.** The live-row key is nine columns —
  `tenant_id, entity_id, period_id, indicator_id, scenario_id, dim_tuple_id,
  source_type, component_key, currency_code` (`0017_currency_coordinate.sql:9-12`).
  Get one wrong and the correction does not replace the figure, it **doubles**
  it. Deriving the new row from the before-image, as the template does, is what
  prevents this — do not retype the coordinate by hand.
- **`valid_from` ties break on `fact_id`,** which is a random UUID
  (`0017:16-17`). A corrective row must be strictly later than the row it
  supersedes, never equal to it, or which one wins is chance.
- **`fiscal_year` is part of the primary key and the partition.** A wrong value
  writes into the wrong partition and the row is not found where it is looked for.
- **Never `UPDATE` or `DELETE` `fact_value`.** Rule #1. A correction is a new row;
  a removal is a superseding row with `is_void = TRUE`.
- **A second connection is not a second opinion.** Read the before-image in the
  same transaction that writes, or it proves nothing.
- **Do not run this against anything but the intended database.** Check
  `SELECT current_database(), current_user;` before `BEGIN`.

## 8. What was verified by running it

The template is not a sketch. On 2026-09-02 it was run against a migrated and
seeded local database, as the owner, and these are the results — not a reading of
the code.

- **The multi-component trap is real and the first draft of this template fell
  into it.** The demo coordinate `entity 0101 / period 0322 / indicator 0505`
  holds **two** components, `DERIVED/closing-balance` and
  `ADJUSTMENT/late-closing-adjustment`. A version narrowed only by `indicator_id`
  reported `INSERT 0 2` and took the cell from 4,111,000,000 to 8,400,000,000 —
  it corrupted the cell rather than correcting it. That is why steps 2 and 3
  exist.
- **The guarded template does the right thing.** `INSERT 0 1`, cell total
  4,111,000,000 → 4,211,000,000, component count 2 both sides: the adjustment
  survived untouched and only `closing-balance` moved.
- **The guard fires.** A `component_key` matching nothing aborts with
  `target_row matched 0 rows, expected exactly 1`, and `ON_ERROR_STOP=1` stops
  the script before it can reach the audit insert.
- **An owner-inserted `audit_log` row is chained exactly like one the API
  writes.** Connected as `tide`, a hand-written `INSERT` produced a row whose
  `prev_hash` equals the previous row's `entry_hash`, and whose `entry_hash`
  recomputes from the trigger's own formula. Both checks returned true. This is
  the claim the whole runbook rests on, and it is now measured rather than read.

The formula that recomputed is the one the B2.6 Part 2 verifier must implement:

```
entry_hash = sha256(prev_hash |'|' tenant_id |'|' at |'|' actor |'|' action
                    |'|' object_type |'|' object_id |'|' payload_hash)
payload_hash = sha256(payload::text)
```

Everything above ran inside a transaction ending in `ROLLBACK`; nothing was
committed to the database.

## 9. What this procedure does not do

- It does not make the change **detectable from the data**. For routes B and C
  nothing in the tables reveals it; `audit_log` is the whole record.
- It does not **verify** that `audit_log` is intact. Nothing in the repository
  does yet: no tool reads `entry_hash`, and `audit_anchor` — created in `0007`
  precisely so verification need not replay from row 1 — has never had a row
  written. That is B2.6 Part 2, and until it exists this runbook produces a
  record that is chained but unchecked.
- It does not decide whether a retroactively corrected submission needs
  **re-approval**. There is no product path for it today
  (`commit.service.ts:145` refuses `APPROVED → DRAFT` and nothing writes
  `supersedes_id`). Open for the pilot to answer.

## 10. Who does what

| | |
|---|---|
| Receives the request, decides it is worth doing | Founder |
| Writes the SQL, runs the dry run, presents before and after | CTO |
| Approves the exact SQL, and class 3 per instance | Founder |
| Executes with `COMMIT` | CTO |
| Notifies the affected unit when a signed figure changed | Founder |

There is no on-call rota to write. With one founder and one CTO the rota is those
two people, and the honest statement is that a correction happens when both are
available — which is also the right constraint for a change to signed data.
