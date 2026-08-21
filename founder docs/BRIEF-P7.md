# Brief P7 — objects that no row points at

One round, one worktree, one branch. Register items **F17** and **F18**: files
written to object storage that nothing can find afterwards.

Neither loses a figure. Both leave storage growing with objects that no query,
no retention job and no operator can enumerate — on a customer's own
infrastructure, for years.

---

## Revision and machine state

Branch from `main` as you find it; `origin/main` is `fad5677`.

**CI is red** on `Kubernetes delivery path` for F21 — a recalculation that
outran the 30-second `statement_timeout` on the runner. That is P5's subject,
not yours. Do not push.

Measured today: lint and typecheck clean, `pnpm -F api test` 255, `pnpm -F web
test` 116. Ports 8080, 8081, 5432, 9000 are free. `pnpm -F api test` needs
PostgreSQL on 5432 — `docker compose up -d postgres` from the primary checkout;
the integration files create and drop their own databases.

---

## F17 — an export whose row failed keeps its object

`apps/api/src/export/queue.service.ts` writes the file first and records the row
second, on purpose:

```ts
// File first, state second: a DONE row always has a readable file (D18).
await this.fileStore.write(fileId, contents);
await repository.markDone(input.exportId, fileId);
```

That ordering is right and must stay. What is missing is the other branch: if
`markDone` throws, the row becomes `FAILED` and the object stays. Retention
cannot reach it — `findDoneBefore` (`apps/api/src/data/export.repository.ts:93`)
selects only `state = 'DONE' AND file_id IS NOT NULL`, so a `FAILED` row's
object is invisible to the only thing that deletes anything.

**The good news, and it decides the scope**: `ExportFileStore`
(`apps/api/src/export/types.ts`) already has `delete(fileId)`. A compensating
delete needs no interface change and no repository change.

What the fix needs:

- when the row cannot be recorded after a successful write, delete the object
  it just wrote, and say so in the log;
- if the compensating delete **also** fails, that must be reported, not
  swallowed — this is the same shape as F14, one layer down, and F14's lesson
  was that a `catch` whose whole body is a log is how a failure disappears;
- the export id is a deterministic file id (`${exportId}.${format}`), so a retry
  overwrites rather than accumulating — check that this is still true before you
  rely on it, and say so either way.

**Not in scope**: a sweep for objects orphaned by a process that died between
the two statements. That needs listing, and listing is the subject of F18 below.
Say in your report whether you think it is still needed once the compensating
delete exists.

---

## F18 — the same shape in the template path, and it is Ask first

Publishing writes two objects before its database transaction
(`apps/api/src/binding/binding.service.ts:652`), and saving an authored document
writes a new object before updating the row
(`apps/api/src/template-publish/authoring.service.ts:128`). A rollback after the
write, or a save that loses a race with publish and answers `NOT_DRAFT`, leaves
an object with nothing pointing at it.

And here is the fact that makes this different from F17:

```ts
// apps/api/src/binding/types.ts
export interface WorkbookFileStore {
  readJson(fileId: string): Promise<unknown>;
  writeJson(workbook: unknown, preferredFileId?: string): Promise<string>;
}
```

**No delete. No listing.** There is nothing to call, so this cannot be fixed the
way F17 can. Widening that interface changes the template/binding layer, which
is **Ask first** — and it also touches D61 and the rule that a rejected publish
must never destroy the author's saved draft, which is exactly the kind of thing
a compensating delete could get wrong.

**So: do not implement F18.** What this round owes it is a written answer to
three questions, in the report:

1. Which call sites can actually leave an orphan, with `file:line` and the
   sequence that produces one.
2. Whether a compensating delete is safe there at all, given that a publish can
   legitimately reference an object an earlier save created — deleting on
   rollback must not delete a file the draft still needs.
3. What the interface would have to gain, and whether a reference-based sweep
   would be safer than a compensating delete.

That answer is the deliverable. It is what lets the next round be briefed
without guessing.

---

## Acceptance

- A fixture where `markDone` throws after a successful write: the object is
  deleted and the failure is reported. Watched-red: remove the compensating
  delete — must fail.
- A fixture where the compensating delete **also** throws: it is reported, not
  swallowed. Watched-red: swallow it — must fail.
- The existing export fixtures stay green, including P4's rethrow behaviour
  (`export.queue.test.ts`). If the compensating delete changes what the handler
  throws, say so explicitly — pg-boss's retry behaviour depends on it.

Then `pnpm lint`, `pnpm typecheck`, `pnpm -F api test`.

No browser leg, no `UAT.md` change. Run the delivery test once on
`TIDE_INGRESS_PORT=18080`; it is currently expected to fail on the forced-queue
leg for F21, so report **where** it failed and confirm it is that leg.

---

## Ask first

Any change to `WorkbookFileStore` or `IFileStore` · anything in
`apps/api/src/data/` · a new dependency · a schema or migration · anything that
could delete a file a draft still references.

## Reporting

What changed, the rule IDs, every control's output, the F18 written answer, and
**what you could not do**. Commit on your own branch; do not commit to `main`,
do not merge, do not push. Before handing back: `tools/agent/dispose.sh`, and
`ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep`.
