# BRIEF-M7a — Q1/Q2 objective-result migration: reader, classifier, reconciliation

**Version 1.** Implementation round. Target model: **Sonnet 5** (Claude
subagent), effort high.

## Revision

**v1.** Reviewed once by a second model (three faults, all fixed before
handout). Measured against local `main` at `375c443`. The planning commit that
adds this brief and its prompt is necessarily one commit later — record that
SHA as your base; nothing else landed between them.

Read in full: `AGENTS.md`, `MEMORY.md`, `apps/api/AGENTS.md`,
`packages/shared/AGENTS.md`, and §8.1 of
`founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md` (Vietnamese; the rule is
restated in English below, and where the two disagree, stop and report).

## Why this is split

The founder asked for "the Q1/Q2 migration round". It is two rounds:

- **M7a (this one)** turns the client workbook into a normalized, classified
  dataset plus the **reconciliation report** §8.1 makes mandatory. Pure
  TypeScript, no database. Its acceptance is a set of numbers fixed before
  you start.
- **M7b (later)** loads that dataset into a **separate local database and a
  separate tenant** through the product's own path — register, generate,
  issue, patch, submit, approve by a migration actor with the note
  "best guess §8.1". The founder has ruled both of those (2026-09-19). M7b is
  **out of scope here**: do not create a tenant, a migration, a database
  connection, or any write.

§8.1 says: without the reconciliation report, the migration does not run. So
M7a comes first. It also has the only acceptance a worktree can check alone.

## The source, and the rule that it never enters the repo

The workbook is the client's own file:
`/Users/zik/Downloads/[HDP26] Tài liệu hướng dẫn và Biểu mẫu nhập liệu_Báo cáo Mục tiêu.xlsx`,
sha256 `c228f1ee56beac98c43a1328c6419b94e31710811de97948b6cb14d1993d5ed8`.
**Read it in place. Never copy it, or any part of it, into the repo.** No `.xls*`
file is ever committed (`AGENTS.md`, Never do).

**No real name may appear under `apps/` or `packages/`**: no unit code, no
objective code, no sheet name, no header text from that file. That is why the
sheet names, header rows and column letters live in a **source map** outside
the repo, which the CLI takes as an argument. I wrote it for you:
`/private/tmp/claude-501/-Users-zik-TIDE/f860af32-266c-4124-a45e-bc23edd1b4d3/scratchpad/m7a/source-map.json`.
Tests build **synthetic** workbooks in a temp directory with neutral tokens
(`KH-UNITA-01`, `NB-UNITB-02`, …).

Everything the tool writes goes to an output directory that **must be outside
the repository**. The CLI refuses an output directory that resolves to a path
inside the repository root (compare real paths, so that `..` segments and
symlinks cannot slip through). The report names real units and codes, and that
is correct: it is for ATCL, not for git.

## The rule, restated precisely

These definitions reproduce every number in §8.1 exactly. I checked that before
writing them down.

1. **Result row**: a row below the header row of a result sheet whose `code`
   cell is non-empty after trimming. (There are no rows with a blank code and
   other content in either sheet.)
2. **Unit of a code**: the **middle token** of the code split on `-`
   (`NB-UNITB-02` → `UNITB`). **Not** the `ownerUnit` column. That column
   holds the *đầu mối* department and gives different numbers. Every code in
   both sheets has exactly three tokens. A code that does not have three is
   reported, and is not guessed.
3. **Block**: a maximal run of *consecutive* result rows with the same code.
   A code's blocks are its runs in sheet order. The same code twice in a row is
   one block; the same code separated by any other code is two.
4. **Multi-block code**: a code with more than one block in one quarter's
   sheet. **Affected rows** are all rows of all blocks of multi-block codes.
5. **Share** of a (unit, quarter) = multi-block codes ÷ distinct codes, both
   counted over that unit's codes in that quarter's sheet only.
6. **Classification of a multi-block code**: share **≥ 0.5** → `RESUBMISSION`,
   otherwise `MULTI_MEASURE`. Codes with one block are `SINGLE`.
7. **`RESUBMISSION`**: keep the **last** block and drop the earlier ones. Every
   dropped row is listed with its source sheet row number (1-based, as Excel
   shows it).
8. **`MULTI_MEASURE`**: keep every block. Each block contributes measures (see
   rule 9) numbered on from the previous block's.

### Two shapes §8.1 does not name — my rulings, which you implement

Measuring the file found both. These are orchestrator rulings, not open
questions. Report them in the reconciliation report so ATCL can overrule them.

9. **A date repeated inside one block is a second measure, not a
   resubmission.** This applies to **every kept block** — a `SINGLE` code's
   one block, a `RESUBMISSION` code's surviving block, and each
   `MULTI_MEASURE` block — not only to `MULTI_MEASURE` codes; the acceptance
   numbers depend on it (applied to `MULTI_MEASURE` only, Q1 gives 496 series,
   not 512). A 6-row block that reads `Jan, Feb, Mar, Jan, Feb, Mar` is
   two measures over three months. Within a kept block, a row's measure index
   is **the ordinal of its date's occurrence in that block** (first Jan → 1,
   second Jan → 2). The block's measure count is the largest such ordinal. For
   a `MULTI_MEASURE` code, blocks are concatenated in sheet order, so block 2's
   measure 1 becomes the code's measure `(measures of block 1) + 1`. This holds
   even when the two readings disagree: one irregular block has 31 rows, with
   March 11 times and the other months 10 times. It gets 11 measures, and the
   11th has only March.
   *Cost if wrong:* ATCL renames or merges series in M7b. No figure is lost,
   because every row is kept under some measure.
10. **Short blocks are not padded.** Blocks of one or two rows exist (for
    example a code reported only for January). Months with no row stay absent.
    Never invent a row.

### Field normalization

- **Date** must be the last day of one of the quarter's three months (derived
  from the `quarter` code in the source map, e.g. `2026-Q1` → Jan 31, Feb 28,
  Mar 31). Handle both Excel date serials and `dd/mm/yyyy` text. A date outside
  that set, or one that cannot be read, is an **anomaly**: keep the row and
  list it.
- **Status** maps to `objectiveStatusCodes` in
  `packages/shared/src/objective-report.ts` by trimmed, Unicode-NFC,
  case-insensitive equality. Anything else keeps its raw text, gets
  `status: null`, and is listed by distinct raw value with its count. Do
  **not** map `Chưa đạt` to `Không đạt`, or `0` to anything. Those are
  meaning decisions for ATCL, and the report is where they see them.
- **Register cross-check**: a result code absent from the register sheet is
  kept, flagged, and listed.
- Keep `result`, `milestone`, `reason`, `attachment` and `ownerUnit` as trimmed
  text. Keep all nine register columns as trimmed text.

## Deliverables

- `apps/api/src/objective-migration/` — a reader (workbook + source map →
  typed rows with source row numbers), a classifier (pure functions over those
  rows, implementing rules 1–10), and a report writer.
- `apps/api/src/plan-objective-migration.ts` plus the package script
  `"plan:objective-migration": "tsx src/plan-objective-migration.ts"`, following
  `apps/api/src/load-opening-balances.ts`: usage error on missing args, JSON
  event lines to stdout/stderr, non-zero exit on failure. The arguments are
  `<workbook> <source-map.json> <out-dir>`. It writes:
  - `dataset.json`: the register rows, and per quarter the kept rows with
    `quarter, sourceRow, code, unit, classification, measureIndex,
    measureCount, date, status, statusRaw, …`. This is M7b's input, so export
    its shape as a TypeScript type from the same folder. `apps/api` has no
    `zod` dependency, and adding one is Ask first; M7b decides whether it
    needs a runtime schema.
  - `reconciliation.md`: per quarter, the totals line
    `input = kept + dropped` with the three numbers; the share table for every
    unit with ≥ 1 multi-block code; every dropped row (code, source row,
    date, status, and the source row of the block that replaced it); every
    code with more than one measure, with N and the source rows of each
    measure; the anomalies; unmapped statuses; codes not in the register; and
    rulings 9–10 stated in one paragraph each. Write it in **Vietnamese**,
    because ATCL reads it. It is output, not a handoff, and it never enters the
    repo, so `brief-language-check` does not apply. Its strings are not UI, so
    D29 does not apply either. Keep the labels as constants in one module.
  - The tool **refuses to write** if `input ≠ kept + dropped` for any quarter.
    The report exists to prove that equality, so it must never print a false
    one.
- Tests (vitest, `*.test.ts`, so CI collects them) over synthetic workbooks.
- `founder docs/REPORT-M7a.md`: your session report, including the acceptance
  table below filled in from a real run.

## Acceptance — fixed before you start

**Fixtures.** For each one, write down the wrong implementation it rejects.
At minimum:

| Fixture | Rejects |
|---|---|
| a unit at exactly 1/2 multi-block → `RESUBMISSION`; a unit at 1/3 → `MULTI_MEASURE` | `>` for `≥`; the 50% threshold applied to rows instead of codes |
| a resubmitted code whose two blocks carry different statuses; assert the kept status is the **second** block's | keeping the first block |
| the same code in two runs separated by another code, *and* a code whose rows are adjacent | counting codes instead of runs; merging adjacent runs into two blocks |
| `ownerUnit` disagreeing with the code's middle token, arranged so the classification flips if you use the wrong one | deriving the unit from the column |
| one unit resubmitting in Q1 but not in Q2 | computing the share across quarters |
| a 6-row block `J,F,M,J,F,M` on a `SINGLE` code, the same shape on a resubmitted code's kept block, and a multi-measure code of two 3-row blocks | measure index by row position or by block alone; rule 9 applied to `MULTI_MEASURE` codes only |
| accounting: every input row is either kept or listed as dropped, exactly once, with its sheet row number | silent loss; off-by-one row numbers (assert a literal row number you computed by hand) |
| an out-dir inside the repo, including one reached through `..` | a prefix check on the unresolved string |
| `ĐẠT` maps to `Đạt`; `Chưa đạt` and `0` stay unmapped with raw text | guessing meanings |

Derive every expected value by hand, as literals. Never call the code under
test to produce an expectation.

**The real file.** Run the CLI on the workbook with the source map and an
out-dir in your worktree's scratch or `/tmp`, **outside the repo**. These are
the numbers it must print. The workbook, the rule text and a separate probe of
mine produced them. **Do not change a definition to make a number match.** If
yours differ, find the rows responsible and report them. A disagreement is a
finding: my probe is code too, and it may be the one that is wrong.

| | Q1 (`2026-Q1`) | Q2 (`2026-Q2`) |
|---|---|---|
| result rows | 1,335 | 1,425 |
| distinct codes | 493 | 442 |
| multi-block codes | 47 | 60 |
| affected rows | 278 | 414 |
| units classified `RESUBMISSION` | 2 (22/28, 22/34) | 1 (55/55) |
| units with a `MULTI_MEASURE` code, share | 1/29, 1/32, 1/34 | 2/36, 2/36, 1/30 |
| dropped rows | 139 | 201 |
| kept rows | 1,196 | 1,224 |
| measure series (sum of measure counts over codes) | 512 | 456 |
| codes with more than one measure | 10 | 12 |
| codes absent from the register | 1 | 0 |

Register: 811 rows, 811 distinct codes. The first five rows reproduce §8.1's
table exactly. The last five came from my probe after the spec was written.

## Out of scope — do not touch

Anything under `packages/db/`, `apps/api/src/data/`, `packages/calc-engine/`,
`apps/web/`; any migration, database connection, tenant, Keycloak realm, or
template. **No new dependency**: `xlsx` is already an `apps/api` dependency; `zod` is
**not**, so do not add it. If you find a defect in a danger zone, report it
and do not fix it.

## Ask first — stop, do not decide

- Anything that would change a number in the acceptance table's first five
  rows (those are §8.1, which the founder approved).
- Any need to write to a database or read from one.
- Any need to put a real name, code or sheet name under `apps/` or `packages/`.
- Rule text in this brief that contradicts §8.1.

Everything else is ordinary ambiguity: rule on it, and record it as
`Ruling: <decision> — <reason> — <cost if wrong>`.

## Machine state

Port **15432 is free** for you; 5432 belongs to an unrelated container.
The full `pnpm -F api test` needs PostgreSQL. Start it **from your worktree**
with `POSTGRES_HOST_PORT=15432 docker compose up -d postgres` and
`DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide`, and take
it down with `tools/agent/dispose.sh` before you hand back. Your own tests need
no database. Node `v22.18.0` via `fnm` in every shell.
