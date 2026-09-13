```text
M4B_R2_OUTCOME=PASS
M4B_R2_LINT=PASS
M4B_R2_TYPECHECK=PASS
M4B_R2_DB_SUITE=6 files / 114 tests
M4B_R2_API_SUITE=86 files / 443 tests
M4B_R2_WEB_SUITE=21 files / 130 tests
M4B_R2_MIGRATION_CHECK=PASS
M4B_R2_STATEMENTS_1_ROW=12
M4B_R2_STATEMENTS_100_ROWS=12
M4B_R2_RED_LEVEL_DIMENSION_TENANT=level_1 foreign approved=true stored foreign; level_1 local approved=true; level_2 foreign approved=true stored foreign; level_2 local approved=true; level_3 foreign approved=true stored foreign; level_3 local approved=true
M4B_R2_RED_EXACT_VALUES=FAIL — swapped detail/target: expected First objective detail but received First target, and expected First target but received First objective detail
M4B_R2_RED_LEVEL_FIELD_PAIRING=FAIL — swapped level assignments: expected level_1 b101/level_2 b102 but received level_1 b102/level_2 b101
M4B_R2_RED_CONCURRENT_INTERN_OBSERVABLE=M4B_CONCURRENT_INTERN_WAIT=YES; contender rejected code=23505 after the holder committed
M4B_R2_DEMO_UP_FIRST=PASS
M4B_R2_DEMO_UP_SECOND=PASS
M4B_R2_DEMO_RESET_FIRST=PASS
M4B_R2_DEMO_RESET_SECOND=PASS
M4B_R2_UNPUSHED=34
```

# M4b R2 — correction report

## Outcome

M4b R2 is **PASS**. The four review findings were closed without changing the
D43 tuple format, the projection advisory-lock scope, D71 append-by-key or
revision refusal, the seed/workbook/i18n, or the schema. No migration was
added.

The final implementation branch is `feature/m4b-objective-projection`, based on
the review handback `a4dde00`. The implementation's final code/test commit is
`df3d399`; this report was committed afterwards. At the implementing agent's
handback, the branch was 34 commits ahead of `origin/main`.

## Changes

1. `projectObjectiveRegister` now resolves each configured MEMBER field's
   dimension through a tenant-scoped `LEFT JOIN` in its existing metadata
   statement. A foreign dimension produces a null downstream dimension id and
   `MATERIALISE_FAILED` before any projection write. The statement budget stays
   12 for one row and 12 for 100 distinct rows.
2. The projection integration witness now builds expected records, typed values,
   member ids, tuple pairs, arity, and D43 signatures from committed input
   literals and independent `(tenant_id, dimension_id, code)` reads. It checks
   the positional level-1/level-2 assignment and all typed value columns.
3. The concurrent tuple fixture collects both outcomes with `allSettled`, logs
   the observed wait before outcome assertions, and releases the holder in a
   `finally` block. A broken contender therefore cannot skip the wait witness.
4. Both demo reset paths remove only the fixed objective-register `v1` and `v2`
   workbook/authored objects, retaining the existing narrow cleanup boundary.

The implementation relies on rule #2 (tenant scope on every repository read),
rule #6 (approved data and projection rows are immutable), D43 (interned tuple
identity), D71 (append-by-key and no register revision), and the project fixture
rules requiring distinguishable decoys and watched-red controls.

## Baseline reviewer red

Before the source change, the preserved reviewer regression approved all three
foreign field-dimension cases and wrote a member under the foreign dimension.
The original level-1 output was:

```text
M4B_REVIEW_FOREIGN_LEVEL {"outcome":{"approved":true},"stored":[{"member_id":"b60ce0d8-21a9-4d03-ae18-94ade63869b0","dimension_tenant":"c62088c6-981d-425e-bf2b-660dbe5ddba2"}]}
```

After the fix, the reviewer regression is six tests: each of `level_1`,
`level_2`, and `level_3` has a foreign rejection and a local positive control.
Every foreign case returned `MATERIALISE_FAILED`, left the exact projection,
submission, event, approval, fact, and snapshot rows unchanged, and referenced
no planted member.

## Watched-red evidence

### Tenant boundary: all three MEMBER dimensions

The exact mutation removed only `field_dimension.tenant_id = tenant_id` from
the existing metadata join. The foreign arms went red and the local controls
stayed green:

```text
M4B_R2_REVIEW_LEVEL_DIMENSION {"fieldId":"00000000-0000-4000-8000-000000000773","foreign":true,"outcome":{"approved":true},"stored":[{"member_id":"270fa09f-af44-4ebe-a4c8-ab1ae24f96ec","dimension_tenant":"24913d91-585f-4c2f-8456-083958293a69"}]}
M4B_R2_REVIEW_LEVEL_DIMENSION {"fieldId":"00000000-0000-4000-8000-000000000773","foreign":false,"outcome":{"approved":true},"stored":[{"member_id":"330da887-e109-46c6-b4d6-97bc2104dfcc","dimension_tenant":"00000000-0000-4000-8000-000000000001"}]}
M4B_R2_REVIEW_LEVEL_DIMENSION {"fieldId":"00000000-0000-4000-8000-000000000774","foreign":true,"outcome":{"approved":true},"stored":[{"member_id":"c3e9d372-b6b6-4276-8be0-fb58c9016ff3","dimension_tenant":"54c46156-048a-496c-8be0-38fd03cf10f3"}]}
M4B_R2_REVIEW_LEVEL_DIMENSION {"fieldId":"00000000-0000-4000-8000-000000000774","foreign":false,"outcome":{"approved":true},"stored":[{"member_id":"16941f40-f2a9-41c7-900c-9858b1c1ce5a","dimension_tenant":"00000000-0000-4000-8000-000000000001"}]}
M4B_R2_REVIEW_LEVEL_DIMENSION {"fieldId":"00000000-0000-4000-8000-000000000775","foreign":true,"outcome":{"approved":true},"stored":[{"member_id":"6e28c4aa-487a-4e2f-a6a2-81fff2ee12d4","dimension_tenant":"eb766b36-7220-4146-8f07-75c30024ba66"}]}
M4B_R2_REVIEW_LEVEL_DIMENSION {"fieldId":"00000000-0000-4000-8000-000000000775","foreign":false,"outcome":{"approved":true},"stored":[{"member_id":"c7efdd32-ab48-4fef-9671-19ec6b93ebf4","dimension_tenant":"00000000-0000-4000-8000-000000000001"}]}

Test summary after the mutation: 3 failed, 3 passed; each failure was
`expected true to be false` at the foreign assertion. The predicate was then
restored and all six cases passed.
```

### Exact values and positional level pairing

The detail/target swap was applied in the product `record_value` construction
and the exact witness failed:

```text
FAIL ... projects exactly the three filled band rows with tenant-scoped tuples and values
AssertionError: expected [ Array(8) ] to deeply equal [ Array(8) ]
Expected detail value_text: First objective detail
Received detail value_text: First target
Expected target_text value_text: First target
Received target_text value_text: First objective detail
```

The complete level-1/level-2 assignment swap also failed the same exact witness:

```text
FAIL ... projects exactly the three filled band rows with tenant-scoped tuples and values
Expected level_1 value_member: 00000000-0000-4000-8000-00000000b101
Received level_1 value_member: 00000000-0000-4000-8000-00000000b102
Expected level_2 value_member: 00000000-0000-4000-8000-00000000b102
Received level_2 value_member: 00000000-0000-4000-8000-00000000b101
```

Both mutations were restored. The final projection test passed all 10 tests and
also emitted `M4B_STATEMENTS_1_ROW=12` and `M4B_STATEMENTS_100_ROWS=12`.

### Concurrent interning

The tuple `ON CONFLICT (tenant_id, signature) DO NOTHING` clause was removed
once. The holder was observed first, the contender visibly waited, and the
holder was released in `finally`:

```text
M4B_CONCURRENT_INTERN_WAIT=YES
M4B_R2_CONCURRENT_INTERN_RESULT={"holder":"fulfilled","contender":{"status":"rejected","code":"23505","message":"error: duplicate key value violates unique constraint \"dim_tuple_tenant_id_signature_key\""}}
FAIL ... makes a contender wait on the holder and returns one shared tuple
expected 'rejected' to be 'fulfilled'
```

The clause was restored. The final tuple suite passed 4/4 and emitted:

```text
M4B_CONCURRENT_INTERN_WAIT=YES
M4B_R2_CONCURRENT_INTERN_RESULT={"holder":"fulfilled","contender":{"status":"fulfilled"}}
```

### Demo reset repeatability

With the v2 cleanup entries deliberately absent, the first `demo-up.sh` run
finished `TIDE DEMO READY`; the immediate second run produced the reviewer's
failure:

```text
TIDE DEMO READY
{"event":"demo_publish_failed","message":"WorkbookFileStoreError: Workbook file already exists: seed-authored-objective-register-v2"}
TIDE demo-up: FAIL — demo template publish thất bại
```

After restoring both v2 entries, two consecutive real `POSTGRES_HOST_PORT=15432
./tools/demo-up.sh` runs each printed `demo-preflight: PASS` for Node,
issuance, Keycloak, API, and web, followed by `TIDE DEMO READY`. Two consecutive
real `demo-reset.sh` runs against the guarded filesystem store each emitted
`{"event":"demo_reset_complete", ... "issued":25, "skipped":0}`.

## Rulings

- `Ruling: validate the configured MEMBER dimension in the existing metadata statement — the brief requires 12/12 and level members never enter the objective/measure interner — if a future collection uses a tenant-invalid dimension, it fails as configuration rather than silently writing a cross-tenant member.`
- `Ruling: parameterize one fresh database per level arm and retain one local positive control beside each foreign decoy — this proves the level_1, level_2, and level_3 arms independently and prevents an unconditional refusal from passing — the cost is roughly three times the reviewer fixture runtime.`
- `Ruling: resolve expected projection members by tenant, dimension, and code after approval, while keeping the expected field assignments authored from ROWS — the tuple contents and values must not be derived from the stored output — if seed ids change, the independent lookup keeps the assertion meaningful.`
- `Ruling: keep the consolidated non-event and statement-budget tests at the repository operation, as in handback one — they isolate the operation's no-op and round-trip count, while the final-approval test proves service wiring — if a future consolidation assembly projects registers, that path needs its own fixture.`
- `Ruling: add only the fixed objective-register v2 workbook and authored ids to both reset lists — the v1 ids remain for older machines and arbitrary author files remain untouched — if another fixed demo object changes ids, it needs a separate correction.`
- `Ruling: use the worktree's filesystem store for the two demo-reset runs and stop only this worktree's Compose API/web before dropping its local schema — this exercises the actual guarded reset path without touching ptsc-postgres or Supabase — the cost is that the worktree stack must be rebuilt by a later demo run.`

## Verification and cleanup

- Node was `v22.18.0` in every suite, script, and cleanup shell.
- PostgreSQL was the worktree service on `127.0.0.1:15432`. `ptsc-postgres` on
  5432 was never stopped or removed.
- The pre-disposal pg-boss query returned `(0 rows)`.
- `tools/agent/dispose.sh` removed only Compose project
  `tide-m4b-objective-projection`, its volumes, and its built images; it removed
  0 untagged images and found no stray processes.
- The explicit no-pipe `tools/agent/stray-processes.sh "$PWD"` check also found
  no stray processes.
- The post-disposal inventory showed `ptsc-postgres`, the pre-existing
  `supabase_*` containers, and an unrelated `ptsc-chat-data` Compose project;
  none was created or removed by this round.

## what you could not do

- No browser/UAT or delivery-cluster walk was run; R2 explicitly scopes the
  correction to API data access, integration fixtures, and the two demo reset
  scripts.
- `founder docs/UAT.md` and `founder docs/REPORT-M4B.md` were intentionally left
  unchanged; the reviewer owns UAT and the prior report is immutable for this
  correction round.
