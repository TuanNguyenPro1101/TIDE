# PROMPT — fixture round (English handoff)

You are implementing one scoped round in your own worktree. Read `AGENTS.md` and
the `AGENTS.md` of the package you touch before starting.

## Scope

Add a guard under `tools/` and its negative fixture. Touch only the guard, its
fixtures, the test runner, `package.json` scripts and the CI step that runs it.

## Rules that apply

- Machine-enforced guards ship with a negative fixture watched to fail (AGENTS.md).
- A guard's expected value lives in a committed file, the comparison in the tool.
- Surgical changes: every changed line traces to the request.

## Acceptance

- `pnpm lint && pnpm typecheck` pass.
- The new guard passes on the real tree.
- The test runner drives the guard against each fixture directory and asserts the
  exit code, and at least one case has been watched red before commit.

## Quoting the product

The product UI is Vietnamese, so quoting a visible string such as "Gửi duyệt" or
"Kỳ báo cáo" in an otherwise-English prompt is fine and must not trip the check.

## Report back

State what changed, which rule IDs it relies on, and what you could not do.
