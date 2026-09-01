Review `founder docs/BRIEF-F51.md` on `main`, version 1, against
`founder docs/CODEX-REVIEW-PROMPT.md`.

This is the first review round for this brief; there are at most two.

F50 identified the configuration that makes the queued submit path meet the
gate — `pollingIntervalSeconds 0.5` on `work()`, admission 4 — and none of it
can be switched on: the three new variables reach no ConfigMap, no `values.yaml`
and no Compose file, and neither does F49's `DATABASE_MAX_CONNECTIONS`, shipped
one round earlier and forgotten the same way. F51 wires four variables and adds
a guard that enumerates from the environment schema so the next one cannot be
lost silently.

Weigh five things above the checklist.

**First, and hardest: the decision not to raise
`SUBMIT_MAX_CONCURRENT_RECALCULATIONS` to 4.** F50 measured admission 4 passing
at `p95 1,660.581 ms` and admission 2 failing at `3,273.85 ms`, so this decision
is what keeps B1.2's C3 cell open for another round. The brief's reasons are
that nothing has ever measured memory while `values.yaml:43` caps the API pod at
512Mi, that an OOMKill lands in B2.8's still-open stranded-`PROCESSING` hole
rather than merely being slow, and that `database.ts:22-25` already records a
preference for more replicas over bigger ones. **Attack that.** Is the memory
risk real at this workload or is it caution dressed as rigour? Is there a cheap
measurement F51 could take that would let the ceiling rise in the same round
rather than the next one? Deferring a gate by a round is a real cost and I want
it challenged, not accepted politely.

**Second, whether the guard as specified would actually have caught F49.** It
enumerates `apiEnvironmentSchema`'s keys and demands each appear in the
ConfigMap, the Secret, or a named exclusion list. Check the mechanics against
the real files: the ConfigMap is a Helm template full of `{{ .Values... }}`
expressions, the Secret is a template too, and `docker-compose.yml`'s `api`
service uses `${VAR:-default}` interpolation. Can a text-level check read those
reliably, or does it need to render the chart? What wrong answer would it still
accept — a key present but bound to the wrong `values.yaml` path, a key in the
ConfigMap that `api-deployment.yaml` never mounts, a key wired only in Compose?
The brief also asks for a stale-exclusion negative; check that both negatives
can fail for the reason they name.

**Third, the delivery-test leg.** It must enumerate the API pod's environment
from the running pod and assert the four variables carry the chart's values. The
brief points at S5's credential guard as the precedent for the selector walk.
Check that the leg proves what it claims — a ConfigMap key is not evidence a
process read it — and that the watched-red control (change a chart value, leave
the assertion) fails for that reason and no other.

**Fourth, the F45 Q2 risk.** The poll change shortens every `PROCESSING` window
by roughly 1.2 seconds per queued job, and F45 exists because B2 once made the
product faster than that guard's two-second sampling and the guard reddened
while nothing was wrong. The brief says: report it, fill in the detail field,
and do **not** weaken the guard or slow the poll to make it pass. Check that the
instruction is unambiguous, that `F51_VERDICT=DELIVERY_FAILED` is genuinely
reachable without the round looking like a failure, and — on the source — that
the guard applies its own ceiling per case rather than inheriting the chart's,
so no *other* part of it is disturbed by this round.

**Fifth, every claim the brief makes about the repo.** It asserts there is no
`pnpm validate` script and that `validate` is a CI job name; that the guard
should follow `brief-check` / `brief-check:test` with a step near
`.github/workflows/ci.yml:88-103`; that `apiEnvironmentSchema` has 22 keys; that
the four variables are absent from `configmap.yaml`, `values.yaml` and
`docker-compose.yml` today; and that the round changes no file under `apps/` or
`packages/`, with `F51_PRODUCT_SOURCE_UNCHANGED` keyed on an empty
`git diff main...HEAD -- apps packages`. If any is wrong the round stops, and
the cost is mine.

One more thing to check rather than assume: the brief states the deployed values
as poll `0.5`, notify `false`, batch `1`, admission `2`, and asks for the
polling knob's fragility — the sleep returns if recalculation ever gets faster
than about 400 ms — written into the `values.yaml` comment rather than only into
a report. Judge whether that comment belongs there and whether the fragility is
stated correctly against `worker.js:78`.

Background it rests on: `founder docs/BRIEF-F50.md`,
`founder docs/REPORT-F50.md` (including the orchestrator corrections at the
end), `founder docs/PLAN-PoC-Pilot.md` (B1.2, B1.3, B1.5, B2.4, B2.8),
`packages/shared/src/index.ts`, `packages/db/src/database.ts`,
`deploy/helm/tide/values.yaml`,
`deploy/helm/tide/templates/configmap.yaml`,
`deploy/helm/tide/templates/secret.yaml`,
`deploy/helm/tide/templates/api-deployment.yaml`, `deploy/delivery-test.sh`,
`docker-compose.yml`, `package.json`, `.github/workflows/ci.yml`,
`tools/brief-check.mjs` (as the guard-shape precedent),
`apps/api/AGENTS.md`, `AGENTS.md`.
