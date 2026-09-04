# BRIEF-F60 — the ServiceAccount token nobody asked for

**Version 2.** Package: `deploy`.
Rules that bind: `AGENTS.md` R1, R3, D13, and the delivery-test rule.

## Revision

This is **v2**, written against `poc-demo-3` = `ae52a83` on `main`. A review
returned **GO with five advisories**; all five are folded in here rather than
left for the round to rediscover.

## Changed from v1

**v2** — the setting goes on the **Pod template of both Deployments**, not on a
ServiceAccount (the chart has none, and adding one is out of scope) · the **web**
deployment is in scope too, because leaving the second identical instance is the
mistake this project keeps making · the watched-red negative uses **one cluster
run**, patching a live Deployment rather than re-running the delivery test · the
cited precedent moves to the **fail-closed** pod loop at `delivery-test.sh:3905`,
because the helper v1 cited returns success when pod capture fails · the claim is
narrowed to the **default automounted** token · pod counts are reported.

## Revision (continued)

Written against `poc-demo-3` = `ae52a83` on `main`. CI is green on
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

**1 — Set `automountServiceAccountToken: false` on the Pod template of both
Deployments.** Decided, not delegated: the chart declares **no ServiceAccount
resource** and neither Deployment sets `serviceAccountName`, so a
ServiceAccount-level setting would need a new resource — out of scope — and a pod
can override it anyway. Pod-level protects the workload even if a
ServiceAccount default changes later.

**Both workloads**: `api-deployment.yaml:22` and `web-deployment.yaml:19`.
Neither calls the Kubernetes API. The chart has no Jobs and no init containers
today; confirm that and say so. Changing only the API would leave the second
identical instance standing, which is this project's most repeated mistake.

**2 — Prove it inside the running pods, not in the rendered chart.** A rendered
template proves the chart; it does not prove the kubelet honoured it.

Follow the **fail-closed** precedent at `delivery-test.sh:3905` — S5's pod
enumeration with `kubectl exec` — **not** the diagnostic helper at `:3232`, which
returns success when pod capture fails. A guard that passes when it could not
look is worse than no guard.

Node is present in both images, so the in-container check can be
`fs.existsSync()` on the standard token path rather than depending on shell
utilities.

**Report how many pods you checked**, per workload. `PROVED_IN = container` must
not be able to mean "one pod".

**3 — The watched-red negative, in one cluster run.** Do not re-run the delivery
test: a second run is how F47 leaked a cluster. Instead, inside the single run:

1. install the corrected chart and prove both workloads clean;
2. patch **one live Deployment** to `automountServiceAccountToken: true`;
3. wait for the old pod UID to disappear — a name can be reused, a UID cannot;
4. run the same assertion and require the token-specific failure;
5. reapply the chart, wait for replacement, prove clean again;
6. continue the rest of the delivery test.

**4 — Say what the claim is, precisely.** The absence of the standard token path
proves the **default automounted ServiceAccount token** is gone. It does not
prove nobody projected another token at some other path. Word the assertion and
the report that way; a guard that claims more than it measures is the failure
this project keeps writing down.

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
F60_SET_WHERE             = pod template, both Deployments
F60_PROVED_IN             = container | rendered chart   # rendered chart is a FAIL
F60_API_PODS_CHECKED      = <count>
F60_WEB_PODS_CHECKED      = <count>
F60_NEGATIVE_RED          = YES | NO   # live patch, UID rolled, assertion red, restored
F60_NEGATIVE_CLUSTER_RUNS = <how many delivery-test cluster runs; more than 1 is a finding>
F60_OTHER_WORKLOADS       = <Jobs or init containers found, if any>
F60_CLAIM_WORDING         = <the assertion text, which must say "default automounted">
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
