# corpus-scan

Structural analysis of the client's Excel corpus. Produces the evidence behind
the formula-engine spike (`ROADMAP.md`, pre-week 1 Workstream A) and behind the
survey sections of `ENGINEERING-DECISIONS.md` (§3.8, §3.9).

Dependency-free: parses OOXML directly, so it runs on a clean checkout.
Read-only: it never writes to a workbook.

## Rules

1. **The corpus is never committed.** `.gitignore` excludes
   `Báo cáo mẫu Ban TCKT/` and `*.xls*` globally. Do not add exceptions.
2. **Output is not a fixture.** This tool prints real sheet names, real labels
   and, where a probe asks for them, real figures. Anything that becomes a
   golden-file fixture must be anonymised first — entity and project names
   replaced with tokens (`PROJ_A`, `UNIT_1`), figures scaled. Fixtures carry
   formulas, coordinates and numbers; never business content.
3. **The cached value in the file is the expected answer.** Excel stored the
   result of each formula when the file was last calculated. That cached value
   is what `ICalcEngine` is asserted against — not a number we compute
   ourselves. Cells cached as `#REF!` / `#DIV/0!` are excluded from the corpus;
   they are broken in the source and prove nothing about the engine.

## Usage

```bash
CORPUS="Báo cáo mẫu Ban TCKT"

# Structure, function frequency, error rates, defined-name usage
./scan.py inventory "$CORPUS/new added"/*.xlsx

# Distinct normalised formula shapes — the input to corpus stratum B
./scan.py shapes "$CORPUS/new added/Ke hoach dong tien thang.xlsx" --limit 40

# Which upstream workbooks are load-bearing vs. copy-paste residue
./scan.py extlinks "$CORPUS/new added/Ke hoach dong tien thang.xlsx"

# Verify a documented claim
./scan.py probe "$CORPUS/new added/Ke hoach dong tien thang.xlsx" \
    --label 'số dư.*đầu' --formula '\*\s*0[.,]6\b'
```

`shapes` normalises each formula to its structure — cell refs to `@`, sheet
refs to `S!`, numbers to `#` — so `SUM(F7:F19)` and `SUM(C4:C90)` collapse to
one shape. The shape count is the real size of the conversion problem;
the formula count is not.

## Limitations

- **`.xlsx` only.** The 19 legacy `.xls` files need conversion first
  (LibreOffice), and conversion can alter formulas — treat any `.xls`-derived
  figure as approximate and never as a golden-file expected value.
- Function detection is textual. String literals are stripped first, so a
  project name inside `GETPIVOTDATA(…,"Dự án ","EPCI#1")` no longer registers
  as a function — but a *defined name* invoked like a function would still be
  counted. Cross-check anything unfamiliar with `probe` before acting on it.
  ED §3.8 carries one published correction of this kind (`MVOT`/`BS`/`AR` were
  sheet names, not functions); assume the next surprising name is one too.
- **Shared formulas** are counted as formula cells, but only the group master
  carries the text — `shared_children` in the header is how many cells were
  counted without contributing to function frequency. Function counts are
  therefore a lower bound on repetitive sheets; formula-cell counts are exact.
