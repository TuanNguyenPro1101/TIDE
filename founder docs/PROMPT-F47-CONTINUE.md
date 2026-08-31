Continue F47 on your branch `feature/f47-readiness` in the same worktree.
`f9b015a` is accepted as far as it goes. Read this whole note before starting.

**What landed is right, and I checked it rather than taking the report's word.**
`/healthz` is untouched; `/readyz` gates on the live database round trip and on
the submit queue's `unavailable` startup state while the export queue only
reports; the schema carries all three checks in both states and no `lastError`;
the middleware exemption is there and `keycloak-context.test.ts` now covers both
paths; the readiness repository is one twelve-line file and nothing else in
`apps/api/src/data/` moved; the injection tokens are explicit; `app.boot.test.ts`
has the route. `pnpm lint` and `pnpm typecheck` pass on your branch on my
machine. The coordinator hazard is confirmed and correctly left alone.

Stopping rather than claiming unproven legs was the right call. Two corrections
and two pieces of work remain.

**1. The delivery-test legs must be written, even though you cannot run them.**
The brief said so in its Machine section: *"Write the legs either way. If your
machine cannot complete the run, hand back with them written and unrun and say
so."* `deploy/delivery-test.sh` is untouched in your diff. Writing an unrun leg
is not claiming a proof — it is the deliverable, and the run is mine.

Add all three, following the shape of `prove_spa_assets_load` and
`prove_brand_assets_load` already in that file, each with the "what red looks
like" comment those two carry:

- **Proof 2** — fetch readiness through the ingress the way `/api/healthz`
  already is (`deploy/delivery-test.sh:7026`, consecutive variant at `:3327`).
  Require `200`, `status == "ready"`, and all three check fields present. Assert
  the parsed body, never the status alone.
- **Proof 3** — read the deployed Deployment's probe paths from the cluster and
  require exactly `/healthz` for liveness and `/readyz` for readiness. This is
  the leg that catches a round which adds the endpoint and forgets the chart, so
  it must not depend on Proof 2 having passed.
- **Proof 4** — request a missing path on the **web** ingress (no `/api`
  prefix), record that it returns 200 with HTML, then show the readiness leg
  failing on the JSON discriminator rather than passing on that 200.

Register them at the call site beside `prove_spa_assets_load`. Run
`bash -n deploy/delivery-test.sh`. In the report, say plainly that they are
written and unrun.

**2. Proof 1 and Controls 1 and 2 need no infrastructure at all — please run
them.** The report marks Proof 1 `CLOSED_PORT` and `NOT_RUN`, but that method
needs neither Docker nor PostgreSQL: the API boots without a reachable database
by design, which is the whole property under test. Start the built API with
`DATABASE_URL` pointing at a closed local port and record, verbatim:

- `GET /healthz` → 200, and
- `GET /readyz` → 503 with `checks.database.state == "failed"` and both queue
  fields present.

Then the two controls, each restored afterwards, each with its output pasted:

- **Control 1** — make `/readyz` return ready unconditionally and show the 503
  expectation failing.
- **Control 2** — remove `/readyz` from the middleware exemption and show the
  probe path answering 401.

You added the Proof 1 assertion to `.github/workflows/ci.yml` already. Say in
the report whether the closed-port run exercises the same four facts that step
asserts, or where the two differ.

**3. Tell me one fact about your machine, plainly: do you have a Docker
socket?** The brief offered the closed-port method as the fallback for not
having one, and knowing which it is decides who runs what next time. If you do
have one, say so and say what stopped the PostgreSQL your worktree's own compose
project would have provided — the brief asked for that rather than the primary
checkout's.

**4. The full API suite is mine, not yours.** I am running
`pnpm -F api test` on your branch against a real PostgreSQL as you read this, so
do not spend a round-trip on it and do not report `F47_SUITE` from a run that
had no database — mark it `NOT_RUN_BY_AGENT` and I will fill it in. `pnpm lint`
and `pnpm typecheck` are yours and both already pass.

**One question, not a change request.** `PostgresReadinessRepository.check()`
has no statement timeout. Against a closed port `pg` rejects immediately, which
is what Proof 1 exercises; against a blackholed host the query can sit for the
TCP connect timeout while the kubelet gives up at `timeoutSeconds: 3` and marks
the pod not-ready anyway. I believe the observable behaviour is correct and only
a promise is left pending. Say whether you agree, in the report. Do not add a
timeout in this round.

Scope, machine rules and the report format are unchanged from BRIEF-F47.md v2.
Nothing new is authorised: `apps/api/src/submission/` and
`apps/api/src/export/` stay untouched, the coordinator hazard stays reported and
unfixed, and no second file appears under `apps/api/src/data/`.

Before handing back: `pnpm lint && pnpm typecheck`, then
`tools/agent/dispose.sh` from your worktree and the two stray-worker checks in
`AGENTS.md`. Commit to your branch; do not commit to `main` and do not merge.
