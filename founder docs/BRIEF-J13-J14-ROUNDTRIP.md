# J13/J14 — round-trip 2 of 2

Reviewed `be5856133a8cf9b1286cd4b375f5362338bc8eb1` in
`/Users/zik/TIDE-j13-j14` by running, not by reading the report.

**What I re-ran myself, and what it said.** Everything you claimed holds:

| Check | Result |
|---|---|
| Full API suite | 41 files / 222 tests, exit 0 |
| Full web suite | 15 files / 80 tests, exit 0 |
| `tsc --noEmit` on `apps/api`, `apps/web`, `packages/shared` | exit 0 |
| Watched-red: negative currency format | reverted the two-branch format → red, as claimed |
| Watched-red: actor scoping (**you did not list this one**) | reverted both scoped fields → red. It is a real guard |
| Demo database untouched by the suite | confirmed — each integration file creates its own `tide_api_<uuid>` |

`periodOffsetToYearMonth` is correct across a December boundary and for negative
offsets; I checked the arithmetic by hand. Removing the captions from **both**
seeded workbooks, extending the existing two-workbook guard, and asserting the
actor scoping in **both** directions were all done properly.

Three things to fix. Then this merges.

---

## 1 — The third-click fixture cannot fail (must fix)

`apps/web/test/SubmissionQueue.test.tsx`, "restores the original row order after
the third sort click".

The fixture renders two rows in default order `[Đơn vị B, Đơn vị A]`. Descending
order for that data is **also** `[Đơn vị B, Đơn vị A]`. So the third assertion
cannot tell "reset to default" apart from "stuck on descending" — the exact
behaviour the fixture exists to protect.

I proved it. I replaced `nextSortState` with a version that never returns to the
unsorted state:

```ts
function nextSortState(current: SortState, key: SortKey): SortState {
  if (current?.key !== key) return { key, direction: 'asc' };
  return { key, direction: 'desc' };
}
```

With the reset **removed entirely**, the file still reported 6 passed / 0 failed.

Fix: use at least three rows whose default order differs from both the ascending
and the descending order — e.g. default `[B, A, C]`, ascending `[A, B, C]`,
descending `[C, B, A]`. Then break `nextSortState` the same way, watch the test
go red, restore, and paste the red output in the report.

This is the rule in `AGENTS.md`: *a fixture that cannot tell the right answer
from the wrong one is not a fixture.* Ask it of the other new fixtures too before
you hand back.

## 2 — The column-to-offset rule now exists twice (must fix)

`periodOffsetsByColumn` is implemented in `apps/api/src/export/period-labels.ts`
and again in `apps/web/src/features/submissions/GridWorkspace.tsx`. Same rule:
skip column 0, prefer non-negative offsets, take the most common one.

Two copies of one rule is what `AGENTS.md` warns about, and the failure mode here
is specific: if the two drift, the screen and the export disagree about which
month a column is, and both look plausible. `packages/shared` already holds the
arithmetic — the selection rule belongs beside it.

Move it to `packages/shared` as a pure function over `(col, periodOffset)` pairs,
so it does not need `BindingRecord` on one side and the wire type on the other.
Both call sites then map their own shape into it.

## 3 — Row 1 is hardcoded, and the label overwrites live data (must fix)

All three renderers assume the header row is row index 1, and **write over
whatever is there**:

- `apps/api/src/export/pdf.generator.ts` — `if (row === 1) cellsByColumn.set(col, …)`
- `apps/api/src/export/generator.ts` — `worksheet[encode_cell({ r: 1, c: header.col })] = …`
- `apps/web/.../GridWorkspace.tsx` — `cell.addr.row === 1 && headers.has(cell.addr.col)`

Safe for the two seeded workbooks, because removing the captions left row 1
empty in the period columns. Not safe in general: the template designer lets a
user put a cell anywhere, and there is no reserved header row. A user-built
template with data on spreadsheet row 2 loses that data in both exports and on
screen — silently, with a plausible-looking month in its place. The founder's own
UAT includes building a template on screen, so this is reachable now.

Fix: never overwrite a cell that carries a binding or a non-empty value. A
template that occupies its header row simply gets no injected label there —
losing a header is recoverable, showing a wrong figure in an approval document is
not.

Fixture: a template with a bound, non-empty cell at row 1 in a period column, and
an assertion that its **value survives** in the PDF model and in the XLSX sheet.
Watch it red first.

---

## Out of scope — do not fix, I am only recording it

`numberFormatForCell` used to return an authored format untouched when it already
contained `[$`. That passthrough is gone, so an unbound numeric cell with an
authored `[$USD]` is now re-composed with the resolved currency. Under D24 that is
arguably more correct, but it is a behaviour change nobody asked for. Leave it;
I will raise it with the founder.

`founder docs/UX-FINDINGS.md` is accepted as delivered — findings only, four
screens covered, no unrequested edits. That was the right call.

## Acceptance

- All three fixed, each with a fixture **watched red before the fix**, red output
  pasted in the report.
- `pnpm lint && pnpm typecheck && pnpm -F api test && pnpm -F web test` green.
- Report what you could not do.

## Machine state — unchanged from the last brief

The founder's demo stack still holds `8080`, `8081`, `5432`, `9000` through his
UAT window. Do not stop it, and do not try `demo-up.sh` or `pnpm -F web dev`.
Browser acceptance remains mine. `tools/agent/dispose.sh` before you hand back,
and check for a stray dev server — a forgotten one becomes a second `pg-boss`
worker and eats export jobs.
