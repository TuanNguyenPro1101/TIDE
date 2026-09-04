```
F60_VERDICT               = PASS
F60_SET_WHERE             = pod template, both Deployments
F60_PROVED_IN             = container
F60_API_PODS_CHECKED      = 1 — final clean assertion; the live-negative and restore each replaced the API pod UID
F60_WEB_PODS_CHECKED      = 1
F60_NEGATIVE_RED          = YES — live API Deployment patch to true, old API UID disappeared, token-specific assertion failed, chart restored, replacement UID disappeared, and clean assertion passed
F60_NEGATIVE_CLUSTER_RUNS = 4 — finding: three earlier runs stopped on delivery-test restore defects; the fourth completed; every run's owned cluster and registry cleanup ran
F60_OTHER_WORKLOADS       = NONE in the Helm chart — no Job or initContainers template found; bootstrap and minio-bucket Jobs are external delivery manifests
F60_CLAIM_WORDING         = The absence of the standard token path proves the default automounted ServiceAccount token is gone. It does not prove nobody projected another token at some other path.
F60_DELIVERY_TEST         = PASS — final single-cluster run exited 0, continued through the existing delivery legs, and cleaned its cluster, registry, namespace, and images
F60_LINT                  = PASS
F60_TYPECHECK             = PASS
```

## Implementation

Both workload Pod templates set `automountServiceAccountToken: false` directly
under `template.spec`: `deploy/helm/tide/templates/api-deployment.yaml` and
`deploy/helm/tide/templates/web-deployment.yaml`. The chart has no
ServiceAccount resource, RBAC change, Job, or init container. `helm template`
rendered exactly two occurrences, and the source assertion was watched red
before the two settings were added.

The delivery test now enumerates all Running API and web pods by workload
selector, refuses an empty or failed capture, and executes the standard-path
check inside every current pod. The final clean assertion checked one API pod
and one web pod. The watched-red control patched only the live API Deployment,
waited for the captured old API UID to disappear, and accepted failure only
when the in-container output contained the token-specific marker. It then
re-applied the corrected chart with `--force-conflicts` to take back the field
ownership created by the deliberate live patch, waited for the replacement UID,
and proved both workloads clean again.

## Watched-red output

The following is the relevant output from the final delivery-test run:

```text
[delivery-test] F60 clean in-container assertion: apiPods=1 webPods=1
[delivery-test] F60 patching the live API Deployment to automountServiceAccountToken=true
deployment.apps/tide-delivery-tide-api patched
deployment "tide-delivery-tide-api" successfully rolled out
[delivery-test] every old API pod UID has disappeared
[delivery-test] F60_NEGATIVE_RED=YES reason=default automounted token present after live patch
F60_TOKEN_PRESENT path=/var/run/secrets/kubernetes.io/serviceaccount/token
command terminated with exit code 42
[delivery-test] F60 api pod=tide-delivery-tide-api-77f9564579-nm46r has the default automounted ServiceAccount token
[delivery-test] F60 restoring the corrected chart
Release "tide-delivery" has been upgraded. Happy Helming!
deployment "tide-delivery-tide-api" successfully rolled out
[delivery-test] every old API pod UID has disappeared
[delivery-test] F60 api default automounted token absent: pods=1
[delivery-test] F60 web default automounted token absent: pods=1
[delivery-test] F60 clean in-container assertion: apiPods=1 webPods=1
[delivery-test] completed and cleaned up
```

The same final run passed the existing ingress delivery suite, including API
readiness, exports, SPA and PNG assets, F58 revision flow, and development-header
rejection. Its existing F51 timing diagnostic remained `UNRELIABLE`; that
pre-existing diagnostic does not change the F60 delivery-test exit status.

## Rulings

Ruling: use the POSIX `sh` check inside both containers — because the web
runtime is `nginx:1.27-alpine` and has no Node binary while the F60 requirement
is the standard token-path assertion — if that is wrong, only the probe
implementation must change, not the chart setting or the security claim.

Ruling: restore the corrected chart with Helm `--force-conflicts` after the live
patch — because the deliberate patch creates a field-manager conflict that
would otherwise prevent the required restore — if that is wrong, the restore
would need a different reviewed ownership handoff while the negative sequence
remains unchanged.

Ruling: count every delivery-test invocation that created a k3d cluster in
`F60_NEGATIVE_CLUSTER_RUNS` — because a run that stops during restore still
creates resources and carries cleanup risk — if that is wrong, the report
would understate the resource history.

## what you could not do

- The delivery test ran four times, not once: three earlier runs exposed the
  empty-Helm-argument and field-manager restore defects before the final run
  passed. The final run itself contained the complete one-cluster negative and
  restoration sequence.
- Manual `k3d cluster list` and `k3d registry list` checks were empty after
  the first three cleaned runs and after the final cleanup. The final cleanup
  also reported `F45_CLUSTER_DELETE=DELETED` and
  `F45_REGISTRY_DELETE=DELETED`. No founder cluster or registry was touched.
- No CI run or production deployment was performed. This round is local
  disposable-cluster evidence only.
