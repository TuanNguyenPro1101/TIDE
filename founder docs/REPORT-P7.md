# P7 report — orphaned export objects

Status: complete for F17; F18 remains intentionally unimplemented as required
by the brief and is answered below.

## What changed

`ExportQueueService.processOne()` now tracks whether the deterministic export
file `${exportId}.${format}` was successfully written and whether
`markDone()` completed. If the write succeeded but the row could not be
recorded, it compensates with the existing `ExportFileStore.delete()` method,
logs `export_file_compensated`, and then persists the normal failure state.

If that compensating delete fails, the service emits the distinct
`export_file_compensation_failed` error event and rethrows the delete error
after `markFailed()` succeeds, so pg-boss does not record the handler as a
successful completion. If `markFailed()` itself fails, the existing P4
`export_failure_persist_failed` rethrow remains authoritative. The deterministic
file id is still `${input.exportId}.${claimed.format.toLowerCase()}`; retries
therefore address the same object name.

Rules relied on: D18 (file first, state second), D16 (stateless queue work),
the API queue failure-rethrow rule in `apps/api/AGENTS.md`, and root rule #12
for keeping the change dependency-free. No interface, schema, migration,
repository, or template/binding file-store change was made.

## Watched-red controls

Each source mutation was restored immediately after its failing run.

### Control 1 — compensating delete removed

Mutation: replaced the `fileStore.delete(fileId)` call with a no-op. Command:

```text
pnpm -F api exec vitest run test/export.queue.test.ts -t "deletes a written object"
```

Exit: 1. Verbatim output:

```text
 ❯ test/export.queue.test.ts (12 tests | 1 failed | 11 skipped) 6ms
   ↓ xlsx export queue boundary > selects the PDF generator and persists a PDF file id for a PDF request
   ↓ xlsx export queue boundary > marks a forced generator failure FAILED and exposes that state to status reads
   ↓ xlsx export queue boundary > logs the underlying generator error with its message and stack
   ↓ xlsx export queue boundary > keeps a typed ExportError code in the failed export row and log
   × xlsx export queue boundary > deletes a written object when markDone cannot record the row 6ms
     → promise resolved "Readable{ _events: { …(5) }, …(3), …(2) }" instead of rejecting
   ↓ xlsx export queue boundary > rethrows and reports a compensating delete failure
   ↓ xlsx export queue boundary > rejects when persisting a generation failure fails so pg-boss can retry
   ↓ xlsx export queue boundary > turns a foreign-tenant file lookup into a not-found result
   ↓ xlsx export queue boundary > fails an orphaned RUNNING export after restart but leaves a QUEUED export with its job alone
   ↓ xlsx export queue boundary > schedules retention for quiet hours where the users are, not in UTC
   ↓ xlsx export queue boundary > expires old DONE objects, keeps young objects readable, and preserves file_id in the row
   ↓ xlsx export queue boundary > returns FILE_EXPIRED distinctly from a DONE row whose object is missing

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/export.queue.test.ts > xlsx export queue boundary > deletes a written object when markDone cannot record the row
AssertionError: promise resolved "Readable{ _events: { …(5) }, …(3), …(2) }" instead of rejecting

 ❯ test/export.queue.test.ts:236:56
    234| 
    235|     expect(repository.record).toMatchObject({ state: 'FAILED', fileId:…
    236|     await expect(fileStore.open(`${IDS.exportId}.xlsx`)).rejects.toMat…
       |                                                        ^

 Test Files  1 failed (1)
      Tests  1 failed | 11 skipped (12)
```

### Control 2 — compensating delete failure swallowed

Mutation: disabled the `throw compensationError` path. Command:

```text
pnpm -F api exec vitest run test/export.queue.test.ts -t "rethrows and reports a compensating delete failure"
```

Exit: 1. Verbatim output:

```text
 ❯ test/export.queue.test.ts (12 tests | 1 failed | 11 skipped) 4ms
   ↓ xlsx export queue boundary > selects the PDF generator and persists a PDF file id for a PDF request
   ↓ xlsx export queue boundary > marks a forced generator failure FAILED and exposes that state to status reads
   ↓ xlsx export queue boundary > logs the underlying generator error with its message and stack
   ↓ xlsx export queue boundary > keeps a typed ExportError code in the failed export row and log
   ↓ xlsx export queue boundary > deletes a written object when markDone cannot record the row
   × xlsx export queue boundary > rethrows and reports a compensating delete failure 4ms
     → promise resolved "undefined" instead of rejecting
   ↓ xlsx export queue boundary > rejects when persisting a generation failure fails so pg-boss can retry
   ↓ xlsx export queue boundary > turns a foreign-tenant file lookup into a not-found result
   ↓ xlsx export queue boundary > fails an orphaned RUNNING export after restart but leaves a QUEUED export with its job alone
   ↓ xlsx export queue boundary > schedules retention for quiet hours where the users are, not in UTC
   ↓ xlsx export queue boundary > expires old DONE objects, keeps young objects readable, and preserves file_id in the row
   ↓ xlsx export queue boundary > returns FILE_EXPIRED distinctly from a DONE row whose object is missing

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/export.queue.test.ts > xlsx export queue boundary > rethrows and reports a compensating delete failure
AssertionError: promise resolved "undefined" instead of rejecting

 ❯ test/export.queue.test.ts:269:40
    267|     await expect((queue as unknown as {
    268|       process(jobs: Array<{ readonly data: ExportJobFixture }>): Prom…
    269|     }).process([{ data: exportJob() }])).rejects.toBe(deleteFailure);
       |                                        ^

 Test Files  1 failed (1)
      Tests  1 failed | 11 skipped (12)
```

The positive F17 fixture asserts that the object is gone, the row is `FAILED`
with `file_id = NULL`, the compensation event is logged, and the normal
`export_failed` event is present. The delete-failure fixture asserts both the
distinct error event and the rethrow.

## F18 written answer

### 1. Which call sites can leave an orphan?

- `apps/api/src/binding/binding.service.ts:653-656` writes a generated
  `workbookFileId` (when the caller did not supply one) and then an
  `authoredDocumentFileId`. The database transaction begins at
  `:661` and persists the references at `:667-682`. A transaction rollback or
  commit failure after either successful write leaves that object with no
  `template_version` row pointing at it. If `workbookFileId` was supplied, the
  publish call does not create that workbook object, but it still creates the
  authored object unless the supplied authored id causes the immutable write to
  reject.
- `apps/api/src/template-publish/authoring.service.ts:128-136` writes a fresh
  authored document before `saveAuthoredDocumentFile()` records the id. A
  `NOT_FOUND`, a concurrent publish causing `NOT_DRAFT`, a transaction error,
  or a lost commit leaves the new object unreferenced. The explicit race is:
  save reads `DRAFT`, publish wins, save writes its object, the conditional
  update returns `NOT_DRAFT`, and the service throws at `:144-150`.
- `apps/api/src/template-publish/authoring.service.ts:65-78` has the same
  write/transaction boundary for a newly created empty draft: the row is
  inserted inside the transaction and the authored object is written before
  that transaction commits. A commit failure after the object write can leave
  it orphaned, although this is not the publish/save race described above.

### 2. Is a compensating delete safe?

It is safe only for an object proven to have been newly created by the current
operation and not supplied as an existing reference. The generated workbook id
and generated authored id satisfy that condition under the current immutable
file-store implementations: `writeJson()` rejects an existing preferred id,
and the generated ids are unique. A publish must never delete a supplied
`authoredDocumentFileId`, because that may be the author's saved draft and is
protected by D61.

Even then, a compensating delete after an ambiguous database error has a race:
the database update may have committed while the caller observed an exception.
Deleting on that uncertainty could destroy the only object a committed row
references. The next design must therefore distinguish a definite rejected
transaction from an unknown commit outcome, or prefer a sweep that checks live
references before deleting. F17 is narrower because its file id is deterministic
and the row state/failure path is already the agreed queue boundary; the
template path has the draft/publish reference relationship that makes a blind
delete unsafe.

### 3. What should the interface gain, and is a sweep safer?

`WorkbookFileStore` would need at least `delete(fileId: string)` and an
enumeration operation such as `list(prefix?: string): AsyncIterable<string>`.
A safe reference-based sweeper would also need a data-layer query enumerating
every currently referenced `workbook_file_id` and
`authored_document_file_id`, tenant-scoped, plus an age/grace rule so an object
written by an in-flight publish is not deleted before its transaction commits.
Those changes are Ask first and would touch the data danger zone.

A reference-based sweep is safer than compensating deletion for ambiguous
transaction failures because it can retain any object a committed row still
references, including an author's draft that a publish later reuses. A narrow
compensating delete remains useful for a definitively rejected write, but it is
not a complete F18 solution and must never delete an existing draft reference.

## Required checks

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm -F api test`: exit 0 — 47 files, 257 tests.
- `pnpm -F web test`: exit 0 — 20 files, 116 tests.
- `TIDE_INGRESS_PORT=18080 ./deploy/delivery-test.sh`: exit 0; the required
  delivery path completed and cleaned its disposable cluster and tagged
  images. It emitted two curl timeouts while waiting for the forced-queue
  failure response, then recovered and completed the forced-queue and export
  legs. No F21 failure occurred in this local run.

## Could not do

F18 was not implemented, per the brief and its Ask-first boundary. No browser
leg or `UAT.md` change was applicable.
