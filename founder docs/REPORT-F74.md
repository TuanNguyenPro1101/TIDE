F74_OUTCOME                    = INCOMPLETE
F74_TRIGGER_CI_RUN             = 34742338989 / Kubernetes delivery path / failure
F74_SERVER_REFERENCE           = quay.io/minio/minio:RELEASE.2024-11-07T00-52-20Z@sha256:ac591851803a79aee64bc37f66d77c56b0a4b6e12d9e5356380f4105510f2332
F74_CLIENT_REFERENCE           = quay.io/minio/mc:RELEASE.2024-11-21T17-21-54Z@sha256:993e8c454a7ec632923f7e3e61adf1d473261da6354cefd641aedd33a2cfe112
F74_SERVER_INDEX_DIGEST        = sha256:ac591851803a79aee64bc37f66d77c56b0a4b6e12d9e5356380f4105510f2332
F74_SERVER_AMD64_DIGEST        = sha256:d051d800a3025588f37f69f132bb5ef718547a9a4ee95ddee44e04ad952a0a96
F74_SERVER_ARM64_DIGEST        = sha256:a82ee35c74846c9a3f9c7d2535e666e7bb82ce54de4e2c377566fa6ba2152b5d
F74_CLIENT_INDEX_DIGEST        = sha256:993e8c454a7ec632923f7e3e61adf1d473261da6354cefd641aedd33a2cfe112
F74_CLIENT_AMD64_DIGEST        = sha256:771f5ad7925a6b5e069786d8e847a292de320f1e3e3203647e29f47ec9b3d93b
F74_CLIENT_ARM64_DIGEST        = sha256:25abaf60c1654a0c36089eb6885b966496bfe2766a44a8b2941d50aa8bc2d73c
F74_SURFACES                   = docker-compose.yml + deploy/delivery-dependencies.yaml
F74_TAG_AND_INDEX_PINNED       = YES
F74_CONFIG_MISMATCH_RED        = YES
F74_PREFLIGHT_DENIAL_RED       = YES
F74_PREFLIGHT_RESTORED         = PASS
F74_DEMO_UP_FIRST              = PASS
F74_DEMO_UP_SECOND             = PASS
F74_DELIVERY_TEST              = FAIL
F74_DELIVERY_CLUSTER_RUNS      = 3
F74_DELIVERY_END_MARKER        = NO
F74_CI_PROOF                   = NOT_RUN
F74_LINT                       = PASS
F74_TYPECHECK                  = PASS
F74_ROOT_TEST                  = PASS
F74_CONTAINER_LICENCES         = PASS
F74_UNPUSHED                   = 6

## Outcome

The code and focused fixtures are complete, but the round is INCOMPLETE. Both
real demo-up passes reached TIDE DEMO READY. Both watched-reds were observed
and restored. Three real delivery attempts passed the new F74 preflight and
then stopped before the disposable MinIO deployment because the
registry.k8s.io ingress-nginx controller image did not finish pulling before
cluster-setup's timeout. The delivery script cleaned the cluster and registry
after each failure, so there is no honest basis for F74_OUTCOME=PASS. The third
attempt was an independent reviewer run after the full repository gates passed.

The first delivery invocation was also blocked before cluster setup by the
machine's default Helm v4.2.3. A temporary official Helm v3.21.4 binary was
used for all three cluster attempts; the machine default was not changed.

## Architecture verification

docker buildx imagetools inspect was run against both exact references. Both
reported MediaType application/vnd.oci.image.index.v1+json and the expected
index digest. The platform children matched the brief:

| Image | Index | linux/amd64 | linux/arm64 |
| --- | --- | --- | --- |
| minio | sha256:ac591851803a79aee64bc37f66d77c56b0a4b6e12d9e5356380f4105510f2332 | sha256:d051d800a3025588f37f69f132bb5ef718547a9a4ee95ddee44e04ad952a0a96 | sha256:a82ee35c74846c9a3f9c7d2535e666e7bb82ce54de4e2c377566fa6ba2152b5d |
| mc | sha256:993e8c454a7ec632923f7e3e61adf1d473261da6354cefd641aedd33a2cfe112 | sha256:771f5ad7925a6b5e069786d8e847a292de320f1e3e3203647e29f47ec9b3d93b | sha256:25abaf60c1654a0c36089eb6885b966496bfe2766a44a8b2941d50aa8bc2d73c |

## Watched-red evidence

The parity break temporarily restored only the Compose server reference to
Docker Hub. The actual focused-fixture output was:

    F74_CONFIG_RED_STATUS=1
    AssertionError [ERR_ASSERTION]: F74 MinIO references must match the approved Quay index pins on every runtime surface and in the preflight
    +   dockerHubReferences: [
    +     { file: 'docker-compose.yml',
    +       reference: 'minio/minio:RELEASE.2024-11-07T00-52-20Z' }
    +   ],
    +   reference: 'minio/minio:RELEASE.2024-11-07T00-52-20Z',
    +   surface: 'Compose'

The Compose reference was restored immediately; the fixture then printed:

    F74 surface parity and immutable index pin fixture passed.

Review found that the original extractor accepted only the first matching
`image:` line or shell assignment. A duplicate wrong Compose MinIO reference
therefore passed. The fixture was changed to require exactly one occurrence on
each surface. With a second wrong Compose server reference temporarily added,
the fixture failed and printed the unexpected second element in the `references`
array. The source was restored and the focused fixture passed again.

The fake-manifest checks originally asserted only a call count. A preflight
that inspected the client twice while printing both success messages could
therefore pass. Review changed both cases to require the independently pinned
`[server, client]` call sequence. Temporarily inspecting the client first made
the denial case fail on the missing server reference; restoring the real loop
returned the fixture to green.

For the preflight watched-red, the fake docker denied the client manifest and
the source was temporarily changed to ignore that denial. The actual command
output was:

    F74_PREFLIGHT_RED_STATUS=1
    AssertionError [ERR_ASSERTION]: a denied dependency manifest must fail the preflight
        at file:///Users/zik/TIDE-f74-minio-registry-fix/tools/delivery-test-tests/check-delivery-test.mjs:297:8

The preflight failure path was restored. With the fake docker in denial mode
the green fixture observes a non-zero status, the exact unavailable reference,
and two manifest calls; with success mode it observes two resolved references
and exactly two calls. No real registry is used by that fixture.

## Real workflow receipts

The first demo-up pass and the second consecutive pass both printed:

    demo-preflight: PASS — Node v22.18.0
    demo-preflight: PASS — issuance contract thật đúng end state 2026-03 + 2026-10 + YEAR 2026, 25 hồ sơ trên 3 mẫu biểu/kỳ phát hành, tất cả DRAFT
    demo-preflight: PASS — Keycloak issuer http://keycloak.localhost:8081/realms/tide
    demo-preflight: PASS — API Compose healthy
    demo-preflight: PASS — web Compose healthy
    TIDE DEMO READY

All three real delivery attempts printed both F74 preflight success lines:

    [delivery-test] dependency image resolved: quay.io/minio/minio:RELEASE.2024-11-07T00-52-20Z@sha256:ac591851803a79aee64bc37f66d77c56b0a4b6e12d9e5356380f4105510f2332
    [delivery-test] dependency image resolved: quay.io/minio/mc:RELEASE.2024-11-21T17-21-54Z@sha256:993e8c454a7ec632923f7e3e61adf1d473261da6354cefd641aedd33a2cfe112

All three then stopped at the same external ingress pull. The reviewer run
printed:

    Error: context deadline exceeded
    [delivery-test] FAILED at line 8772: bash "$SCRIPT_DIR/cluster-setup.sh"
    [delivery-test] F45_CLUSTER_DELETE=DELETED name=tide-local
    [delivery-test] F45_REGISTRY_DELETE=DELETED name=tide-registry
    [delivery-test] cleanup completed after failure (exit 1)

The run never reached the disposable MinIO deployment or the final
DELIVERY_TEST_REACHED_THE_END=1 marker. This is not evidence that Quay MinIO
works in the cluster; only the local ARM64 Compose passes and the manifest
preflight were reached.

## Gates and environment

The implementation branch is feature/f74-minio-registry-fix. The reviewed
implementation HEAD was cdd7555; the inline review commit contains this final
report and fixture repair. `git rev-list --count origin/main..HEAD` returns 6
after that commit. Every suite shell printed Node v22.18.0. The initial
unqualified pnpm test was refused by
the unrelated server on 5432 with password authentication failed for user
tide; it was rerun successfully with
DATABASE_URL=postgres://tide:tide_dev_password@127.0.0.1:15432/tide against
the worktree PostgreSQL.

The reviewer independently reran pnpm lint, pnpm typecheck, the focused
delivery fixture, pnpm test, and pnpm container-licences on the repaired tree;
all passed. pnpm test reported 443
API tests and 130 web tests passing, alongside the workspace tests.

## Rulings

Ruling: use the official Quay multi-architecture index pins in both runtime
surfaces and in the preflight constants — the founder selected content-addressed
relocation while preserving the existing release tags, and an index is required
for ARM64 development plus linux/amd64 delivery — if wrong, the cost is a
registry-content mismatch or a platform-only failure that the parity fixture
would not allow.

Ruling: run the two-image manifest preflight after the cleanup trap is registered
and before the first build — this makes an unavailable dependency fail without
creating a cluster and still removes the temporary directory — if wrong, the
cost is only an earlier or later operator failure, not a new runtime behavior.

Ruling: use the worktree PostgreSQL on 15432 for local tests and leave 5432's
ptsc-postgres and all supabase_* containers untouched — the machine explicitly
assigns 5432 to another project, while the test database is reproducible in the
worktree — if wrong, tests would target the wrong database or contaminate the
shared project.

Ruling: perform one independent reviewer delivery run after Luna's two clean
external ingress pull timeouts — both failures occurred before MinIO and the
script removed both owned resources, so the reviewer run tested the final tree
without treating a manifest preflight as delivery proof — if wrong, the cost is
one additional owned cluster run, which was manually inventoried and cleaned.

## Cleanup evidence

The two demo-up passes were stopped with the worktree's demo-down script, which
removed only the tide-f74-minio-registry-fix Compose volumes. Each delivery
attempt printed F45_CLUSTER_DELETE=DELETED and F45_REGISTRY_DELETE=DELETED.
Manual k3d cluster list and k3d registry list checks after all three attempts
were empty. The shared ptsc-postgres and supabase_* containers were not stopped
or removed.

The required no-pipe tools/agent/stray-processes.sh check returned
no stray processes rooted in /Users/zik/TIDE-f74-minio-registry-fix. The
pg-boss query returned zero rows because no worktree API/pg-boss client was
running at handback. tools/agent/dispose.sh then removed the worktree Compose
project's volumes and three built images. A final read-only inventory showed no
F74 Compose containers, no listener on 15432, 8080, 8081 or 9000, and no k3d
cluster or registry. The existing ptsc-chat-data project, exited tide project,
ptsc-postgres and every supabase_* container remained.

## What I could not do

I could not reach the final TIDE delivery path, the disposable MinIO rollout,
the ingress HTTP proof, or DELIVERY_TEST_REACHED_THE_END=1 because the
pre-existing registry.k8s.io ingress-nginx controller image did not finish
pulling within cluster-setup's timeout. Native linux/amd64 CI proof was also
not run; F74_CI_PROOF remains NOT_RUN. The report does not call any of the three
local delivery attempts green. Review removed the redundant generated
implementation plan and repaired the duplicate-reference blind spot, but did
not widen F74 to modify ingress-nginx acquisition or cluster setup.
