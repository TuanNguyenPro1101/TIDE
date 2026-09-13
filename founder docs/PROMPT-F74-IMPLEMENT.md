Implement `founder docs/BRIEF-F74.md` version 1. Read it in full before changing
anything; it is the specification and this prompt only defines how to run the
round.

Read `AGENTS.md`, `/MEMORY.md`, the delivery-test and container-licence sections
of `CLAUDE.md`, and the D61 row in
`founder docs/ENGINEERING-DECISIONS.md`. There is no package-level `AGENTS.md`
for `deploy`; root rules apply.

Work in a fresh worktree created with:

```bash
tools/agent/worktree.sh new f74-minio-registry-fix
```

Use branch `feature/f74-minio-registry-fix`. Never work in the primary checkout,
never merge, and never push. Only the founder pushes.

This is a registry relocation, not an upgrade. Keep the two existing MinIO
release tags and use the exact official Quay multi-arch index digests in the
brief. A different release, a platform-child digest, a mirror, registry
credentials, or any change outside the brief's scope is a stop.

Test first. The surface-parity fixture must fail when only Compose is returned to
Docker Hub; the library-only preflight fixture must fail when a fake manifest
denial is accepted. Restore after each watched red. Ask of every assertion what
wrong implementation it still accepts, especially a fixed cluster with broken
Compose, an unused preflight constant, and an AMD64-only pin.

Run the two real `demo-up.sh` passes before the single delivery-test run. Keep
5432's `ptsc-postgres` and every `supabase_*` container untouched. The delivery
test owns and cleans its k3d cluster and registry; never set either keep flag.
If you run it more than once, perform and report the manual k3d inventory the
brief requires.

Commit in small green steps. Before handback, run every gate in the brief, the
no-pipe stray-process check, the pg-boss query, and
`tools/agent/dispose.sh`. Produce `founder docs/REPORT-F74.md` with the exact
machine-readable fields first. `F74_CI_PROOF` stays `NOT_RUN`: a local delivery
run is not native GitHub CI. Report **what you could not do**. Do not edit M5
documents.
