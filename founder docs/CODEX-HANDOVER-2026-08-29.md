# Codex acting-CTO handover — 2026-08-29

Scope note: the founder supplied `939c54b` as Claude's exact baseline. The
commands below were run on 2026-08-29. There was no engineering round or commit
after that baseline before this handover was authored.

## 1 — Drift from the baseline

There is no pre-handover commit drift. `main` and `origin/main` are both
`939c54b7be1987f4afe4d066cdacf04dac913b11`; the founder had pushed the baseline
merge. The only new repository change is this handover document on the dedicated
`feature/codex-handover-2026-08-29` branch; it is deliberately excluded from the
baseline range below. No round merge or direct implementation commit exists in
the requested range.

```text
$ git log --oneline 939c54b..HEAD
<no output>
$ git rev-parse HEAD origin/main
939c54b7be1987f4afe4d066cdacf04dac913b11
939c54b7be1987f4afe4d066cdacf04dac913b11
$ git status --short                 # primary checkout, before handover worktree creation
<no output>
```

The baseline merge itself is documentation-only. `git show --stat 939c54b`
reports 102 insertions and 27 deletions in `MEMORY.md`, `PLAN-PoC-Pilot.md`,
`UAT.md`, and `REPORT-POC-DEMO-2-2026-08-28.md`; it contains no product file.

## 2 — Rounds run

| Brief | Agent | Verdict | Merged? | Merge SHA |
|---|---|---|---|---|
| None after baseline | None | No round started | N/A | N/A |

Control: `git log --oneline 939c54b..HEAD` returned no output. The only work
after the baseline was read-only verification of the founder's push and CI.
There was therefore no stopped or rejected post-baseline round to conceal.

## 3 — Thresholds and guards

No guard was added, changed, or enabled after the baseline. No threshold moved;
**none loosened**. Consequently there was no new negative fixture to watch red.
This is bounded by the empty `git diff --name-only 939c54b..HEAD` result, not an
inference from test colour.

The governing paused-performance state remains unchanged: F37 Round 2 is
`FAIL` / pilot gate `NO`, and the founder paused further performance work. Check
`MEMORY.md:38-42` and `PLAN-PoC-Pilot.md:128-131`. The p95 `< 2 s`, hard `< 3 s`
limits were not touched.

## 4 — Danger zones and Ask first

No post-baseline file changed, so none of these were touched: `packages/db/`,
`apps/api/src/data/`, `packages/calc-engine/`, consolidation or roll-up,
freeze-on-approve (D6), snapshot pinning (D7), or the audit hash chain (D13).
Control: `git diff --name-only 939c54b..HEAD` was empty.

No Ask-first item arose or was decided after baseline. In particular, Codex did
not decide pilot scope, the submission state machine, approval authority,
security classification, infrastructure topology, or any new dependency. The
still-open scope mismatch is explicit at `MEMORY.md:68-70`; B3.1-B3.8 remain
client/founder decisions at `PLAN-PoC-Pilot.md:145-160`. Codex made no unilateral
Ask-first decision requiring retrospective review.

## 5 — Demo surfaces

Both immutable tags still resolve correctly:

```text
$ git rev-parse poc-demo-1^{} poc-demo-2^{}
e3756574ddad3b60aeb9e9fdf8f523762dfe2a36
84caf1c5f6193b11318b71977bfb87053bbf2e17
```

No merge after baseline changed demo seed, scripts, accounts, periods, template
values, or frozen UAT expectations. Between `poc-demo-2` and `main`,
`git diff --name-only poc-demo-2..main` lists only `MEMORY.md`,
`PLAN-PoC-Pilot.md`, `REPORT-POC-DEMO-2-2026-08-28.md`, and `UAT.md`; the
baseline documentation update aligned the D65/UAT record and explicitly states
that it changed no seed data or UAT value (`REPORT-POC-DEMO-2-2026-08-28.md:58-67`).

PoC 2 remains desktop-only. The mobile findings remain open at
`UX-FINDINGS.md:443-465`; do not convert their presence into a PoC blocker.

## 6 — CI

The founder's push started run
`33142114091` on exact SHA `939c54b7be1987f4afe4d066cdacf04dac913b11`.
`gh run view 33142114091 --json status,conclusion,headSha,jobs` returned:

| Job | Job ID | Result | Duration from timestamps |
|---|---:|---|---:|
| `validate` | `98755002747` | green | 11m05s |
| `images` | `98756678690` | green | 1m54s |
| `Gate 1 fixture and browser parity` | `98756678717` | green | 6m28s |
| `Kubernetes delivery path` | `98756678720` | green | 13m19s |

Run URL: <https://github.com/TuanNguyenPro1101/TIDE/actions/runs/33142114091>.
There was no red run after the stated baseline, so there is no post-baseline
failure log or pod-log diagnosis to report. The run emits non-blocking GitHub
annotations that `actions/checkout@v4` and `actions/setup-node@v4` target
deprecated Node 20 and are being forced onto Node 24; this is maintenance debt,
not a failed job and not a reason to change the frozen demo.

## 7 — What you got wrong

There was no post-baseline brief, implementation diagnosis, threshold, or round
to correct; the empty `git log 939c54b..HEAD` is the control. I did not re-run
the browser acceptance after the founder's documentation push because the
product candidate remained the immutable `poc-demo-2` SHA and its exact-SHA
run `33136668166` was already green (`REPORT-POC-DEMO-2-2026-08-28.md:3-19`). I
did read the new `939c54b` CI result myself; do not misstate that as a second UI
rehearsal.

One evidence limit must remain visible: the final PoC 2 rehearsal downloaded
both formats but did not reopen them in WPS/Preview; that is recorded at
`REPORT-POC-DEMO-2-2026-08-28.md:53-56`. The founder's separate inspection is
not a Codex measurement.

## 8 — Machine state you are leaving behind

`tools/agent/dispose.sh` was run from
`/Users/zik/TIDE-codex-handover-2026-08-29`; it removed no images and did not
touch the shared build cache. The worktree remains open so Claude can inspect
and merge this handover branch, then retire it. The primary `tide` demo stack is
intentionally still running; all five services are healthy. `k3d cluster list`
printed only its header (no cluster). `TIDE_KEEP_CLUSTER` and
`TIDE_KEEP_IMAGES` are unset in the shell.

```text
$ tools/agent/worktree.sh list
/Users/zik/TIDE                            939c54b [main]
/Users/zik/TIDE-codex-handover-2026-08-29 939c54b [feature/codex-handover-2026-08-29]
$ docker compose ls
NAME  STATUS      CONFIG FILES
tide  running(5)  /Users/zik/TIDE/docker-compose.yml
$ ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
<no output>
$ docker compose exec -T postgres psql -U tide -d tide -c "select client_addr, count(*) from pg_stat_activity where application_name='pgboss' group by client_addr;"
 client_addr | count
-------------+-------
 172.19.0.5  |     5
(1 row)
```

That is one `pgboss` client address, not a stray second worker address. The
pool count moved from four at the first capture to five at the final receipt;
the address cardinality, which is the stray-worker control, remained one.

## 9 — What is open, in the order you would do it

1. **Keep a feature freeze through the PoC.** The founder still owns A4.1-A4.3:
   backup video, checked export copies, separate signed-in browser profiles,
   and the physical rehearsal on the actual laptop/projector/network
   (`PLAN-PoC-Pilot.md:105-114`). Do not assign another engineering round before
   the demonstration.
2. **Obtain client/founder decisions before pilot implementation.** Resolve the
   signed-scope mismatch (three units versus intended 17), then B3.2 security
   classification and B3.3 namespace versus separate infrastructure; also name
   the B5.2 data steward and settle B3.1 approval authority. Evidence:
   `MEMORY.md:66-76`, `PLAN-PoC-Pilot.md:145-160,176-184`.
3. **Only after pilot shape and infrastructure are real, resume the founder-
   paused gates:** B1.2/B1.4 measurement on representative x86 infrastructure,
   B1.3 burst 1/5 capacity, and B2.5 a real WAL/PITR restore exercise
   (`PLAN-PoC-Pilot.md:126-143`). No performance round is half-finished; F37-R2
   is a valid FAIL, not an unfinished optimisation.
4. Then brief product gaps from the decided client facts: signature integration,
   multi-level approval/role enforcement, notifications, Data Platform
   integration, and user-managed template authoring
   (`PLAN-PoC-Pilot.md:162-174`).

I agree with the plan's direction. My only operational clarification is to make
the founder's performance pause an explicit authorization gate: B1.2 must not
restart merely because it appears next in the table. The next action is the
physical PoC rehearsal and PTSC decision conversation, because B3.2/B3.3 can
invalidate infrastructure work and the three-versus-17-unit mismatch can
invalidate the intended capacity shape.

## Last — non-code files Codex changed

The baseline acceptance commit `67dd9f5` (merged by `939c54b`) changed:

- `MEMORY.md`
- `founder docs/PLAN-PoC-Pilot.md`
- `founder docs/UAT.md`
- `founder docs/REPORT-POC-DEMO-2-2026-08-28.md`

This handover adds `founder docs/CODEX-HANDOVER-2026-08-29.md`. `git show
--name-only 67dd9f5` is the control for the baseline list. Codex did not edit
`AGENTS.md`, `CLAUDE.md`, `ENGINEERING-DECISIONS.md`, or `ROADMAP.md` in this
handover interval. Claude should re-read the five listed changed files before
writing the next brief.
