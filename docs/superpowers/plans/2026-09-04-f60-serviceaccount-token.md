# F60 ServiceAccount Token Removal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the default automounted ServiceAccount token from both TIDE Helm workloads and prove the running containers, including a watched-red live rollout control, still satisfy the full delivery path.

**Architecture:** Put the setting on each Deployment Pod template. Add one fail-closed delivery-test assertion that enumerates every running API and web pod and checks the standard token path from inside each container. In the same k3d run, patch the live API Deployment to true, wait for every old API UID to disappear, require the token-specific assertion to go red, restore the chart, and require the clean assertion before continuing existing delivery legs.

**Tech Stack:** Helm templates, Bash, kubectl, k3d, Node 22.18.0 for host tooling, and the existing API Node and web nginx runtime images.

**Spec:** `founder docs/BRIEF-F60.md` v2

## Global Constraints

- Work only on `feature/f59-f60` in `/Users/zik/TIDE-f59-f60`; never commit to main, merge, or push.
- Keep changes in `deploy/` plus the required F60 report and plan; do not touch apps, packages, migrations, RBAC, or add a ServiceAccount.
- Set `automountServiceAccountToken: false` on the Pod template of both Deployments.
- Prove the absence of the default automounted token inside every API and web pod; rendered YAML alone is insufficient.
- Run the watched-red control in one delivery-test cluster run, with old pod UIDs proven gone before the assertion.
- Never set `TIDE_KEEP_CLUSTER=1` or `TIDE_KEEP_IMAGES=1`; use ingress port 18080 because the QA stack owns 8080.
- Report the claim narrowly as absence of the default automounted token at the standard path; do not call a PASS intact, authentic, or tamper-proof.

### Task 1: Add the Pod-template setting to both workloads

**Files:**
- Modify: `deploy/helm/tide/templates/api-deployment.yaml:22`
- Modify: `deploy/helm/tide/templates/web-deployment.yaml:19`
- Test: temporary source assertion run from the worktree, then `helm template`

**Interfaces:**
- Produces two rendered Deployment Pod templates with the literal boolean `automountServiceAccountToken: false`.
- Does not change the chart's ServiceAccount, RBAC, container security contexts, probes, or workload count.

- [ ] **Step 1: Write and run the failing source assertion**

Run this before editing either template:

```bash
node -e 'const fs=require("node:fs"); for (const file of ["deploy/helm/tide/templates/api-deployment.yaml","deploy/helm/tide/templates/web-deployment.yaml"]) { const source=fs.readFileSync(file,"utf8"); if (!source.includes("automountServiceAccountToken: false")) throw new Error(file+" is missing the F60 Pod-template setting"); }'
```

Expected: FAIL because both current templates omit the setting.

- [ ] **Step 2: Add the minimal Pod-template setting**

Add this immediately under each Deployment template's existing `template.spec:` block:

```yaml
    spec:
      automountServiceAccountToken: false
      securityContext:
```

Keep the existing API and web `securityContext` content unchanged.

- [ ] **Step 3: Run the source and rendered-chart assertions**

```bash
node -e 'const fs=require("node:fs"); for (const file of ["deploy/helm/tide/templates/api-deployment.yaml","deploy/helm/tide/templates/web-deployment.yaml"]) { const source=fs.readFileSync(file,"utf8"); if (!source.includes("automountServiceAccountToken: false")) throw new Error(file+" is missing the F60 Pod-template setting"); }'
helm template tide deploy/helm/tide | grep -c 'automountServiceAccountToken: false'
```

Expected: the source assertion exits 0 and the rendered count is exactly `2`.

- [ ] **Step 4: Confirm no chart Jobs or init containers**

```bash
if rg -n 'kind: Job|initContainers:' deploy/helm/tide/templates; then exit 1; else echo 'F60 chart has no Jobs or initContainers'; fi
```

Expected: no matches; delivery bootstrap Jobs are external to this Helm chart.

### Task 2: Add and exercise the fail-closed in-container delivery proof

**Files:**
- Modify: `deploy/delivery-test.sh` near the existing pod UID helpers and main rollout sequence

**Interfaces:**
- Add `prove_f60_default_automount_absent`, which takes no implicit success path: failed pod capture, empty pod lists, failed exec, or an unrecognised output are failures.
- The assertion enumerates selectors `app.kubernetes.io/component=api` and `app.kubernetes.io/component=web`, executes a shell test at `/var/run/secrets/kubernetes.io/serviceaccount/token` in every current pod, and prints per-workload counts.
- The live control patches only the API Deployment to true, captures old API name/UID pairs, waits for every old UID to disappear, proves the token-specific red, reapplies the current chart, waits for replacement UIDs, and proves both workloads clean again.

- [ ] **Step 1: Write the fail-closed helper and call contract before changing delivery flow**

The helper's in-container command must distinguish a token-specific negative from an infrastructure failure:

```bash
token_path='/var/run/secrets/kubernetes.io/serviceaccount/token'
if [ -f "$token_path" ]; then
  printf 'F60_TOKEN_PRESENT path=%s\n' "$token_path"
  exit 42
fi
printf 'F60_TOKEN_ABSENT path=%s\n' "$token_path"
```

The caller must accept failure only when the captured output contains `F60_TOKEN_PRESENT` for the watched-red case; any other nonzero result is an unexpected probe failure.

- [ ] **Step 2: Run the shell syntax check before cluster execution**

```bash
bash -n deploy/delivery-test.sh
```

Expected: exit 0.

- [ ] **Step 3: Run one delivery-test cluster with the live negative and restoration**

```bash
env -u TIDE_KEEP_CLUSTER -u TIDE_KEEP_IMAGES TIDE_INGRESS_PORT=18080 bash deploy/delivery-test.sh 2>&1 | tee /tmp/f60-delivery-output.log
```

The run must show, in order: clean API and web in-container checks; one API Deployment patch to true; every old API UID gone; a token-specific watched-red failure; chart restoration; every restored old API UID gone; clean API and web checks; then the existing delivery suite. Do not start a second delivery run to obtain the negative.

- [ ] **Step 4: Inspect cluster and registry state if the delivery test ran more than once**

```bash
k3d cluster list
k3d registry list
```

Record whether each remaining object belongs to this round or the founder. The expected handoff state is no F60-owned cluster or registry.

### Task 3: Report and commit F60 before starting F59

**Files:**
- Create: `founder docs/REPORT-F60.md`
- Include: the watched-red output from the single delivery run

- [ ] **Step 1: Write the exact F60 machine-readable fields first**

Use the field order from `founder docs/BRIEF-F60.md`: `F60_VERDICT`, `F60_SET_WHERE`, `F60_PROVED_IN`, `F60_API_PODS_CHECKED`, `F60_WEB_PODS_CHECKED`, `F60_NEGATIVE_RED`, `F60_NEGATIVE_CLUSTER_RUNS`, `F60_OTHER_WORKLOADS`, `F60_CLAIM_WORDING`, `F60_DELIVERY_TEST`, `F60_LINT`, and `F60_TYPECHECK`. Use `NOT_RUN` for any unreached field.

- [ ] **Step 2: Record the precise claim and ruling**

Use the exact brief claim: “The absence of the standard token path proves the default automounted ServiceAccount token is gone. It does not prove nobody projected another token at some other path.”

Record: `Ruling: use the POSIX shell check inside both containers — because the web runtime is nginx:1.27-alpine and does not contain Node while the brief's core requirement is the standard-path check — if that is wrong, only the probe implementation must change, not the chart setting or security claim.`

- [ ] **Step 3: Run the F60 pre-commit checks and commit only F60**

```bash
pnpm lint
pnpm typecheck
git add deploy/helm/tide/templates/api-deployment.yaml deploy/helm/tide/templates/web-deployment.yaml deploy/delivery-test.sh 'founder docs/REPORT-F60.md' docs/superpowers/plans/2026-09-04-f60-serviceaccount-token.md
git commit -m "feat: remove default service account tokens from workloads"
```

Do not begin F59 until this commit is complete and the delivery output is recorded.
