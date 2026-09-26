#!/usr/bin/env bash
# Take down whatever this worktree started, and drop what it orphaned.
#
# Run it at the end of a round, from the worktree you worked in. It is safe to
# run twice and safe to run when nothing is up.
#
# Why this exists: `docker compose` names its project after the directory, so
# every worktree owns its own postgres volume (and, since BRIEF-OS1 round-trip
# 2, its own object-store volume — the Compose object store is durable now,
# C6), and compose names the images it builds `<project>-api` / `<project>-web`.
# Rebuilding either one leaves the previous image untagged. None of that goes
# away on its own, and sixty-nine delivery runs plus a dozen worktrees once
# cost 40 GB of a laptop.
set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
	echo "docker is not on PATH; nothing to dispose of"
	exit 0
fi

repo_root=$(git rev-parse --show-toplevel)

# Refuse to run in the primary checkout. Its compose project holds the
# development database everyone demos from, and `down --volumes` would take it
# with no warning. A round runs in its own worktree; that is what this is for.
if [[ $(git rev-parse --git-dir) == "$(git rev-parse --git-common-dir)" ]]; then
	echo "refusing to run in the primary worktree — its volumes hold the dev database" >&2
	echo "run this from your round's worktree, or take the stack down by hand" >&2
	exit 1
fi

project=$(basename "$repo_root" | tr '[:upper:]' '[:lower:]')

echo "disposing of compose project $project"

# Everything below reports what actually happened. Until 2026-09-07 the two
# docker calls here ended in `|| true` and were followed by unconditional
# success messages, so a failed teardown told the operator the volumes and
# images were gone while they were still on disk — the exact 40 GB leak this
# script exists to prevent, wearing this script's own reassurance.
#
# Dropping `|| true` is safe on the ordinary path: `docker compose down` with
# nothing up exits 0 and only warns ("No resource found to remove"), measured
# on 2026-09-07. `docker rmi` on an image that is gone exits 1, which is the
# case the old line was swallowing.
disposal_failed=0

# `--rmi local` removes only images with no custom tag — the api, web and
# object-store-buckets services, which declare `build:` and no `image:`.
# Postgres, Keycloak and the object store name their images and are left alone.
if compose_output=$(docker compose --project-directory "$repo_root" --project-name "$project" \
	down --volumes --rmi local 2>&1); then
	echo "took down compose project $project (volumes and built images included)"
else
	disposal_failed=1
	echo "FAILED to take down compose project $project — its volumes are still on disk" >&2
	echo "$compose_output" >&2
fi

# `down --rmi local` only removes an image when it is tearing down a container
# for the service that owns it. A service built with `docker compose build <svc>`
# and never `up`-ed has no container, so `down` never evaluates its image — and
# with nothing else up, `down` reports "no resource to remove" and exits before
# touching any image at all. The built image survives every dispose: F52's round
# hit exactly this and removed `<project>-api:latest` by hand. Compose names its
# build output `<project>-<service>`, so this reference filter is precisely this
# project's built images and nothing else — the third-party images carry their
# own repository names (postgres:*, quay.io/keycloak/*, quay.io/ceph/*) and
# never match.
built=$(docker images --filter "reference=${project}-*" --format '{{.ID}}' | sort -u)
if [[ -n $built ]]; then
	# shellcheck disable=SC2086
	if ! rmi_output=$(docker rmi $built 2>&1); then
		disposal_failed=1
		echo "FAILED to remove built image(s) for $project" >&2
		echo "$rmi_output" >&2
	fi
	# Count what is gone, not what we asked to go. The old line printed the
	# size of the list assembled *before* the attempt, so it reported images
	# removed whether or not `docker rmi` had succeeded.
	remaining=$(docker images --filter "reference=${project}-*" --format '{{.ID}}' | sort -u | wc -w | tr -d ' ')
	echo "removed $(( $(wc -w <<<"$built" | tr -d ' ') - remaining )) built image(s) for $project"
	if [[ $remaining -gt 0 ]]; then
		disposal_failed=1
		echo "$remaining built image(s) for $project are still on disk" >&2
	fi
fi

# Untagged images are unreferenced by definition, so this is the safe prune.
# It is NOT scoped to TIDE: a dangling image another project left behind goes
# too. That is the intended behaviour of `image prune` and why the aggressive
# forms are not used here — never `-a`, which would delete every image without
# a running container, including other projects' work.
before=$(docker images -f dangling=true -q | wc -l | tr -d ' ')
docker image prune --force >/dev/null 2>&1 || true
after=$(docker images -f dangling=true -q | wc -l | tr -d ' ')
echo "removed $((before - after)) untagged image(s)"

# Compose is only half of "leave the machine as you found it". A process a round
# started outside compose — a dev server, a shell probe blocked on a fifo —
# survives every line above, and the name-based check every brief used to carry
# could not see one: F63 handed back with eleven of them running, having run
# that check honestly and got an empty result.
echo
if ! "$(dirname "$0")/stray-processes.sh" "$repo_root"; then
	echo
	echo "compose disposal completed, but the machine is NOT as you found it." >&2
	exit 1
fi

# A stray-process check that passes is not a clean disposal on its own. The
# docker half has to have worked too, and saying so is the whole point.
if [[ $disposal_failed -ne 0 ]]; then
	echo
	echo "no stray processes, but docker disposal FAILED above — the machine is" >&2
	echo "NOT as you found it. Clear the compose project and images by hand." >&2
	exit 1
fi

echo
echo "disposed. Build cache is not touched here — it is shared across projects"
echo "and rebuilding it is slow. Prune it deliberately, not every round:"
echo "  docker builder prune --filter until=168h"
