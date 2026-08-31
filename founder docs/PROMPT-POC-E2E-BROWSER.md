Walk the whole PoC demo story in a browser and report, step by step, what you
actually saw. Use your own browser tooling. Do not change any source file.

**What this is, and what it is not.** This proves the *script* matches the
*product*: that every witness A2 promises is on screen at the SHA we will demo
from. It is **not** A1.3. A1.3 is the founder walking the same story on the
actual demo machine, projector and network, and nothing you do here replaces it —
the last time a script's success path went unwalked on the real machine it
carried seven defects, including probes hitting `127.0.0.1:8080` while the script
printed `localhost:8080`, two different addresses on macOS. Say in your report
that the machine/projector/network leg is untested.

## Machine

Node `22.18.0` through `fnm`, in every shell including a background one:

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v   # must print v22.18.0
```

Check out the frozen demo SHA and work there, not on `main`:

```bash
git worktree add ../TIDE-poc-e2e poc-demo-2
cd ../TIDE-poc-e2e && git rev-parse --short HEAD   # must print 84caf1c
```

Bring the stack up with the wrapper, not by starting services yourself:

```bash
./tools/demo-up.sh
```

It builds, resets, issues two periods, preflights, then prints the URL and the
logins. **Expect exit `0`, every preflight line `PASS`, and twenty submissions
across two periods, all `DRAFT`.** If it refuses because the derived period falls
outside `working_calendar`, stop and report that — the refusal is correct and
inventing 2027 holiday dates is not your call.

**Open the address the script prints, character for character.** On macOS
`localhost` and `127.0.0.1` are not the same address, and a stale server on the
other one will answer with a status code that looks fine. If in doubt, check the
page body, not the status.

Logins are `parent-demo`, `unit-a-demo`, `unit-b-demo`, `unit-c-demo`, all with
password `tide-demo-password`. These are throwaway demo accounts on a local
stack; you are authorised to sign in with them and with nothing else.

Use a **desktop viewport of 1440×900**. The SPA is accepted for desktop only, and
a narrower pane changes row counts and truncation — a previous round reported a
truncated action and three visible rows that were both artefacts of an 800px
pane.

## What to walk

`founder docs/UAT.md` is the authority for the steps and their witnesses; it was
brought level with this SHA on 2026-08-28. Walk it in order, and treat
`founder docs/PLAN-PoC-Pilot.md` §A2 as the running order the founder will use on
the day. Where the two disagree, **report the disagreement** rather than picking
one — a script that describes a product two rounds old sends the founder hunting
for defects that are really documentation.

Nine things matter most, because each is a place a green suite has been wrong
before:

1. **The sign-in card renders whatever brand mark that SHA carries, and not a
   broken-image icon.** nginx answers a missing static file with `index.html` and
   a **200**, so an asset that never shipped is a broken image and no status code
   says why — that is the failure to look for. **Do not expect the full TIDE
   lockup on a tag frozen before 2026-08-31**: the logo landed on `main` at
   `4460c20` on that date, and the 2026-08-31 walk correctly reported the old
   blue `T` square on `poc-demo-2` because the tag predates it. The first version
   of this document asked for the lockup and the frozen tag in the same breath,
   which is a contradiction the round had to spend effort on. Check the SHA you
   are on before deciding which mark is right.
2. **A unit can type a number and it survives.** Type into a receipt or payment
   line, watch autosave, reload the page, and confirm the figure is still there.
   Four CI jobs were green while `Number("1.000")` was `1` and
   `Number("1.000.000")` was `NaN`; a guard that never presses a key cannot see
   this product's core interaction.
3. **The computed cells move when the typed cells move** — section subtotals, net
   movement, closing balance, funding need against the minimum cash buffer.
4. **The minimum-cash explanation is demanded**, naming the month, and the submit
   is refused until it is given.
5. **Submit and approve as all three units**, then `Làm mới dữ liệu hợp nhất` as
   `parent-demo`, then submit and approve the consolidated. D65 must **block**
   the consolidated submit before the refresh and allow it after; both halves are
   the demonstration, so capture both.
6. **`DEBT_PLAN` is empty until the cash-flow approval happens, and populated
   after.** That link is the point of the second form. If it already holds
   figures before the approval, stop and report it — it would mean something
   seeded a forecast closing.
7. **Provenance and cell history** open and name a real actor and time.
8. **Both exports download and open** — `.xlsx` and `.pdf` — and the PDF is not
   an error page renamed. Check the first bytes if you are unsure.
9. **The report screen and the dashboard** show the figures the units just
   approved, not zeros.

## How to report

`founder docs/REPORT-POC-E2E-<date>.md`, machine-readable block first:

```
POC_E2E_SHA=<git rev-parse --short HEAD>
POC_E2E_DEMO_UP=PASS|FAIL
POC_E2E_STEPS_WALKED=<n>/<total>
POC_E2E_STEPS_FAILED=<ids, or NONE>
POC_E2E_UAT_DISAGREEMENTS=<ids, or NONE>
POC_E2E_LOGO=PASS|FAIL
POC_E2E_TYPED_NUMBER_SURVIVES=PASS|FAIL
POC_E2E_D65_BLOCKED_BEFORE_REFRESH=PASS|FAIL
POC_E2E_DEBT_PLAN_EMPTY_BEFORE_APPROVAL=PASS|FAIL
POC_E2E_EXPORTS=PASS|FAIL
POC_E2E_MACHINE_PROJECTOR_NETWORK=NOT_TESTED
```

`POC_E2E_MACHINE_PROJECTOR_NETWORK` is `NOT_TESTED` in every run of this
document. It is the founder's leg.

**One capture per step, named for the step it shows.** A screenshot filed under a
step it does not show is worse than a missing one: it turns a gap somebody could
have closed into a claim somebody has to disprove. If a step cannot be captured,
name the file `-not-captured` and say why — that is a good outcome, and the round
that did it found a real defect the round that faked it missed.

**Rule rather than stall on ordinary ambiguity.** If the script and the product
disagree in a way you can settle — a label reworded, a witness that moved one
row — decide it, and write
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>` in the report.
Stop and ask only for something irreversible, something outside this worktree, or
a step so broken that every reading is a guess.

Report what you could not do. A step that fails, reported clearly, is a good
outcome; a step made to pass is not.

## Before you hand back

```bash
./tools/demo-down.sh
```

Then check no API process of yours is still running and that only one `pgboss`
client address remains — the two commands are in `AGENTS.md`. A `pnpm -F api dev`
left behind becomes a second queue worker and has cost this project three rounds.

Remove the worktree when the report is written:

```bash
cd .. && git worktree remove TIDE-poc-e2e
```

Do not commit to `main`, do not merge, and do not push.
