# MEMORY — working state and lessons

**Not a rulebook.** Rules live in `/AGENTS.md`, reasons in
`founder docs/ENGINEERING-DECISIONS.md`, sequence in `founder docs/ROADMAP.md`.
This file holds what those cannot: **where we are**, and **what we learned the
hard way**. It is written by agents, for agents, and it is the thing that has to
survive a compacted chat session.

Read it at the start of a session. Update it at the end of one.

## Curation rules — this file must not become a second rulebook

1. **A lesson that hardens into a rule gets promoted and deleted from here.**
   Move it to `/AGENTS.md` (or the owning package's file) and drop the entry.
   Two places to look up one rule is the drift this project exists to prevent.
2. **Nothing here that is visible in the code.** If `git log`, a test or a code
   comment says it, this file does not.
3. **Keep it under ~200 lines.** When it grows past that, promote or delete —
   never split into more memory files. The cap was 150 until 2026-08-06; it
   moved once, deliberately, and moving it is not the way to fit new content.
4. **Delete what is no longer true.** A stale entry is worse than a missing one.

---

## Where we are — 2026-08-07

**Pre-week 1 and 2 done. Gate 1 and Gate 2 both closed.** Seven workspace
packages. What exists:

| Layer | State |
|---|---|
| `packages/db` | 38 tables, migrations `0001`–`0015`, 60 tests against real PostgreSQL. Seed rebuilds a demo from a clean database with fixed ids |
| `packages/shared` | The API contract, Zod-first: state machine, request/response schemas, money and error shapes, the D52 reason predicate both sides call |
| `packages/calc-engine` | `ICalcEngine` over Univer OSS. Reads formulas with the engine's own lexer. 114 fixtures, 110 pass / 0 mismatch |
| `packages/grid` | Univer UI behind a TIDE-shaped prop API (D47). No Univer type in any exported signature |
| `apps/api` | the whole submission lifecycle, consolidation, time roll-up, event history, **xlsx and PDF export** through pg-boss 12 into MinIO, with retention. Keycloak in production, header context in development only |
| `apps/web` | Vietnamese only. PKCE login, token in memory, runtime `/config.json` from its own origin (D54). nginx serves it and proxies `/api`. The submission screen picks the export format |
| delivery | k3d → registry → Helm → ingress, rerun by CI every push. Proves five things: the API answers, **both export formats download**, a real token is accepted, dev headers are refused, and the SPA's bundle is served as JavaScript |

**Gate 1 closed on CI, native amd64**; table in `founder docs/ROADMAP.md`. Two
things were carried rather than rounded up: Stratum C has **no fixtures**, and
B2 is 10/14.

**Live debts, none recorded elsewhere.** The grid screen is **1,415 kB gzip** on
first load — round 8's −47 % was `dist` size, and those chunks were lazy ones a
Vietnamese user never fetched. Cold load + calc at pilot size is **221 ms** on a
dev M4 against D28's 2–3 s trigger: comfortable, and **not a gate number** — that
comes from production-like infrastructure. (Univer's console noise moved to
`packages/calc-engine/AGENTS.md`, which owns it.)

**Named debt R1-WORKBOOK-STORE.** A publish without `workbookFileId` calls
`writeJson` (`binding.service.ts:533`) into `/app/var/workbooks` — which the
chart mounts `readOnly: true` from a ConfigMap
(`deploy/helm/tide/templates/api-deployment.yaml:42-70`) and never overrides
with `WORKBOOK_DIRECTORY`. So a real author publishing a new template gets a
5xx in the cluster, while the delivery test passes because its fixture supplies
the id and the harness pre-places the file. **D61 settles where these live;
until it lands, no round may treat HTTP authoring as deployable.**

**Two properties worth more than the rounds that produced them.** No token claim
is ever consulted for tenant, entity or role — they come from `app_user`, so the
org structure stays in the model that owns it. And a consolidated figure is
pinned by each child's **own snapshot watermark**, not just its submission id;
pinning the id alone would not hold, because facts are INSERT-only and a later
correction at the same coordinate wins `ordinal = 1`.

**CI is green on all four jobs**, confirmed on `2a5eb89`. Pg-boss is current,
exports expire, columns fit, and PDF ships; R1-WORKBOOK-STORE remains open.

**Next:** two presentation nits, both mine to have missed. The PDF's provenance
labels mix `đơn vị` and `kỳ` with `submission_id` and `approval_timestamp`, so
half the block reads as debug output to a finance reader. And an empty figure
prints as nothing, where the round-25 prototype printed `—` — in an evidence
document, blank is ambiguous between zero, missing and not applicable.

## How we work — what the protocol in `CLAUDE.md` cannot say

**The brief is the failure mode, more often than the agent.** Round 6's shell
spoke document-approval language because the brief never said what TIDE calls
the thing, and asked for a bundled Inter, which is SIL OFL. Round 14's brief
claimed a 2025 fact lands in the default partition; migration 0003 declares
`fact_value_2025`. All mine. When a handback is wrong in a *coherent* way,
suspect the brief first.

**The dev agent checks the repo rather than trusting the brief, and stops when a
rule conflicts** — it refused the OFL font, and answered the partition claim with
the migration instead of working around it. Protect that: write briefs that make
conflicts findable, and say thank you in the review when it happens.

## Lessons — each of these cost real time

**A test that verifies the pieces is not a test of the assembly.** Round 11
shipped 27 green tests and an application that answered only `/healthz` — every
test built its subject by hand, so nothing ever ran the DI container and
nothing noticed the routes were never mounted. `apps/api/test/app.boot.test.ts`
boots the real module graph and asks the router what it mapped. Related, and
the reason the API's constructors name their tokens: `emitDecoratorMetadata` is
a `tsc` feature and esbuild does not implement it, so an inferred parameter is
`undefined` under `tsx` while `tsc`-built tests stay green.

**Code can be right while the sentence beside it lies.** Round 13 retargeted a
demo binding from `CHILDREN`/-1 to `SELF`/0 so the roll-up would have data to
show, and left the row label reading "đơn vị con". The form then presented a
unit's own figure as one consolidated from subsidiaries — no test could fail,
and a finance reader has no way to catch it. When a binding's scope changes,
the label is part of the change. And when a fixture "points at nothing", seed
the missing data; retargeting it at data that already exists deletes the
coverage that made the fixture worth having.

**Run the command the gate runs, not a command like it.** Round 20's web
entrypoint ended in a hardcoded `exec nginx` with no `CMD`, so the image
swallowed its own command line. `docker compose up` was fine — it uses the
default — and every local check passed. CI's smoke test runs
`docker run --rm tide-web sh -c '…'`, which started a web server instead of the
check and sat for twenty-five minutes looking like slowness. An entrypoint that
ignores its arguments is a trap; end it with `exec "$@"`. And a guard that hangs
is not reporting — bound it in minutes so a stall reads as a failure.

**Ask for the thing the user asks for, not a stand-in.** *(The rule is now in
`/AGENTS.md`; what stays here is the example that makes it obvious.)* `/`
returns `index.html` **no matter what the ingress does to a path**, so a
`rewrite-target` that also applied to the SPA rule — rewriting every asset to
`/` — left a blank page in every cluster deploy while the check stayed green.
The proof had to ask for the bundle `index.html` actually names.

**A comparison run on a broken input measures the input.** Round 25's spike
compared LibreOffice against direct rendering and saw the converter produce
`###` and truncated labels. That was never LibreOffice — the probe PDF beside it
renders every Vietnamese label in full. Our own xlsx had `!cols: undefined`, and
`###` is what a spreadsheet shows when a number does not fit. The recommendation
survived on the measurements the defect could not touch, size and CVE surface,
and gained a better reason: the converter exists to inherit a layout and there
was none to inherit. Two things to carry: **when a comparison makes one side
look terrible, check the input before you believe it**, and a spike scoped to
one thing can find a live defect in another — the `###` had been shipping in the
xlsx since round 21, where the fixtures read cell *values* and could not see it.

**A guard names one shape; the content moves to another.** Five times now — a
leak check scanning for diacritics against a name that had none, a licence
blocklist against a package declaring no licence, an allowlist walking
`node_modules` while pnpm's store hid 200 of 253 packages, a string lint reading
JSX while the strings sat in an object literal, an empty stratum printing
`pass=0 mismatch=0` and reading as clean. When adding a guard, ask what shape
the same mistake takes next.

**A gate's expected value must not live in a document.** Round 8's CI read the
architecture fingerprint out of the Gate 1 report with `sed`. Reports get
regenerated as a matter of course, so the pass condition could be rewritten by
regenerating prose. Expected values belong in their own committed file, where
a change shows up alone in a diff — and the comparison belongs in the tool, so
it fails on a laptop too.

**Formatting a number can unalign a column.** Univer's renderer reads `cell.v`,
so display formatting means handing it a *string* — and Univer left-aligns
strings. A money column silently lost its right edge, which is exactly how a
reader spots an order-of-magnitude error. Only visible by opening the app.

**Measure before you conclude — and when the measurement contradicts the code,
measure the instrument.** Three near-miss false findings: `$?` after a pipeline
reads the last command in the pipe, not the one being tested; reading the DOM
immediately after `.click()` reads it before React re-renders; and a round-14
`ResizeObserver` that never fired while the observed node demonstrably changed
width. The third was the *hidden browser pane*, which does not run the
rendering steps that deliver resize callbacks — proved by attaching a control
observer to the same node and watching it not fire either. A control costs one
tool call and is the difference between a finding and a libel. Reviewing rounds
21–23 produced four more: a database seeded at an older migration level, a
container port held by my own compose stack, a stalled `docker pull` I had
caused by interrupting an earlier one, and a compose volume still carrying the
pg-boss 7 schema — plus one control of mine that was itself invalid, because the
"later" correction I moved earlier still lost to the seed row's own timestamp.
**The reviewer's environment is the most common false finding.** Reproduce it
clean before you name it a defect. Twice the reproduction was itself worth
having: it exercised the documented pg-boss upgrade in anger, and it disproved
my guess that the PDF font never shipped in the image.

**Beware identical formulas across fixture suites.** Arithmetic companions
reuse stratum B formula shapes, so a harness looking a case up *by formula
string* silently matches the wrong one — key on case order or id. Twelve
phantom failures, and a good round nearly rejected.

## Open questions with the client

**O12 is Brian's, and he owes it.** PTSC use VNPT or MobiFone; what is unknown
is how their API takes bytes to sign — token or remote, organisation or personal
certificate, one signer or several. It stopped being *"which PDF standard"* once
we saw that question came from our own assumption: the scope says the leader
**approves and signs**, not that a PDF is signed. Signing moves onto
`derivation_snapshot` + the approved facts, so **D20 no longer waits on it**.
The hash chain does not replace a signature — tamper evidence, never legal
non-repudiation.

None of the rest block the current phase. Ask when there is a channel:
**O23** what the `*0.6` consolidation coefficient is · **O24** whether the
duplicated consolidation row really takes the other project's figure (almost
certainly a copy-paste defect, and the strongest business evidence we have) ·
**O25** the daily cash-balance source file · **O26** may the parent force a v2
on an already-approved unit submission · **O27** confirm the noun for a
submission — we chose **"hồ sơ"**, with the rest of the domain vocabulary in
`apps/web/AGENTS.md` · plus the escalated infrastructure set
O3b/O13/O15/O16/O17.

**O28** what `AVG` divides by when child facts are missing: the facts present
(10 and 20 → 15), which suits sparse flow indicators, or the calendar range,
which suits average-balance ones and then needs a further answer on zero versus
carry-forward versus invalid. Nothing seeded uses `AVG`, so nothing changes
until an `AVG` indicator exists.
