#!/usr/bin/env python3
"""Structural scanner for the TCKT Excel corpus.

Reads .xlsx workbooks and reports structure only: sheet inventory, formula
counts, function frequency, formula shapes, cross-sheet and external-workbook
references, cached errors. It never emits cell values except where a probe is
explicitly asked for one, and it never writes to the workbooks.

Dependency-free — parses OOXML directly, so it runs on a clean checkout with
nothing installed.

    ./scan.py inventory  <file.xlsx> [...]      structure + function frequency
    ./scan.py shapes     <file.xlsx> [...]      distinct normalised formula shapes
    ./scan.py probe      <file.xlsx> --label RE --formula RE
    ./scan.py extlinks   <file.xlsx> [...]      external-workbook interface contract

See README.md before putting any output into a fixture.
"""
from __future__ import annotations

import argparse
import re
import sys
import urllib.parse
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

# A function name is an uppercase token immediately followed by "(".
# The lookbehind stops us matching sheet names that end in a token, e.g. 'BS (2)'!
FUNC_RE = re.compile(r"(?<![A-Za-z0-9_.\]])(?:_xlfn\.)?([A-Z][A-Z0-9._]{1,30})\s*\(")
EXTERNAL_RE = re.compile(r"\[\d+\]")
CROSS_SHEET_RE = re.compile(r"(?:'[^']+'|[A-Za-z0-9_À-ỹ.]+)!")
NOT_FUNCTIONS = {"TRUE", "FALSE"}
# Excel string literal: double-quoted, "" escapes a quote. Stripped before
# function detection — project and customer names inside GETPIVOTDATA arguments
# otherwise register as phantom functions.
STRING_LITERAL_RE = re.compile(r'"(?:[^"]|"")*"')


def functions_in(formula: str) -> list[str]:
    """Function names called by a formula, ignoring anything inside strings."""
    return [
        fn
        for fn in FUNC_RE.findall(STRING_LITERAL_RE.sub('""', formula))
        if fn not in NOT_FUNCTIONS
    ]


class Workbook:
    """Thin read-only accessor over the OOXML package."""

    def __init__(self, path: Path):
        self.path = path
        self.zip = zipfile.ZipFile(path)
        self.names = set(self.zip.namelist())
        root = ET.fromstring(self.zip.read("xl/workbook.xml"))

        rels = {}
        if "xl/_rels/workbook.xml.rels" in self.names:
            for r in ET.fromstring(self.zip.read("xl/_rels/workbook.xml.rels")):
                target = r.get("Target", "").lstrip("/")
                rels[r.get("Id")] = target if target.startswith("xl/") else "xl/" + target

        self.sheets = [
            (s.get("name"), rels.get(s.get(f"{REL}id")), s.get("state", "visible"))
            for s in root.iter(f"{MAIN}sheet")
        ]
        self.defined_names = [
            (d.get("name"), (d.text or "")) for d in root.iter(f"{MAIN}definedName")
        ]

        self.strings: list[str] = []
        if "xl/sharedStrings.xml" in self.names:
            for si in ET.fromstring(self.zip.read("xl/sharedStrings.xml")).iter(f"{MAIN}si"):
                self.strings.append("".join(t.text or "" for t in si.iter(f"{MAIN}t")))

    def cells(self, part: str):
        """Yield (ref, formula_text|None, is_formula, cached_value|None, type, is_array).

        `is_formula` and `formula_text` differ: a shared-formula child carries
        `<f t="shared" si="n"/>` with no text, so it is a formula cell whose
        text lives on the group master. Count cells with `is_formula`; extract
        functions only from `formula_text`.
        """
        if not part or part not in self.names:
            return
        for c in ET.fromstring(self.zip.read(part)).iter(f"{MAIN}c"):
            f = c.find(f"{MAIN}f")
            v = c.find(f"{MAIN}v")
            yield (
                c.get("r"),
                f.text if f is not None else None,
                f is not None,
                v.text if v is not None else None,
                c.get("t"),
                f is not None and f.get("t") == "array",
            )

    def resolve(self, value: str | None, cell_type: str | None) -> str:
        if cell_type == "s" and value is not None and value.isdigit():
            idx = int(value)
            if idx < len(self.strings):
                return self.strings[idx]
        return value or ""


def _column(ref: str | None) -> str:
    m = re.match(r"([A-Z]+)", ref or "")
    return m.group(1) if m else ""


def _row(ref: str | None) -> int:
    m = re.search(r"(\d+)", ref or "")
    return int(m.group(1)) if m else 0


def normalise(formula: str) -> str:
    """Collapse a formula to its shape: refs -> @, sheet refs -> S!, numbers -> #."""
    shape = re.sub(r"(\$?[A-Z]{1,3}\$?\d+)", "@", formula)
    shape = re.sub(r"'[^']*'!", "S!", shape)
    return re.sub(r"\b\d+(?:\.\d+)?\b", "#", shape)


def cmd_inventory(paths: list[Path]) -> None:
    grand = Counter()
    for path in paths:
        wb = Workbook(path)
        totals = Counter()
        functions = Counter()
        errors = Counter()
        rows = []

        for name, part, state in wb.sheets:
            s = Counter()
            max_row, max_col = 0, ""
            for ref, formula, is_formula, value, ctype, is_array in wb.cells(part):
                max_row = max(max_row, _row(ref))
                col = _column(ref)
                if len(col) > len(max_col) or (len(col) == len(max_col) and col > max_col):
                    max_col = col
                if value is not None:
                    s["values"] += 1
                    if value.startswith("#"):
                        errors[value] += 1
                if not is_formula:
                    continue
                s["formulas"] += 1
                if is_array:
                    s["array"] += 1
                if not formula:
                    s["shared_child"] += 1
                    continue
                functions.update(functions_in(formula))
                if EXTERNAL_RE.search(formula):
                    s["external"] += 1
                elif CROSS_SHEET_RE.search(formula):
                    s["cross_sheet"] += 1
            totals.update(s)
            rows.append((name, state, max_col, max_row, s))

        print("=" * 78)
        print(f"FILE  {path.name}")
        print(
            f"      sheets={len(wb.sheets)}  formulas={totals['formulas']}  "
            f"valued_cells={totals['values']}  cross_sheet={totals['cross_sheet']}  "
            f"external={totals['external']}  array={totals['array']}  "
            f"shared_children={totals['shared_child']}"
        )
        if errors:
            n = sum(errors.values())
            pct = (100.0 * n / totals["formulas"]) if totals["formulas"] else 0.0
            print(f"      cached errors: {dict(errors)}  ({pct:.1f}% of formulas)")
        used = _defined_names_used(wb)
        print(
            f"      defined_names={len(wb.defined_names)} "
            f"(referenced in formulas: {len(used)})"
        )
        print("      -- sheets --")
        for name, state, max_col, max_row, s in rows:
            flag = "" if state == "visible" else f" [{state}]"
            print(
                f"        {name[:36]:<36}{flag} grid={max_col}{max_row:<6} "
                f"f={s['formulas']:<6} v={s['values']:<6} "
                f"xs={s['cross_sheet']:<5} ext={s['external']}"
            )
        print("      -- functions --")
        for fn, n in functions.most_common(40):
            print(f"        {fn:<16} {n}")
        grand.update(functions)

    if len(paths) > 1:
        print("=" * 78)
        print("COMBINED FUNCTION FREQUENCY")
        for fn, n in grand.most_common(60):
            print(f"  {fn:<18} {n}")


def _defined_names_used(wb: Workbook) -> set[str]:
    used: set[str] = set()
    candidates = [n for n, _ in wb.defined_names if not n.startswith("_xlnm")]
    if not candidates:
        return used
    patterns = [
        (n, re.compile(r"(?<![A-Za-z0-9_!])" + re.escape(n) + r"(?![A-Za-z0-9_(])"))
        for n in candidates
    ]
    for _, part, _ in wb.sheets:
        for _, formula, _, _, _, _ in wb.cells(part):
            if not formula:
                continue
            for n, rx in patterns:
                if rx.search(formula):
                    used.add(n)
    return used


def cmd_shapes(paths: list[Path], limit: int) -> None:
    for path in paths:
        wb = Workbook(path)
        shapes = Counter()
        example = {}
        for name, part, _ in wb.sheets:
            for ref, formula, _, value, _, _ in wb.cells(part):
                if not formula:
                    continue
                shape = normalise(formula)
                shapes[shape] += 1
                example.setdefault(shape, (name, ref, value))
        print("=" * 78)
        print(f"FILE  {path.name} — {len(shapes)} distinct formula shapes")
        for shape, n in shapes.most_common(limit):
            name, ref, value = example[shape]
            print(f"  [{n:>4}x] {shape[:112]}")
            print(f"         e.g. {name[:22]}!{ref}  cached={value}")


def cmd_probe(paths: list[Path], labels: list[str], formulas: list[str]) -> None:
    for path in paths:
        wb = Workbook(path)
        print("=" * 78)
        print(f"FILE  {path.name}")
        for pattern in labels:
            rx = re.compile(pattern, re.I)
            hits = defaultdict(list)
            for name, part, _ in wb.sheets:
                for ref, _, _, value, ctype, _ in wb.cells(part):
                    if ctype == "s" and rx.search(wb.resolve(value, ctype)):
                        hits[name].append(ref)
            print(f"\n-- label /{pattern}/ : {len(hits)}/{len(wb.sheets)} sheets")
            for name, refs in list(hits.items())[:25]:
                print(f"     {name[:34]:<34} {', '.join(refs[:8])}")
        for pattern in formulas:
            rx = re.compile(pattern, re.I)
            found = [
                (name, ref, formula, value)
                for name, part, _ in wb.sheets
                for ref, formula, _, value, _, _ in wb.cells(part)
                if formula and rx.search(formula)
            ]
            print(f"\n-- formula /{pattern}/ : {len(found)} hit(s)")
            for name, ref, formula, value in found[:15]:
                print(f"     {name[:22]:<22} {ref:<7} = {formula[:160]}")
                print(f"     {'':<22} {'':<7}   cached={value}")


def cmd_extlinks(paths: list[Path]) -> None:
    """Reconstruct the interface contract of referenced external workbooks.

    An external link is only load-bearing if a formula actually references it.
    Orphaned links are copy-paste residue and can be ignored during conversion.
    """
    for path in paths:
        wb = Workbook(path)
        print("=" * 78)
        print(f"FILE  {path.name}")

        targets: dict[str, list[str]] = {}
        for part in sorted(n for n in wb.names if n.startswith("xl/externalLinks/_rels/")):
            index = re.search(r"externalLink(\d+)", part)
            key = index.group(1) if index else part
            targets[key] = [
                urllib.parse.unquote(r.get("Target", ""))
                for r in ET.fromstring(wb.zip.read(part))
            ]

        usage = defaultdict(list)
        for name, part, _ in wb.sheets:
            for ref, formula, _, value, _, _ in wb.cells(part):
                if not formula:
                    continue
                for index in set(EXTERNAL_RE.findall(formula)):
                    usage[index.strip("[]")].append((name, ref, formula, value))

        for key, paths_ in targets.items():
            refs = usage.get(key, [])
            status = f"LIVE ({len(refs)} formula refs)" if refs else "ORPHANED (no references)"
            print(f"\n  [{key}] {status}")
            for t in dict.fromkeys(paths_):
                print(f"      target: {t}")
            for name, ref, formula, value in refs[:10]:
                print(f"      {name[:20]:<20} {ref:<7} = {formula[:170]}")
                print(f"      {'':<20} {'':<7}   cached={value}")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)

    for name in ("inventory", "extlinks"):
        p = sub.add_parser(name)
        p.add_argument("files", nargs="+", type=Path)

    p = sub.add_parser("shapes")
    p.add_argument("files", nargs="+", type=Path)
    p.add_argument("--limit", type=int, default=25)

    p = sub.add_parser("probe")
    p.add_argument("files", nargs="+", type=Path)
    p.add_argument("--label", action="append", default=[], help="regex over cell text")
    p.add_argument("--formula", action="append", default=[], help="regex over formulas")

    args = parser.parse_args(argv)
    missing = [f for f in args.files if not f.exists()]
    if missing:
        print(f"not found: {', '.join(str(m) for m in missing)}", file=sys.stderr)
        return 1

    if args.command == "inventory":
        cmd_inventory(args.files)
    elif args.command == "shapes":
        cmd_shapes(args.files, args.limit)
    elif args.command == "probe":
        cmd_probe(args.files, args.label, args.formula)
    elif args.command == "extlinks":
        cmd_extlinks(args.files)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
