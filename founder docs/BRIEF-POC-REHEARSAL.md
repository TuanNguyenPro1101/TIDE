# Brief PoC-R1 — rehearse the frozen demo through ordinary browser interaction

One read-only rehearsal. No product change, no fixture change and no report
committed to the repository. This round proves the frozen PoC as a person will
operate it on the founder's Mac.

## Revision and current proof

- The frozen tag is `poc-demo-1`; its commit is
  `e3756574ddad3b60aeb9e9fdf8f523762dfe2a36`.
- GitHub CI is green on all four jobs for current `main` `7d09832`, run
  `32742552955`. That is delivery evidence, not this browser rehearsal.
- Run the application from a worktree whose `HEAD` is the frozen tag commit,
  not from `main`. The current `main` has later documentation and CI tooling;
  an exact frozen-SHA rehearsal must not rely on a byte-equivalence claim.
- At brief time there are no running containers, no stray API process, and
  ports 5432, 8080, 8081, 9000 and 18080 are free.
- The host currently reports Node `24.15.0`. The repository `.nvmrc` and demo
  images pin `22.18.0`; `demo-up.sh` uses the image runtime and its preflight,
  so do not claim the host itself is on Node 22.

Before starting, read in this order:

1. `/Users/zik/TIDE/AGENTS.md`
2. `/Users/zik/TIDE/CLAUDE.md`
3. `/Users/zik/TIDE/MEMORY.md`
4. `/Users/zik/TIDE/founder docs/UAT-E2E-CONSOLIDATED.md`
5. `/Users/zik/TIDE/founder docs/REPORT-UAT-E2E-2026-08-24.md`

Those two UAT references do not exist at the frozen tag. Read the current
absolute files above and verify their SHA-256 first:

```text
427e4a843abf91e426ad6631bac0536ca86001380bd01b47d369441521da60eb  UAT-E2E-CONSOLIDATED.md
663749df4b756dd3cd4fb685341f200f20bbb1469f9dd4c6983964dcf1a8aa9f  REPORT-UAT-E2E-2026-08-24.md
```

If either differs, stop: the execution contract moved after review.

The UAT document owns the A–E business path, input figures, expected values and
stop conditions. This brief overrides only its **Setup**, **Captures** and
**Machine** sections: use the frozen-tag worktree, evidence outside the repo,
and the interaction contract below.

## What this round proves

Walk Parts A–E of `UAT-E2E-CONSOLIDATED.md` from a clean demo database:

1. all three child units enter distinct receipts/payments, are reviewed and
   returned by the parent, resubmit, and approve their own submissions;
2. the parent's own `UNIT` submission is approved;
3. consolidation refresh pins all three child versions and B35 reads exactly
   `7.000.000.000`;
4. the parent submits, reviews and approves the consolidated submission;
5. liquidity reads `Đơn vị đã báo cáo 4 / 4` and March total
   `1.571.002.024 VND`;
6. `DEBT_PLAN` for UNIT_A reads B4 `4.910.998.990` and B6 `89.002.023`;
7. provenance on `CASHFLOW_DEMO!B26` shows `closing-balance`;
8. Excel and PDF are exported through the visible UI and opened in real desktop
   applications;
9. the progress board is switched through its visible period control to March
   and reads 5 approved and 5 overdue.

This round does **not** prove pilot performance, D65 enforcement, projector
quality or meeting-room networking unless those physical resources are actually
present and observed. Name an unavailable physical leg `NOT VERIFIED`; do not
turn laptop evidence into a projector or network claim.

## Human interaction contract — mandatory

Use the **Codex in-app Browser** for the complete application path.

Follow the installed Browser skill exactly. Its documented runtime bridge is
required and allowed as transport for Browser and Computer Use actions; it is
not permission to run arbitrary page scripts or mutate application state.

- Use visible click, scroll and typing actions on the controls a user sees.
  Locating a visible control by its accessible name is allowed; the resulting
  operation must still be a click or keystroke on that control.
- Start at the printed demo URL and navigate through the UI. Do not deep-link to
  feature routes to skip navigation.
- Change roles through visible logout/login screens. Do not clear auth storage,
  inject tokens or manufacture browser profiles. The founder owns A4.3 and will
  prepare persistent profiles separately.
- Type every figure into the real Univer editor with the keyboard. Do not patch
  application state, call an autosave function or write facts directly.
- Use screenshots and accessibility snapshots only to observe and record what
  is visible.

Forbidden as acceptance shortcuts:

- Playwright CLI, `page.evaluate`, DOM JavaScript, direct React handler
  invocation or any arbitrary script executed through the Browser bridge;
- HTTP/API calls to create, edit, transition, refresh, approve or export a
  submission;
- SQL, database consoles, seed edits or container-side data mutation;
- clicking by guessed coordinates without first confirming the visible target;
- treating an API response, log line or DOM value as evidence for what the user
  sees.

For E3 only, use the installed Computer Use skill to open the downloaded Excel
and PDF in WPS Office and Preview through visible native-app interaction. Use
its documented bridge and accessibility/click actions; do not substitute
AppleScript, shell-open automation or filesystem parsing for the visible app.

If an interaction cannot be completed through normal visible controls, stop
that step and report the blocker. A programmatic workaround would invalidate
the rehearsal.

## Setup

The orchestrator prepares `/Users/zik/TIDE-poc-rehearsal` on branch
`feature/poc-rehearsal`, rooted at the frozen tag. From that worktree, first
prove the revision and cleanliness:

```bash
git rev-parse HEAD
git rev-parse 'poc-demo-1^{commit}'
git status --short
```

The two SHAs must be identical and status must be empty. If not, stop.

Then start the stack:

```bash
./tools/demo-up.sh
```

Record the printed URL, the URL actually opened, the printed accounts/periods,
and the `/healthz` body. It must contain the frozen revision `e375657`; a 200 or
a generic TIDE service body without that exact revision is not enough to
distinguish a stale server.

Do not toggle Wi-Fi, VPN or display settings. You may record whether an external
display is present and the browser viewport used, but do not inspect or report
SSID, passwords or other network identifiers.

## Execution controls

- Use `CASHFLOW_DEMO`, period `2026-03`, and the exact fixture values in the UAT
  document. Do not alter them mid-run to make another control fire.
- For the parent's own UNIT submission, enter B7 `8000000` and leave B8 and the
  other receipt/payment inputs blank, i.e. zero contribution. The expected
  March liquidity total depends on that explicit fixture state.
- The UNIT_B and UNIT_C empty-comment control is expected not to fire because
  those fixtures are above the minimum buffer. Record this known fixture limit.
- Before consolidation refresh, record the pinned and missing lists. After the
  refresh, all three child units must be pinned at version 1 and the missing
  list must be empty.
- Reconcile the 7-billion consolidation and the March liquidity total visibly;
  a matching state label without the numbers is not a pass.
- Export through the UI. New artefacts may remain in Downloads for the founder,
  but must not be copied into the repository or counted as the founder's staged
  A4.2 files.
- Do not open developer tools or use the network panel as acceptance evidence.

## Evidence

Save evidence outside the repository under:

```text
/Users/zik/Downloads/tide-poc-rehearsal-2026-08-25/
```

One screenshot per claimed step, named for what is visible. Do not reuse one
image for multiple steps unless the single frame genuinely shows every claimed
result. If a step cannot be captured, create no substitute image; report it as
`NOT CAPTURED` with the reason.

For every screen claim, record:

- account and role;
- entity, template and period;
- browser viewport in pixels;
- visible expected value and visible observed value;
- screenshot filename.

The founder will separately prepare the two staged exports, four persistent
browser profiles and the physical-room rehearsal. Do not claim those A4 tasks
complete on his behalf.

## Stop conditions

Stop and hand back without fixing if any existing UAT stop condition fires, or
if any of these occurs:

- HEAD is not the frozen tag commit;
- the demo stack does not come up cleanly;
- ordinary mouse/keyboard interaction cannot complete a required step;
- role switching requires token/storage manipulation;
- the visible result differs from the written expected number or state;
- evidence would require API, database, DOM or test-harness substitution.

A stopped round with exact evidence is a valid result. Do not soften an
expectation to continue the story.

## Hard boundaries

- No source, documentation, config, fixture, seed, migration, dependency or
  threshold change.
- No commit, merge, push, tag move or branch retargeting.
- Do not begin F31 or D65.
- Do not run `deploy/delivery-test.sh`; it competes for port 8080 and is already
  green in CI.
- Do not delete, overwrite or rename the founder's existing Downloads.
- Do not use `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

## Cleanup

From the frozen-tag worktree:

```bash
docker compose exec -T postgres psql -U tide -d tide \
  -c "select client_addr, count(*) from pg_stat_activity where application_name='pgboss' group by client_addr;"
./tools/demo-down.sh
tools/agent/dispose.sh
git status --short
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

Run the pg-boss query while PostgreSQL is still up. Exactly one client address
is acceptable; two means another worker can consume jobs, so stop and report.
Then tear down. The final status must be clean and no API process may remain.
Report cleanup failure instead of escalating to a broader deletion command.

## Handback

First line: `PASS`, `PARTIAL` or `FAIL`.

Then report:

1. exact SHA, demo URL and viewport;
2. one row per A–E step: expected, visible observed result, screenshot;
3. B35, liquidity 4/4 plus March arithmetic, DEBT_PLAN B4/B6, provenance,
   export-open and progress-board results;
4. confirmation that every TIDE web action used Codex Browser click/typing,
   E3 native-app actions used Computer Use visible interaction, and no shortcut
   from the forbidden list was used;
5. physical display/network legs as verified or `NOT VERIFIED`;
6. every deviation, missing capture and thing not done;
7. cleanup and final git status.

Do not call the result perfect unless every application step passed through
visible human interaction, every claimed screenshot exists and cleanup is clean.
