# M7a handback — Q1/Q2 objective-result migration: reader, classifier, reconciliation

## Outcome

`apps/api/src/objective-migration/` turns the client workbook into a
normalized, classified dataset plus the reconciliation report §8.1 makes
mandatory. Pure TypeScript, no database, no write path, no dependency
change. Run against the real workbook, every number in the brief's
acceptance table matches exactly — no disagreement to report.

Rules relied on: BRIEF-M7a.md rules 1–10 and §8.1 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md` (verified consistent with
each other; no contradiction found). `AGENTS.md` Never-do (no real name
under `apps/` or `packages/`) and Ask-first (the acceptance table's first
five rows, any DB read/write) governed scope throughout.

Planning SHA: `b299b650d655176560e4427eb4af04dd06ffc763` (`b299b65`,
matches the prompt). Implementation commit: `8c188ab` on
`feature/m7a-objective-migration`. This report is a second commit on the
same branch.

## Source changes

- `apps/api/src/objective-migration/types.ts` — `SourceMap`, `RegisterRow`,
  `DatasetResultRow`, `Dataset` (no zod — `apps/api` has none, and adding
  one is Ask first).
- `reader.ts` — workbook + source map → typed register/result rows with
  1-based source row numbers. Rule 1 filtering (non-empty `code` cell,
  trimmed) for both sheets.
- `normalize.ts` — date normalization (Excel serial via
  `XLSX.SSF.parse_date_code`, or `dd/mm/yyyy` text; anything else or
  outside the quarter's three month-end dates is a kept, flagged anomaly)
  and status normalization (trimmed/NFC/case-insensitive against
  `objectiveStatusCodes` from `@tide/shared`; no match keeps raw text and
  `status: null`).
- `classifier.ts` — pure functions implementing rules 2–10: block
  computation (rule 3), unit derivation from the code's middle token
  (rule 2, never `ownerUnit`), per-(unit, quarter) share (rule 5),
  RESUBMISSION/MULTI_MEASURE classification at the 50%/≥ threshold
  (rule 6), keep/drop (rules 7–8), and rule 9 measure-index numbering
  (applied to every kept block, not only MULTI_MEASURE — including the
  brief's own 31-row irregular-block example).
- `out-dir-guard.ts` — refuses an out-dir that resolves inside the repo,
  comparing real paths so `..` segments and symlinks cannot slip through.
- `report-labels.ts` / `report.ts` — Vietnamese `reconciliation.md`
  (ATCL's report; output, not a handoff document, so
  `brief-language-check` and D29 do not apply), labels as constants in
  one module.
- `migrate.ts` — orchestrates reader → classifier → report; register
  cross-check; `assertAccountingBalances` refuses to write when
  `kept + dropped != input` for any quarter.
- `apps/api/src/plan-objective-migration.ts` +
  `"plan:objective-migration": "tsx src/plan-objective-migration.ts"`,
  following `load-opening-balances.ts`: usage error on missing args, JSON
  event lines to stdout/stderr, non-zero exit on failure. Uses
  `__dirname`, not `import.meta.url` — `apps/api`'s `package.json` is
  `"type": "commonjs"`, and `import.meta.url` is ESM-only.
- 8 test files, 54 tests, all over synthetic workbooks with neutral
  tokens, written as real `.xlsx` files via `XLSX.writeFile` /
  `XLSX.readFile` (not in-memory stand-ins), in
  `apps/api/test/objective-migration.*.test.ts` — see "Where the tests
  live" ruling below.

## The real file

Read in place only, never copied:
`/Users/zik/Downloads/[HDP26] Tài liệu hướng dẫn và Biểu mẫu nhập liệu_Báo cáo Mục tiêu.xlsx`.
sha256 confirmed against the brief before use:
`c228f1ee56beac98c43a1328c6419b94e31710811de97948b6cb14d1993d5ed8`.

Run:

```
pnpm -F api plan:objective-migration \
  "/Users/zik/Downloads/[HDP26] Tài liệu hướng dẫn và Biểu mẫu nhập liệu_Báo cáo Mục tiêu.xlsx" \
  <source-map.json> \
  /private/tmp/.../scratchpad/m7a/output
```

Output (outside the repo, per the brief — the report names real units and
codes on purpose):

```json
{"event":"objective_migration_plan_complete","quarters":[
  {"quarter":"2026-Q1","input":1335,"kept":1196,"dropped":139},
  {"quarter":"2026-Q2","input":1425,"kept":1224,"dropped":201}]}
```

## Acceptance table — expected vs actual

| | Q1 expected | Q1 actual | Q2 expected | Q2 actual |
|---|---|---|---|---|
| result rows | 1,335 | **1,335** | 1,425 | **1,425** |
| distinct codes | 493 | **493** | 442 | **442** |
| multi-block codes | 47 | **47** | 60 | **60** |
| affected rows | 278 | **278** | 414 | **414** |
| units `RESUBMISSION`, share | 2 (22/28, 22/34) | **2 (PVSB 22/28, GS 22/34)** | 1 (55/55) | **1 (POS 55/55)** |
| units `MULTI_MEASURE`, share | 1/29, 1/32, 1/34 | **SUPPLYBASE 1/29, TCKT 1/32, QUANGNGAI 1/34** | 2/36, 2/36, 1/30 | **MC 2/36, THANHHOA 2/36, PETROHOTEL 1/30** |
| dropped rows | 139 | **139** | 201 | **201** |
| kept rows | 1,196 | **1,196** | 1,224 | **1,224** |
| measure series (sum of measure counts) | 512 | **512** | 456 | **456** |
| codes with more than one measure | 10 | **10** | 12 | **12** |
| codes absent from register | 1 | **1 (NB-NCPT-10)** | 0 | **0** |

Register: expected 811 rows, 811 distinct codes — actual **811 rows, 811
distinct codes**.

No disagreement. The unit names (PVSB, GS, SUPPLYBASE, TCKT, QUANGNGAI,
POS, MC, THANHHOA, PETROHOTEL) and the register-missing code (NB-NCPT-10)
are real and appear here because this file is `founder docs/`, which may
name real artefacts; none of them appear under `apps/` or `packages/` —
see the self-caught finding below.

Cross-checked two ways: the CLI's own stdout event (input/kept/dropped),
and a direct call to `planObjectiveMigration` printing
`distinctCodes`/`multiBlockCodes`/`affectedRows`/`unitShares` from the
`QuarterClassification` the classifier actually returns — not a second,
independent implementation, but the same function the CLI calls, run a
second way to catch a mistake in how I read the CLI's own output rather
than a mistake in the classifier itself.

## Rulings

`Ruling: <decision> — <reason> — <cost if wrong>`

1. **Ruling (classifier.ts, "Ruling M7a-1"): a multi-block code whose unit
   cannot be derived (rule 2, a malformed code) falls back to
   `MULTI_MEASURE`, keeping every block** — rule 6's threshold is defined
   over a (unit, quarter) share, and a code with no unit has none to look
   up — cost if wrong: ATCL reclassifies that one code by hand in M7b; no
   row is lost either way. Never fires on the real file — every code
   there has exactly three tokens (confirmed: 0 malformed codes in both
   quarters) — and exists only so a future file with a malformed code
   fails safe instead of throwing.
2. **Ruling: tests live in `apps/api/test/objective-migration.*.test.ts`,
   not co-located under `src/`** — the deliverable line names
   `apps/api/src/objective-migration/` for the reader/classifier/report
   and lists tests separately; the existing codebase has zero test files
   under `src/` and ~100 under `test/`, all following the
   `<domain>.<aspect>.test.ts` naming this uses — cost if wrong: a
   trivial file move.
3. **Ruling: register rows are filtered by the same "non-empty code cell
   after trim" rule the brief states for result rows (rule 1)**, even
   though rule 1 names result sheets specifically — the register's
   declared range can carry trailing formatting past the real data, and
   the brief's own parenthetical ("there are no rows with a blank code
   and other content in either sheet") reads as a fact about the whole
   workbook — cost if wrong: a register row with a blank code but real
   content would be silently skipped; the real file has 811 rows for 811
   distinct codes with no such row.
4. **Ruling: a dropped row's `replacedByRow` is the kept block's FIRST
   row's source row**, not its last or a range — the brief asks for "the
   source row of the block that replaced it," singular, and the first row
   is where that block starts in sheet order — cost if wrong: ATCL wants
   the last row instead; a one-line change in `classifier.ts`.
5. **Ruling: rulings 9 and 10 are stated once, globally, at the end of
   `reconciliation.md`, not duplicated per quarter** — they are
   methodology, not quarter-specific data, and duplicating identical
   prose under each quarter heading would read as ATCL needing to compare
   them for a difference that is never there — cost if wrong: trivial to
   move under each quarter heading instead.
6. **Ruling: an unparseable date's rule-9 ordinal-tracking key is a
   raw-text sentinel (`__unparsed__:${raw}`), distinct from every
   valid ISO date and from other anomalies with different raw text** —
   rule 9 needs an equality notion for every row in a block, including
   anomalous ones, or measure indexing has nothing to compare against —
   cost if wrong: two anomalous rows that should have counted as repeats
   of "the same missing date" get different measure indices instead;
   never triggers on the real file (0 date anomalies in both quarters).
7. **Ruling: register cross-check matches codes by exact trimmed string,
   not case-insensitively** (unlike status matching, which the brief
   explicitly makes case-insensitive) — objective and unit codes are
   structured identifiers with a fixed uppercase convention, confirmed by
   inspecting the real file, unlike free-text status values — cost if
   wrong: a code differing only by case would be wrongly flagged absent;
   the real file has zero such cases (the one absent code, NB-NCPT-10, is
   absent in any casing).

## Watched-red — ten breaks, one per fixture family

Each: broken on purpose in the actual source, the fixture(s) it is meant
to reject confirmed red, then restored and reconfirmed green (full
`pnpm -F api exec vitest run test/objective-migration` back to 54/54
after every restore).

| # | Break | Fixture(s) that went red | What stayed green (control) |
|---|---|---|---|
| 1 | `share >= 0.5` -> `share > 0.5` | "share of exactly 1/2 classifies RESUBMISSION" | the 1/3 and row-weighted fixtures |
| 2 | Unit share computed as rows-in-multi-block-codes / total rows, not codes / codes | "share is computed over distinct codes, not rows" (10/17≈0.59 wrongly read RESUBMISSION) | the 1/2 and 1/3 fixtures |
| 3 | RESUBMISSION kept the **first** block, dropped the rest | "resubmitted code…keeps the SECOND block's status" | — |
| 4 | `computeBlocks` grouped by code identity anywhere in the sheet, ignoring adjacency | "separated by another code forms TWO blocks" (read SINGLE instead of RESUBMISSION) | "adjacent rows…form ONE block" stayed green — proof the break is real, not a fixture that always fails |
| 5 | Unit derived from the `ownerUnit` column (first row) instead of the code's middle token | "the unit comes from the code's middle token…arranged so classification flips" | — |
| 6 | Rule-9 ordinal forced to always `1` ("measure index by block alone") | SINGLE, RESUBMISSION-kept, and the 31-row irregular-block fixtures (3 of 5) | the MULTI_MEASURE-continuation and rule-10 fixtures, which don't depend on within-block repetition |
| 7 | MULTI_MEASURE block offset reset to `0` after every block instead of accumulating | all 5 measure-indexing fixtures | — (this break is coarser than #6; expected) |
| 8 | Silently skipped the first dropped block's rows (`droppedBlocks.slice(1)`) | classifier-level accounting fixture (5 != 6) | the 5 `assertAccountingBalances` unit tests in `migrate.test.ts`, which test the guard directly with fabricated stats and were unaffected (expected — this break is in the classifier, not the guard) |
| 9 | Out-dir guard replaced with `outDir.startsWith(repoRoot)` on the unresolved string | the `..`-reached and symlink fixtures | the "repo root itself" and "nested, non-existent path" fixtures |
| 10 | Status normalization guessed `'Chưa đạt'` and `'0'` -> `'Không đạt'` | both "does not map" fixtures | the ĐẠT-maps-correctly and trimmed-whitespace fixtures |

**Self-caught finding during break #9**: my first `..`-reached fixture
built the path with `path.join(outsideSibling, '..', ...)`, and
`path.join` normalizes `..` away at construction time — so the naive,
broken `startsWith` guard passed that fixture by accident (the string it
received was already resolved). Caught by asking "what wrong answer
would this still accept" of my own fixture per `AGENTS.md`'s "the decoy
must be distinguishable" rule; fixed by building the path with plain
string concatenation so the literal `..` reaches the guard function
un-normalized. Re-ran break #9 after the fix: both fixtures correctly
went red. This is recorded in
`apps/api/test/objective-migration.out-dir-guard.test.ts`.

## Second self-caught finding: real tokens in committed test fixtures

Before finalizing, I grepped every new/changed file for the real unit
tokens named in §8.1 (GS, PVSB, QUANGNGAI, SUPPLYBASE, TCKT, POS, MC,
THANHHOA, PETROHOTEL) and the real register-missing code my own probe of
the workbook had surfaced (NB-NCPT-10). Two hits, both my own fixtures:

- `apps/api/test/objective-migration.classifier.test.ts` used `TC-GS-01`
  as a fixture code — `GS` is a real đầu mối from §8.1's table. Fixed to
  `TC-UNITG-01`.
- `apps/api/test/objective-migration.report.test.ts` used `NB-NCPT-10`
  literally — the actual code the real file is missing from its
  register. Fixed to `NB-UNITX-10`.

Both slipped in because I was cross-referencing the real §8.1 numbers
while writing fixtures and reused a token from memory instead of
inventing one. Neither reached a commit — caught before `git add`, fixed,
and the full 54-test suite re-run green after the fix (see gate results
below). No real name, code, or sheet name is committed under `apps/` or
`packages/` as of this report; I re-ran the grep after the fix and after
the commit to confirm.

## Gate results

- `pnpm lint` (workspace): **green** (5 expected negative-fixture
  messages only, no errors).
- `pnpm typecheck` (workspace, all 6 typed packages): **green**.
- `pnpm -F api test` (full suite, PostgreSQL on `15432`): **100 files /
  539 tests passed**, 265 s. Includes all 8 new
  `objective-migration.*.test.ts` files (54 tests) alongside the
  pre-existing ~92 files, none of which needed touching.
- Real-file run: acceptance table above, zero disagreement.

## Machine state

Started `POSTGRES_HOST_PORT=15432 docker compose up -d postgres` from
this worktree, per the brief; confirmed `healthy` before running
`pnpm -F api test` with
`DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide`.
Did not touch port 5432 or any container this round did not start.

`tools/agent/dispose.sh` output, run from this worktree after the full test suite finished:

```
disposing of compose project tide-m7a-objective-migration
took down compose project tide-m7a-objective-migration (volumes and built images included)
removed 0 untagged image(s)

no stray processes rooted in /Users/zik/TIDE-m7a-objective-migration

disposed. Build cache is not touched here — it is shared across projects
and rebuilding it is slow. Prune it deliberately, not every round:
  docker builder prune --filter until=168h
```

## What I could not do / did not do

- Did not touch `packages/db/`, `apps/api/src/data/`,
  `packages/calc-engine/`, `apps/web/`, or anything database-, tenant-,
  Keycloak-, or template-related — out of scope per the brief, and none
  needed.
- Did not add `zod` or any other dependency.
- Did not attempt M7b (loading the dataset into a database/tenant) — the
  brief marks it out of scope and the founder has already ruled on it
  separately.
- Everything the brief and prompt asked for was completed; no Ask-first
  item was triggered, and no disagreement between the brief and §8.1 was
  found.
