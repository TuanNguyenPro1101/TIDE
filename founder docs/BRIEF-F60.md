# BRIEF-F60 — the ServiceAccount token nobody asked for

**Version 1.** Package: `deploy`.
Rules that bind: `AGENTS.md` R1, R3, D13, and the delivery-test rule.

## Revision

This is **v1**, written against `poc-demo-3` = `ae52a83` on `main`. CI is green on
all four jobs at `ec49151` (run `33756325138`).

**Run `git rev-list --count origin/main..HEAD` yourself** rather than trusting a
number here.

## Why this round exists

`deploy/helm/tide/templates/api-deployment.yaml` sets a pod `securityContext` and
a container `securityContext`, and **never sets `automountServiceAccountToken`**.
Kubernetes therefore mounts the default ServiceAccount's token into the API
container.

The API does not call the Kubernetes API. It has no reason to hold a credential
for it. S5 already removed the privileged database credential from the pod
environment and proved it by privilege; this is the same argument about a
different credential, and it is the one left standing — S5's own decision record
says so, in the words *"a ServiceAccount token is still mounted"*.

It is small. It is worth doing now because **B3.2 — the security classification —
is out with PTSC**, and an unnecessary mounted credential is the kind of finding
that comes back as a condition at exactly the wrong moment. Half a round before
the answer arrives is cheaper than a remediation after it.

## Scope

**1 — Turn it off, at the level that is hardest to undo by accident.** Set
`automountServiceAccountToken: false`. Decide whether that belongs on the Pod
template, on the ServiceAccount, or both, and **say why in the report** — they
fail differently when someone later adds a second workload.

**2 — Prove it on a running pod, not in the rendered chart.** A rendered
template proves the chart; it does not prove the kubelet honoured it. The
delivery test already walks API pods by selector
(`delivery-test.sh:3232`) and already reads the deployed Deployment for its probe
paths — follow that shape. The proof is that the token path is **absent inside
the container**, checked in the container.

**3 — A watched-red negative.** Remove the setting, run the leg, watch it fail,
restore. A guard nobody has seen go red is not a guard.

**4 — Check the other workloads while you are there, and report rather than
fix.** The web container and any job or init container in the chart have the same
default. Say in the report which ones mount a token today and which you changed.
If turning it off anywhere else is more than the same one-line change, **stop and
say so** rather than widening the round.

### Out of scope

`apps/`, `packages/`, migrations, RBAC changes, adding a dedicated ServiceAccount
with roles, anything about `runAsNonRoot` or the rest of the pod security posture.
This round removes one unnecessary credential; it is not a pod-hardening project.

## What must not become possible

- **The API pod holds a Kubernetes token it never uses.** The leg must fail if
  it does.
- **The chart says one thing and the pod does another.** Assert inside the
  container, not on the rendered YAML.
- **Anything that worked stops working.** The full delivery test must pass, not
  only the new leg.

## Acceptance — machine-readable block first

```
F60_VERDICT               = PASS | FAIL | INCOMPLETE
F60_SET_WHERE             = pod template | service account | both, and why
F60_PROVED_IN             = container | rendered chart   # rendered chart is a FAIL
F60_NEGATIVE_RED          = YES | NO   # setting removed, leg watched red, restored
F60_OTHER_WORKLOADS       = <which mount a token today, and which you changed>
F60_DELIVERY_TEST         = PASS | FAIL | NOT_RUN
F60_LINT                  = PASS | FAIL | NOT_RUN
F60_TYPECHECK             = PASS | FAIL | NOT_RUN
```

## Ask first — stop, do not rule

Anything that needs RBAC, a dedicated ServiceAccount, or a change outside
`deploy/` · turning the token off breaks a workload that turns out to need it.

For ordinary ambiguity, rule and record it:
`Ruling: <what I decided> — <why> — <what it costs if I am wrong>`.

## Machine

```bash
eval "$(fnm env)" && fnm use 22.18.0 && node -v
```

Must print `v22.18.0`, in every shell.

This round **needs a full delivery-test run**. It brings up its own k3d cluster
and registry and disposes of them; it and `demo-up.sh` both bind 8080 and cannot
both run, and the delivery test can be moved to another ingress port — 18080 has
been used.

**If you run the delivery test more than once, check `k3d cluster list` and
`k3d registry list` by hand before handing back** — `CLUSTER_WAS_PRESENT` cannot
tell the founder's cluster from your own first run, and F47 leaked one exactly
that way. Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`.

Before handing back, from your worktree, in this order:

```bash
pnpm lint && pnpm typecheck
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
tools/agent/dispose.sh
```

## Deliverables

The chart change, the delivery-test leg, the watched-red negative with its output
pasted, and `founder docs/REPORT-F60.md` — machine-readable block first, then
**what you could not do**, in those words.
