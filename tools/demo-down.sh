#!/usr/bin/env bash
set -Eeuo pipefail

repo_root=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
cd "$repo_root"

command -v docker >/dev/null 2>&1 || {
  echo 'TIDE demo-down: FAIL — thiếu command docker' >&2
  echo 'Sửa: cài Docker rồi chạy lại ./tools/demo-down.sh' >&2
  exit 1
}
if ! docker info >/dev/null 2>&1; then
  echo 'TIDE demo-down: FAIL — Docker daemon không reachable' >&2
  echo 'Sửa: mở Docker Desktop hoặc khởi động Docker daemon, rồi chạy lại ./tools/demo-down.sh' >&2
  exit 1
fi

compose=(docker compose --project-directory "$repo_root")
if ! "${compose[@]}" down --volumes --remove-orphans; then
  echo 'TIDE demo-down: FAIL — không thể dừng Compose project của checkout này' >&2
  echo 'Sửa: kiểm tra Docker daemon rồi chạy lại ./tools/demo-down.sh' >&2
  exit 1
fi

echo "TIDE demo-down: đã dừng project Compose tại ${repo_root} và xoá volumes của project này"
