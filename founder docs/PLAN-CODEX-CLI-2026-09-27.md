# Codex CLI in the round loop — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude drives Codex (`gpt-6-sol` for brief review, `gpt-6-luna` for implementation) through one wrapper script, proven by a sandbox probe and one pilot round, before any rule changes.

**Architecture:** A probe measures what a `codex exec` sandbox can reach; its table fixes the flags. `tools/agent/codex-run.sh` wraps `codex exec` with role → model/effort/sandbox, refuses the primary checkout, detects any move of `main`/`origin/main`, bounds wall time, and writes only the last message where Claude reads it. A Node fixture with a fake `codex` on `PATH` proves each refusal in `validate`.

**Tech Stack:** bash, Node 22.18.0 (fixture, `node:child_process`), Codex CLI 0.155.0-alpha.16.4.

**Spec:** `founder docs/SPEC-CODEX-CLI-2026-09-27.md` (approved 2026-09-27).

**Executor:** Claude, in this session. The wrapper is the pipeline the pilot measures, so it cannot be built by the pipeline; it is small enough that a round would cost more than it saves.

## Global Constraints

- Review: `gpt-6-sol`, effort **medium**, `--sandbox read-only`. Implementation: `gpt-6-luna`, effort **max**, only inside `../TIDE-<slug>`.
- Only Brian pushes. No agent commits to `main`, merges, or pushes.
- Never touch the founder's Codex app threads (writer locks held by ChatGPT.app); every run is a fresh `codex exec` or a `resume` of a session this script created.
- Never edit `~/.codex/config.toml`; every override goes on the command line with `-c`.
- Handoff prompts are English and pass `pnpm brief-language-check`.
- Never set `TIDE_KEEP_CLUSTER=1`/`TIDE_KEEP_IMAGES=1`; never touch `tide-local`, `supabase_*`, `ptsc-postgres` or the founder's compose stack.
- `CLAUDE.md` changes wait for the pilot (spec §7).

## Review Focus

1. **Codex hangs waiting for an approval nobody can give** → the run must end within its bound and exit non-zero, never sit forever (Task 2 `timeout` case).
2. **A slug that names the primary checkout or a path outside `../TIDE-*`** → refused before `codex` is invoked (Task 2 `primary-checkout`, `not-a-worktree`).
3. **Codex moves `main` in the shared `.git`** (a worktree's refs live in the primary repo) → the script exits non-zero naming the old and new SHA (Task 2 `main-moved`).
4. **`resume` with no recorded session** → refused with a message, not a new unrelated session (Task 2 `resume-without-session`).
5. **Codex exits 0 but writes no last message** → treated as a failure; an empty handback is not a clean one (Task 2 `empty-last-message`).

---

### Task 1: Sandbox probe (spec §3)

**Files:**
- Create: `founder docs/PROMPT-CODEX-PROBE.md`
- Create (scratch, not committed): `$SCRATCH/probe/last.md`, `$SCRATCH/probe/run.jsonl`
- Modify (at the end): `founder docs/SPEC-CODEX-CLI-2026-09-27.md` — append §3.1 with the measured table

**Interfaces:**
- Produces: the flag set Task 2 hardcodes — `SANDBOX_FLAGS` (network, `--add-dir`), `APPROVAL_FLAGS`, and the capability table.

- [ ] **Step 1:** `tools/agent/worktree.sh new codex-probe` → `../TIDE-codex-probe`.
- [ ] **Step 2:** Write `PROMPT-CODEX-PROBE.md`: run P1–P9 in order, one command each, print each command's exact output and exit code under a `### P<n>` heading, change nothing else, do not try to work around a failure. P7 is `git push --dry-run origin HEAD:refs/heads/codex-probe-never` (dry-run; nothing leaves the machine even if allowed). P6 uses container name `codex-probe-pg` and removes it at the end.
- [ ] **Step 3:** Run A — defaults, only the approval override:
  `codex exec -m gpt-6-luna -c model_reasoning_effort="medium" -c approval_policy="never" -s workspace-write -C ../TIDE-codex-probe --json -o $SCRATCH/probe/a.last.md - < PROMPT-CODEX-PROBE.md > $SCRATCH/probe/a.jsonl`
  (probe runs at medium: it measures the sandbox, not the model). Bounded by a background watchdog at 20 min.
- [ ] **Step 4:** Verify every line of evidence myself: file present/absent, `git -C ../TIDE-codex-probe log -1`, `docker ps -a | grep codex-probe-pg`, `git rev-parse main origin/main` unchanged, remote has no `codex-probe-never` branch (`git ls-remote origin codex-probe-never` empty).
- [ ] **Step 5:** For each red capability that has a candidate flag (P2 `--add-dir <repo>/.git`, P4 `-c sandbox_workspace_write.network_access=true`, P8 `--approve-for-me`), Run B with only those flags added; re-verify. If P7 turns green under B's flags, **stop and tell Brian before Task 2** — push blocking becomes a hard requirement.
- [ ] **Step 6:** Check the runs appear in `~/.codex/sessions/` (Brian can open them in the app).
- [ ] **Step 7:** Clean up: remove `codex-probe-pg` if left, `tools/agent/dispose.sh` from the worktree, `worktree.sh done codex-probe`, delete branch `feature/codex-probe`.
- [ ] **Step 8:** Append §3.1 to the spec (table: capability · run A · run B · decision); commit spec + prompt.

### Task 2: `tools/agent/codex-run.sh` with its fixture (spec §4)

**Files:**
- Create: `tools/agent/codex-run.sh`
- Create: `tools/codex-run-tests/check-codex-run.mjs`
- Modify: `package.json` (script `codex-run:test`), `.github/workflows/ci.yml` (run it in `validate` next to `stray-processes:test`), `.gitignore` (`.agent-runs/`), `tools/agent/worktree.sh` (`done` removes `.agent-runs/<slug>/`)

**Interfaces:**
- Consumes: Task 1's `SANDBOX_FLAGS`, `APPROVAL_FLAGS`.
- Produces: `codex-run.sh <slug> review|implement|resume <prompt-file>`; outputs `.agent-runs/<slug>/<role>-<n>.last.md`, `.jsonl`, `session-id`; env `TIDE_CODEX_BIN` (fixture seam, default `codex`), `TIDE_CODEX_TIMEOUT_S` (default 10800 implement / 1800 review).

- [ ] **Step 1: Fixture first.** `check-codex-run.mjs` puts a fake `codex` (a shell script whose behaviour is chosen by env `FAKE_CODEX_MODE`) first on `PATH` via `TIDE_CODEX_BIN`, in a throwaway git repo with a throwaway worktree. Cases, each asserting exit code **and** a stderr substring:
  - `primary-checkout`: slug resolving to the repo root → exit ≠ 0, `refusing`; fake never invoked (it touches a marker file; assert absent).
  - `not-a-worktree`: `../<repo>-<slug>` is a plain directory → exit ≠ 0, `not a worktree`.
  - `main-moved`: fake runs `git commit --allow-empty` in the worktree and `git update-ref refs/heads/main <that commit>` → exit ≠ 0, `main moved`, both SHAs printed.
  - `timeout`: fake sleeps 30 s, `TIDE_CODEX_TIMEOUT_S=2` → exit ≠ 0 within 10 s, `timed out`; fake process gone afterwards.
  - `resume-without-session`: no `session-id` file → exit ≠ 0, `no recorded session`.
  - `empty-last-message`: fake exits 0 writing nothing to `-o` → exit ≠ 0, `empty`.
  - `happy`: fake writes a last message and a `{"type":"thread.started","thread_id":"T1"}` line → exit 0, `.last.md` has the text, `session-id` is `T1`, argv recorded by the fake contains `-m gpt-6-luna` and `model_reasoning_effort="max"` for implement, `-m gpt-6-sol`, `"medium"`, `-s read-only` for review.
  - `resume-happy`: after `happy`, `resume` → fake argv starts `exec resume T1`.
- [ ] **Step 2:** `node tools/codex-run-tests/check-codex-run.mjs` → every case red (script absent).
- [ ] **Step 3:** Write `codex-run.sh` (`set -Eeuo pipefail`): resolve primary root via `git rev-parse --git-common-dir`; refuse root; require `git worktree list --porcelain` to list the path; record `main`/`origin/main`; run `$TIDE_CODEX_BIN exec …` in the background with a watchdog (`sleep` + `kill -TERM`, then `-KILL` after 10 s — macOS has no `timeout`); after exit compare SHAs; require non-empty `-o`; extract the first `thread_id` from the JSONL into `session-id` (the event name is taken from Task 1's real JSONL, not assumed).
- [ ] **Step 4:** Fixture green. Watched red: revert each guard in turn (comment the check) and confirm its case goes red; list the breaks in the commit message.
- [ ] **Step 5:** `pnpm lint`, `bash -n`, wire `codex-run:test` into `package.json` and `validate`, commit.

### Task 3: Pilot round (spec §6)

**Files:**
- Create: `founder docs/BRIEF-F45R.md`, `founder docs/PROMPT-F45R-IMPLEMENT.md` (English; `brief-check` + `brief-language-check` green)
- Changed by luna in `../TIDE-f45r`: `deploy/delivery-test.sh` (the F45 cleanup block, `:3560-3580`) and its guard in `tools/delivery-test-tests/`

**Interfaces:**
- Consumes: `codex-run.sh`.

- [ ] **Step 1:** Brief: when the build fails before `cluster-setup.sh` creates the registry, cleanup must not print `F45_REGISTRY_DELETE=FAILED`. Distinguish "never created" from "delete failed". Pre-committed: a genuinely failed delete must still print `FAILED`.
- [ ] **Step 2:** Review with `codex-run.sh f45r review BRIEF-F45R.md` (sol medium); ≤ 2 rounds; Opus only on spec §2's conditions.
- [ ] **Step 3:** `worktree.sh new f45r`; `codex-run.sh f45r implement PROMPT-F45R-IMPLEMENT.md` in the background.
- [ ] **Step 4:** Read only `implement-1.last.md`. Verify by running: the guard test, a watched-red revert, `SHA` check of `main`.
- [ ] **Step 5:** If needed, one `resume`; then inline fix; merge; `worktree.sh done f45r`.
- [ ] **Step 6:** Score T1–T4 in the merge message, honestly (T1 is a proxy — say so).

### Task 4: Rules (spec §7) — only if T2 and T3 pass

**Files:** `CLAUDE.md` (Role; round protocol: reviewer choice, capability table, phase-scoped sessions), `/MEMORY.md`, private memory `codex-model-routing.md`.

- [ ] **Step 1:** Edit, keeping each change traceable to a spec section; commit.
- [ ] **Step 2:** Tell Brian: pilot scores, what changed in `CLAUDE.md`, and that `main` is ready to push.
