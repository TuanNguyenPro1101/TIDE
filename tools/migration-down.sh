#!/usr/bin/env bash
set -Eeuo pipefail

# BRIEF-M7b.md — stops only the migration's own Compose project
# (`tide-migration`) and removes only its own named volumes. Never touches
# the demo project or its volumes.

repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
cd "$repo_root"

command -v docker >/dev/null 2>&1 || {
  echo 'TIDE migration-down: FAIL — missing command docker' >&2
  echo 'Fix: install Docker, then rerun ./tools/migration-down.sh' >&2
  exit 1
}
if ! docker info >/dev/null 2>&1; then
  echo 'TIDE migration-down: FAIL — Docker daemon not reachable' >&2
  echo 'Fix: start the Docker daemon, then rerun ./tools/migration-down.sh' >&2
  exit 1
fi

project_name=tide-migration
compose=(docker compose --project-directory "$repo_root" -p "$project_name")
if ! "${compose[@]}" down --volumes --remove-orphans; then
  echo 'TIDE migration-down: FAIL — could not stop the tide-migration Compose project' >&2
  echo 'Fix: check the Docker daemon, then rerun ./tools/migration-down.sh' >&2
  exit 1
fi

echo "TIDE migration-down: stopped the ${project_name} Compose project and removed its volumes"
