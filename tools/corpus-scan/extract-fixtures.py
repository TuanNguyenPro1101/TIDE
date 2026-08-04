#!/usr/bin/env python3
"""Extract golden-file fixture cases from the real cash-flow workbooks.

Produces corpus stratum B (see ROADMAP Gate 1): each case is a real formula,
its precedent cells flattened to literal inputs, and **Excel's own cached
result** as the expected answer.

    ./extract-fixtures.py <out.json> <workbook.xlsx> [...]

## Why the precedents are flattened

A target formula's inputs are written as literals rather than as the formulas
that produced them. This isolates the case: a failure names one formula rather
than a chain, and the suite stays readable when someone has to triage it under
time pressure at Gate 1.

## What is removed, and what is deliberately kept

Every identifier is stripped: sheet names become `S1`, `S2`, workbook names
become tokens, and any string cell value or text criterion is replaced with a
token. Nothing in the output names a unit, a project, a customer or a report.

**Numbers are kept.** They have to be: the expected value is Excel's own cached
result, and scaling the inputs would either invalidate it or force us to
recompute the answer ourselves — which would test our arithmetic against our
arithmetic and destroy the point of a golden file. Stripped of every label, a
bare figure attached to `S1!F7` is not identifiable: it cannot be attributed to
a unit, a period or an account.

Cells whose cached value is an error are excluded — they are broken at source
and prove nothing about an engine.
"""
from __future__ import annotations

import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

RANGE_RE = re.compile(
    r"(?:(?P<sheet>'[^']+'|[A-Za-z0-9_À-ỹ.]+)!)?"
    r"(?P<start>\$?[A-Z]{1,3}\$?\d+)"
    r"(?::(?P<end>\$?[A-Z]{1,3}\$?\d+))?"
)
STRING_LITERAL_RE = re.compile(r'"(?:[^"]|"")*"')
ERROR_VALUES = {"#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#NULL!", "#NUM!"}

# Shapes worth covering, in the order we want them reported. Derived from the
# real distribution in the pilot workbook — see ENGINEERING-DECISIONS §3.9.
TARGET_FUNCTIONS = ("SUBTOTAL", "SUMIF", "SUM", "ROUND", "MAX")
MAX_PER_SHAPE = 2


def col_to_index(letters: str) -> int:
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def split_ref(ref: str) -> tuple[str, int, int]:
    m = re.match(r"\$?([A-Z]{1,3})\$?(\d+)", ref)
    if not m:
        raise ValueError(ref)
    return m.group(0), int(m.group(2)) - 1, col_to_index(m.group(1))


def index_to_col(index: int) -> str:
    out = ""
    index += 1
    while index:
        index, rem = divmod(index - 1, 26)
        out = chr(65 + rem) + out
    return out


class Book:
    def __init__(self, path: Path):
        self.path = path
        self.zip = zipfile.ZipFile(path)
        names = set(self.zip.namelist())
        root = ET.fromstring(self.zip.read("xl/workbook.xml"))
        rels = {}
        for r in ET.fromstring(self.zip.read("xl/_rels/workbook.xml.rels")):
            t = r.get("Target", "").lstrip("/")
            rels[r.get("Id")] = t if t.startswith("xl/") else "xl/" + t
        self.sheets = [
            (s.get("name"), rels.get(s.get(f"{REL}id"))) for s in root.iter(f"{MAIN}sheet")
        ]
        self.strings: list[str] = []
        if "xl/sharedStrings.xml" in names:
            for si in ET.fromstring(self.zip.read("xl/sharedStrings.xml")).iter(f"{MAIN}si"):
                self.strings.append("".join(t.text or "" for t in si.iter(f"{MAIN}t")))
        # sheet -> {A1 -> (formula|None, value, type)}
        self.cells: dict[str, dict[str, tuple[str | None, str | None, str | None]]] = {}
        for name, part in self.sheets:
            grid: dict[str, tuple[str | None, str | None, str | None]] = {}
            if part and part in names:
                for c in ET.fromstring(self.zip.read(part)).iter(f"{MAIN}c"):
                    f = c.find(f"{MAIN}f")
                    v = c.find(f"{MAIN}v")
                    grid[c.get("r")] = (
                        f.text if f is not None else None,
                        v.text if v is not None else None,
                        c.get("t"),
                    )
            self.cells[name] = grid

    def value(self, sheet: str, ref: str):
        """Cached value of a cell, as a JSON-ready scalar. Errors raise."""
        entry = self.cells.get(sheet, {}).get(ref)
        if entry is None:
            return None
        _, raw, ctype = entry
        if raw is None:
            return None
        if raw in ERROR_VALUES:
            raise ValueError(f"error cell {sheet}!{ref}: {raw}")
        if ctype == "s":
            return self.strings[int(raw)] if int(raw) < len(self.strings) else ""
        if ctype == "str":
            return raw
        if ctype == "b":
            return raw == "1"
        try:
            return int(raw) if re.fullmatch(r"-?\d+", raw) else float(raw)
        except ValueError:
            return raw


class Anonymiser:
    """Stable identifier tokens, so the same sheet maps to the same name."""

    def __init__(self) -> None:
        self._sheets: dict[str, str] = {}
        self._strings: dict[str, str] = {}

    def sheet(self, name: str) -> str:
        return self._sheets.setdefault(name, f"S{len(self._sheets) + 1}")

    def text(self, value: str) -> str:
        return self._strings.setdefault(value, f"TEXT_{len(self._strings) + 1}")


def references(formula: str) -> list[tuple[str | None, str, str | None]]:
    """Cell references in a formula, ignoring anything inside string literals."""
    masked = STRING_LITERAL_RE.sub(lambda m: " " * len(m.group(0)), formula)
    out = []
    for m in RANGE_RE.finditer(masked):
        sheet = m.group("sheet")
        if sheet:
            sheet = sheet.strip("'")
        out.append((sheet, m.group("start"), m.group("end")))
    return out


def expand(start: str, end: str | None) -> list[str]:
    s_ref, s_row, s_col = split_ref(start)
    if end is None:
        return [s_ref]
    _, e_row, e_col = split_ref(end)
    cells = []
    for r in range(min(s_row, e_row), max(s_row, e_row) + 1):
        for c in range(min(s_col, e_col), max(s_col, e_col) + 1):
            cells.append(f"{index_to_col(c)}{r + 1}")
    return cells


def normalise_shape(formula: str) -> str:
    shape = re.sub(r"(\$?[A-Z]{1,3}\$?\d+)", "@", formula)
    shape = re.sub(r"'[^']*'!", "S!", shape)
    return re.sub(r"\b\d+(?:\.\d+)?\b", "#", shape)


def build_case(
    book: Book, book_token: str, sheet: str, ref: str, anon: Anonymiser, index: int
) -> dict | None:
    formula, raw, ctype = book.cells[sheet][ref]
    if not formula or raw is None or raw in ERROR_VALUES:
        return None

    functions = sorted(
        set(
            re.findall(
                r"(?<![A-Za-z0-9_.\]])([A-Z][A-Z0-9._]{1,30})\s*\(",
                STRING_LITERAL_RE.sub('""', formula),
            )
        )
    )
    if not functions:
        return None

    inputs: dict[str, object] = {}
    try:
        for ref_sheet, start, end in references(formula):
            source = ref_sheet or sheet
            if source not in book.cells:
                return None
            for cell in expand(start, end):
                value = book.value(source, cell)
                if isinstance(value, str):
                    value = anon.text(value)
                inputs[f"{anon.sheet(source)}!{cell}"] = value
    except ValueError:
        return None  # a precedent is an error cell

    if len(inputs) > 400:
        return None

    expected = book.value(sheet, ref)
    if isinstance(expected, str):
        return None  # text results carry business content; not useful as cases

    # Rewrite the formula against anonymised sheet names, and tokenise any
    # text criterion (SUMIF matches on a label) so no business string survives.
    # Every sheet name, including the case's own: a formula can reference its
    # own sheet by name, and skipping it leaked a real one into a committed
    # fixture. `anon.sheet` is stable, so the same sheet maps to the same token
    # wherever it appears.
    anonymised = formula
    for original in sorted(book.cells, key=len, reverse=True):
        for pattern in (f"'{original}'!", f"{original}!"):
            if pattern in anonymised:
                anonymised = anonymised.replace(pattern, f"{anon.sheet(original)}!")
    anonymised = STRING_LITERAL_RE.sub(
        lambda m: '"' + anon.text(m.group(0).strip('"')) + '"', anonymised
    )

    return {
        "id": f"{'-'.join(f.lower() for f in functions)}-{index:03d}",
        "stratum": "B_PILOT",
        "functions": functions,
        # Built from the anonymised formula, never the original — the raw one
        # carries text criteria such as the deposit-term labels SUMIF matches on.
        "description": f"{'/'.join(functions)} — shape {normalise_shape(anonymised)[:60]}",
        "inputs": inputs,
        "target": f"{anon.sheet(sheet)}!{ref}",
        "formula": anonymised,
        "expected": expected,
        "provenance": {
            "workbook": book_token,
            "sheet": anon.sheet(sheet),
            "cell": ref,
            "handAuthored": False,
        },
    }


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__)
        return 1

    out_path = Path(argv[0])
    anon = Anonymiser()
    cases: list[dict] = []
    per_shape: Counter[str] = Counter()
    shape_totals: Counter[str] = Counter()

    for n, raw_path in enumerate(argv[1:], start=1):
        book = Book(Path(raw_path))
        token = f"PILOT_{n}"
        candidates: dict[str, list[tuple[str, str]]] = defaultdict(list)
        for sheet, grid in book.cells.items():
            for ref, (formula, value, _) in grid.items():
                if not formula or value in ERROR_VALUES or value is None:
                    continue
                shape = normalise_shape(formula)
                shape_totals[shape] += 1
                candidates[shape].append((sheet, ref))

        for shape, hits in sorted(candidates.items(), key=lambda kv: -shape_totals[kv[0]]):
            has_target = any(fn in shape for fn in TARGET_FUNCTIONS)
            cross_sheet = "S!" in shape
            if not (has_target or cross_sheet):
                continue
            # A case whose expected value is 0 barely discriminates: an engine
            # that silently returns 0 would pass it. Prefer non-zero results,
            # and only fall back to zero when a shape offers nothing else.
            def discriminating(hit: tuple[str, str]) -> int:
                _, raw, _ = book.cells[hit[0]][hit[1]]
                try:
                    return 0 if raw is not None and float(raw) != 0.0 else 1
                except (TypeError, ValueError):
                    return 1

            for sheet, ref in sorted(hits, key=discriminating):
                if per_shape[shape] >= MAX_PER_SHAPE:
                    break
                case = build_case(book, token, sheet, ref, anon, len(cases) + 1)
                if case is None:
                    continue
                case["provenance"]["occurrences"] = shape_totals[shape]
                cases.append(case)
                per_shape[shape] += 1

    suite = {
        "version": 1,
        "extractedBy": "tools/corpus-scan/extract-fixtures.py — stratum B, cached values as expected",
        "cases": cases,
    }
    out_path.write_text(json.dumps(suite, ensure_ascii=False, indent=2) + "\n")

    covered: Counter[str] = Counter()
    for case in cases:
        covered.update(case["functions"])
    print(f"{len(cases)} cases → {out_path}")
    print(f"  shapes covered : {len(per_shape)}")
    print(f"  functions      : {dict(covered)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
