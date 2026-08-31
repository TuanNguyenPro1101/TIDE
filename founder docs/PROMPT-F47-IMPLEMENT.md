Implement `founder docs/BRIEF-F47.md`, version 2, on `main`.

Read `AGENTS.md` and `apps/api/AGENTS.md` first, then the brief in full. v1 of
this brief contradicted `apps/api/AGENTS.md` and a review caught it; if v2
contradicts either file, stop and say so rather than choosing one — a correct
stop is the outcome we most want, and the cost of it is mine, not yours.

Work in your own worktree:

    tools/agent/worktree.sh new f47-readiness

The round adds `GET /readyz` to the API, moves only the Helm readinessProbe to
it, and leaves `/healthz` exactly as it is. The brief fixes eleven decisions;
implement them rather than redesigning them. Four of them are the ones rounds
usually get wrong:

- the database round trip goes in **one new file** under `apps/api/src/data/`,
  which is a danger zone — that file is the only thing you may add there, and
  nothing else in that directory may be touched;
- the queue fields are named `startup`, because `getStatus()` never changes
  after boot and the endpoint must not imply otherwise;
- `lastError` is never serialised — it is a raw pg-boss string on an
  unauthenticated route;
- `/readyz` needs the same middleware exemption `/healthz` has, or every probe
  gets 401 and the pod never becomes ready.

Four proofs and four controls are specified, and each control must be watched
going red with its output pasted. Proof 3 — reading the deployed Deployment's
probe paths — exists because an ingress request proves the endpoint answers, not
that the kubelet uses it; do not collapse it into Proof 2.

The brief names a real defect in `submit-coordinator.service.ts` that this round
must **report and not fix**: the `submission` state machine is Ask first.
Confirm it, put it in the report with its line numbers, and leave it alone.

Two acceptance legs may need a Docker socket and a k3d delivery run. If your
machine cannot provide either, write the legs, say plainly that they are unrun,
and hand back — I will run them. Do not work around a blocked acceptance, and
never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Before handing back: `pnpm lint && pnpm typecheck && pnpm -F api test`, then
`tools/agent/dispose.sh` from your worktree and the two stray-worker checks in
`AGENTS.md`. Do not commit to `main` and do not merge; leave your work committed
on your branch.

Report to `founder docs/REPORT-F47.md` in the format the brief specifies, machine
-readable block first, ending with what you could not do.
