# BRIEF-M3 — a band may vary its dimension tuple down the rows

**Version 1.** Packages: `packages/shared` (the API contract), `apps/api`.
Rules that bind: `AGENTS.md` — *"a fixture that cannot tell the right answer from
the wrong one is not a fixture"*, *"is the decoy distinguishable?"*, and **"two
guards can each prove half a chain and leave the join unguarded — when two guards
meet, name the seam and test across it with one distinctive sentinel."**

**No danger zone.** No migration, no `packages/db/`, no approval path, no
consolidation. This is the first round of the workstream that does not need a
line-by-line founder review.

## Revision

This is **v1**, written against `3a60a7a` on local `main`, which carries M1
(`2d47c5b`) and M2 (`f9a93a5`). **Run `git rev-list --count origin/main..HEAD`
yourself** and report it.

Design this round implements: `founder docs/SPEC-MUC-TIEU-ATCL-2026-09-09.md`
§1.4. Read §1.1 too — it says why the objective form's rows are distinguished by
`dim_tuple` and not by `indicator_id`.

**Scope reduced from the design.** §7 of the spec pairs this round with *"two
`dimension` rows, `objective` and `objective_measure`"*. Those are **data**, not
schema, and nothing consumes them until the register exists — they belong to M4,
which creates them at registration approval. This round is the axis only.

## Why this round exists

The objective result form has one row per (objective × measure). Every one of
those rows binds the **same** indicator, `OBJ_RESULT`; what distinguishes them is
the dimension tuple. A band is how this project expresses a repeated row without
hand-writing N declarations — and it cannot express that one.

`publishBindingBandAxisSchema` (`packages/shared/src/api-contract.ts:132-148`) is
a discriminated union over exactly three fields: `periodOffset`, `currencyCode`,
`indicatorId`. And `bands.ts:136-152` reads the tuple straight off the band:

```ts
      let indicatorId = band.indicatorId;
      let periodOffset = band.periodOffset;
      let currencyCode = band.currencyCode;
      for (const current of values) {
        if (current.field === 'indicatorId') indicatorId = current.value as string;
        if (current.field === 'periodOffset') periodOffset = current.value as number;
        if (current.field === 'currencyCode') currencyCode = current.value as string | null;
      }
      bindings.push({
        …
        dimTupleId: band.dimTupleId,
```

Without the axis, the generator in M5 would have to emit **one band per row**,
which is the same as emitting no bands at all — and bands exist precisely so a
unit with 14 objectives and a unit with 73 share one description.

## The work

### Task 1 — the contract

**Files:**
- Modify: `packages/shared/src/api-contract.ts:132-148`
- Test: `apps/api/test/binding-bands.test.ts` (extend)

**Produces:** `publishBindingBandAxisSchema` accepts a fourth member,
`{ direction, field: 'dimTupleId', values: string[] }` where each value is a UUID.

- [ ] **Step 1 — write the failing contract case.**

```ts
it('accepts a dimension-tuple axis and rejects a value that is not a tuple id', () => {
  expect(() => band({
    axes: [{ direction: 'ROW', field: 'dimTupleId', values: [tupleA, tupleB] }],
  })).not.toThrow();

  expect(() => band({
    axes: [{ direction: 'ROW', field: 'dimTupleId', values: ['not-a-uuid'] }],
  })).toThrow();
});
```

Declare `tupleA`, `tupleB`, `tupleC` beside the existing `tuple` constant at the
top of the file, as **three distinct** UUIDs. They must differ — see Task 2.

- [ ] **Step 2 — run it and watch it fail.**

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
pnpm -F api test -- binding-bands
```

Expected: the first half throws, because `field: 'dimTupleId'` matches no member
of the discriminated union. Paste the zod error.

- [ ] **Step 3 — add the union member**, following the three that are already
  there exactly:

```ts
  z.object({
    direction: publishBindingBandAxisDirectionSchema,
    field: z.literal('dimTupleId'),
    values: z.array(z.string().uuid()).min(1),
  }),
```

The `.max(3)` on `axes` (`api-contract.ts:164`) stays as it is. Three axes remain
the ceiling; this round adds a fourth *field*, not a fourth *axis*.

- [ ] **Step 4 — run it green, then commit.**

```bash
pnpm -F api test -- binding-bands && pnpm typecheck && pnpm lint
git add packages/shared/src/api-contract.ts apps/api/test/binding-bands.test.ts
git commit -m "feat(shared): a binding band may declare a dimension-tuple axis"
```

### Task 2 — the expansion

**Files:**
- Modify: `apps/api/src/binding/bands.ts:136-152`
- Test: `apps/api/test/binding-bands.test.ts` (extend)

- [ ] **Step 1 — write three failing cases. The first two are the ones that
  matter, and they are different questions.**

```ts
it('varies the dimension tuple down the rows', () => {
  const expanded = expandBindingBands([band({
    axes: [{ direction: 'ROW', field: 'dimTupleId', values: [tupleA, tupleB, tupleC] }],
  })]);

  expect(expanded.issues).toEqual([]);
  // Assert the exact mapping, never the count. An implementation that ignores
  // the axis and copies band.dimTupleId into all three produces three bindings
  // too — and three distinct tuple ids are what tells the two apart. This is
  // also why tupleA/B/C must differ from each other and from `tuple`.
  expect(expanded.bindings.map(({ declaration }) => [
    declaration.cellRef,
    declaration.dimTupleId,
  ])).toEqual([
    ['B2', tupleA],
    ['B3', tupleB],
    ['B4', tupleC],
  ]);
});

it('crosses the tuple axis with a period axis, later axis fastest', () => {
  const expanded = expandBindingBands([band({
    axes: [
      { direction: 'ROW', field: 'dimTupleId', values: [tupleA, tupleB] },
      { direction: 'COLUMN', field: 'periodOffset', values: [0, 1, 2] },
    ],
  })]);

  expect(expanded.issues).toEqual([]);
  expect(expanded.bindings.map(({ declaration }) => [
    declaration.cellRef,
    declaration.dimTupleId,
    declaration.periodOffset,
  ])).toEqual([
    ['B2', tupleA, 0], ['C2', tupleA, 1], ['D2', tupleA, 2],
    ['B3', tupleB, 0], ['C3', tupleB, 1], ['D3', tupleB, 2],
  ]);
});

// The control. Without it, an implementation that *required* the axis — or that
// overwrote the tuple with the first axis value regardless — passes everything
// above. This is the shape every existing band in the repository uses.
it('still takes the tuple from the band when no tuple axis is declared', () => {
  const expanded = expandBindingBands([band()]);

  expect(expanded.issues).toEqual([]);
  expect(new Set(expanded.bindings.map(({ declaration }) => declaration.dimTupleId)))
    .toEqual(new Set([tuple]));
});
```

The second case is not decoration: it is the objective form's real shape — one
row per (objective × measure), three month columns across.

- [ ] **Step 2 — run and watch cases 1 and 2 fail** while case 3 already passes.
  Paste the failure. It should show the same tuple repeated, which is exactly the
  wrong answer case 1 exists to reject.

- [ ] **Step 3 — implement.** In the `visit` closure at `bands.ts:136-152`, hoist
  the tuple like the other three and read it from the axis:

```ts
      let indicatorId = band.indicatorId;
      let periodOffset = band.periodOffset;
      let currencyCode = band.currencyCode;
      let dimTupleId = band.dimTupleId;
      for (const current of values) {
        if (current.field === 'indicatorId') indicatorId = current.value as string;
        if (current.field === 'periodOffset') periodOffset = current.value as number;
        if (current.field === 'currencyCode') currencyCode = current.value as string | null;
        if (current.field === 'dimTupleId') dimTupleId = current.value as string;
      }
```

and change the push from `dimTupleId: band.dimTupleId` to `dimTupleId,`.

- [ ] **Step 4 — run all three green, then the full API suite.**

```bash
pnpm -F api test
```

- [ ] **Step 5 — break it on purpose.** Revert the push back to
  `dimTupleId: band.dimTupleId` and confirm **cases 1 and 2 go red while case 3
  stays green**. Restore. **Paste both runs.**

- [ ] **Step 6 — commit.**

```bash
git add apps/api/src/binding/bands.ts apps/api/test/binding-bands.test.ts
git commit -m "feat(api): a band expands its dimension tuple along an axis"
```

### Task 3 — the seam: what the expander produced is what gets persisted

**Files:**
- Test: `apps/api/test/binding.service.test.ts` (extend)

**This task exists because of what M1 got wrong.** That round proved the grid
reverts a formatted cell, and proved numeric bindings keep their format, and
nothing proved the API withholds the format from a qualitative one — the seam
between two packages went unguarded, and deleting the guard clause left 392 tests
green. Tasks 1 and 2 above have the same shape: they prove the **contract** accepts
a tuple axis and the **expander** varies it. Neither proves `BindingService.publish`
persists what the expander produced.

- [ ] **Step 1 — write the failing test.** Publish a band with a `dimTupleId` ROW
  axis and assert `repository.publishedBindings` carries the distinct tuple ids in
  row order. `CountingRepository` already captures them
  (`binding.service.test.ts:164, 274`), and there is a precedent for asserting on
  that field at `:330`.

Use tuple ids that differ from `IDS.tuple`, so a `publish` that quietly used the
band's own tuple is visible.

- [ ] **Step 2 — run it.** If it passes immediately, say so — that is a real
  result, not a failure of the round, and it means the wiring was already correct.
  **Then break Task 2's implementation** (revert to `band.dimTupleId`) and confirm
  this test goes red. A seam test that cannot fail is the thing this task exists
  to avoid. Paste the red run.

**Ruling you may make:** whether a real tuple id must exist for `publish` to
accept it in this stub. The repository is a stub, so probably not — but if
publish validates the tuple against something, follow what the neighbouring
publish tests do rather than inventing a fixture.

- [ ] **Step 3 — commit.**

```bash
pnpm lint && pnpm typecheck && pnpm -F api test
git add apps/api/test/binding.service.test.ts
git commit -m "test(api): publishing persists the tuple the band axis produced"
```

## Acceptance — machine-readable block first

Run every gate **again after the last edit**.

```
M3_OUTCOME=PASS|FAIL|BLOCKED  # PASS only when every field below is PASS or a
                              # pasted witness; BLOCKED if you stopped
M3_TYPECHECK=PASS|FAIL        # pnpm typecheck, after the last edit
M3_LINT=PASS|FAIL             # pnpm lint, after the last edit
M3_API_SUITE=PASS|FAIL        # pnpm -F api test, full suite
M3_WEB_SUITE=PASS|FAIL        # pnpm -F web test — packages/shared is the API contract
M3_RED_CONTRACT=<paste>       # Task 1 Step 2, the zod rejection
M3_RED_EXPANSION=<paste>      # Task 2 Step 5, cases 1+2 red, case 3 green
M3_RED_SEAM=<paste>           # Task 3 Step 2, the seam test red on a broken expander
M3_CONTROL_NO_AXIS=PASS|FAIL  # Task 2 case 3 — a band with no tuple axis is unchanged
M3_UNPUSHED=<number>          # git rev-list --count origin/main..HEAD
```

## Out of scope — do not touch

- The two `dimension` rows (`objective`, `objective_measure`) — **round M4**.
- `'MEMBER'`, `indicator.dimension_id`, member dropdowns — **round M1b**, which is
  blocked on a founder decision about a new dependency.
- Any migration. This round changes no schema.
- `cell_binding`'s columns or constraints, `commit.service.ts`, consolidation.
- The `.max(3)` ceiling on `axes`. Three axes stays three axes.
- Any **production** template, seed or demo workbook.

## Ask first — stop, do not rule

- Raising the axis ceiling above three.
- Adding a fifth axis field.
- Any change to how band collisions or anchors are validated.
- Anything that would let a band declare a tuple the tenant does not own.

## Machine

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
tools/agent/worktree.sh new m3-tuple-axis
```

The API suite creates its own databases; `docker compose up -d postgres` is
enough. **Port 5432 must be free of anything but that container** — if it is not,
say so and stop, do not stop what is holding it.

Before handing back, from your own worktree:

```bash
tools/agent/dispose.sh
tools/agent/stray-processes.sh "$PWD"
```

Note: run those **without a pipe**. `stray-processes.sh` enumerates by working
directory and counts the pipeline it is invoked through, so `dispose.sh | tail`
reports a false stray. Harmless, and it is a known papercut, not a finding.

**Never commit to `main`, never merge, never push.**

## Deliverables

1. Three commits on `feature/m3-tuple-axis`, in task order.
2. A session report with the acceptance block filled in, all three pastes, every
   `Ruling:` line, and **what you could not do**.
