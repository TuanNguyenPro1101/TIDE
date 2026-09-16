Implement `founder docs/BRIEF-M6.md`, **version 1**, from its planning commit.

Read the brief in full before writing anything. Also read every document and
package `AGENTS.md` named by the brief. Verify every source citation against
your worktree before acting; if one is stale in a way that changes the work,
stop and report it rather than translating it silently.

Use model **luna**. Work in one isolated worktree and branch created by
`tools/agent/worktree.sh`; record the planning SHA before the first edit. Use
Node `v22.18.0` and pnpm `11.18.0` in every shell. Host port 5432 belongs to an
unrelated PostgreSQL container; use isolated port 15432 for local DB/API tests.

Follow contract-first TDD. For every fixture, write down the wrong
implementation it rejects. Run each required watched-red break against the
focused fixture, restore the source, and rerun green. The report repository is
a line-by-line danger zone: tenant and entity predicates must be present before
every aggregate, not added to the response after a tenant-wide query.

Use the existing report, publisher, workflow, export queue, and delivery
patterns. Do not add a migration, dependency, queue, report framework, fact
write, consolidation path, or second top-level Reports navigation item.

Run the cluster delivery script once only after focused and package gates are
green. Do not keep its cluster or images. Use the Codex integrated browser for
the visual acceptance; do not use Playwright or terminal browser automation.
One named capture proves one visible state.

Ordinary ambiguity gets a documented ruling in this form:
`Ruling: <decision> — <reason> — <cost if wrong>`. Stop only for an Ask-first
boundary, a danger-zone change outside the brief, an internal contradiction,
or a required environment the worktree cannot reach.

Commit the implementation and `founder docs/REPORT-M6.md` on your feature
branch. Update the M6 execution section of `founder docs/UAT.md`. Run
`tools/agent/dispose.sh` before handback. Never merge, never push; only the
founder pushes.
