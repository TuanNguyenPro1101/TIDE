#!/usr/bin/env bash
# Run Codex for one round, with the model, directory and guards the round
# protocol needs (founder docs/SPEC-AGENT-CLI-2026-09-27.md §4).
#
#   codex-run.sh <slug> review    <prompt-file>  gpt-6-sol, medium, read-only, primary checkout
#   codex-run.sh <slug> implement <prompt-file>  gpt-6-luna, max, in ../TIDE-<slug>
#   codex-run.sh <slug> resume    <prompt-file>  second trip, same Codex session as implement
#
# Claude reads only .agent-runs/<slug>/<role>-<n>.last.md. The JSONL beside it
# is for looking things up, not for reading by default.
set -Eeuo pipefail

slug=${1:-}
role=${2:-}
prompt=${3:-}

usage() {
	sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//' >&2
	exit 1
}

[[ -n $slug && -n $role && -n $prompt ]] || usage
[[ $slug =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "slug must be kebab-case: $slug" >&2; exit 1; }
[[ -s $prompt ]] || { echo "prompt file missing or empty: $prompt" >&2; exit 1; }

# The Homebrew build has no code-mode host, so its command tool fails closed and
# the agent runs nothing while exiting 0 (probe, 2026-09-27). The app's bundled
# build carries the host beside it — and an app update moved it the same day,
# from Resources/codex to Resources/codex-cli/bin/codex. So find it, and refuse
# a binary with no host beside it rather than run an agent that can do nothing.
codex_bin=${TIDE_CODEX_BIN:-}
if [[ -z $codex_bin ]]; then
	for candidate in /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex \
		/Applications/ChatGPT.app/Contents/Resources/codex; do
		[[ -x $candidate ]] && { codex_bin=$candidate; break; }
	done
fi
[[ -n $codex_bin && -x $codex_bin ]] || { echo "no codex binary found — set TIDE_CODEX_BIN" >&2; exit 1; }
if [[ ! -x "$(dirname "$codex_bin")/codex-code-mode-host" ]]; then
	echo "no codex-code-mode-host beside $codex_bin — its agent would run nothing; use the ChatGPT.app build" >&2
	exit 1
fi

main_root=$(cd "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")" && pwd -P)
runs="$main_root/.agent-runs/$slug"

case $role in
review)
	target=$main_root
	model=gpt-6-sol
	effort=medium
	timeout_s=${TIDE_CODEX_TIMEOUT_S:-1800}
	config=(-c 'sandbox_mode="read-only"')
	;;
implement | resume)
	target="$main_root/../$(basename "$main_root")-$slug"
	[[ -d $target ]] && target=$(cd "$target" && pwd -P)
	if [[ $target == "$main_root" ]]; then
		echo "refusing to run $role in the primary checkout: $target" >&2
		exit 1
	fi
	if ! git -C "$main_root" worktree list --porcelain | grep -qxF "worktree $target"; then
		echo "not a worktree of this repository: $target — create it with tools/agent/worktree.sh new $slug" >&2
		exit 1
	fi
	model=gpt-6-luna
	effort=max
	timeout_s=${TIDE_CODEX_TIMEOUT_S:-10800}
	# Network is on so the round can reach its own PostgreSQL, and with it the
	# agent can reach GitHub with the founder's keychain (probe P7). Two layers
	# stop an accidental push from this worktree only; neither stops a
	# deliberate one, which is why every remote ref is compared afterwards.
	# `--worktree` needs this extension, or git refuses with several worktrees.
	# TIDE has had it on since before 2026-09-27; setting it again is a no-op.
	git -C "$main_root" config extensions.worktreeConfig true
	git -C "$target" config --worktree remote.origin.pushurl "blocked://codex-run-forbids-push"
	git -C "$target" config --worktree credential.helper ""
	config=(
		-c 'sandbox_mode="workspace-write"'
		-c 'sandbox_workspace_write.network_access=true'
		-c "sandbox_workspace_write.writable_roots=[\"$main_root/.git\",\"$HOME/.local/state/fnm_multishells\",\"$HOME/Library/pnpm/store\",\"$HOME/.docker/run\"]"
	)
	;;
*)
	usage
	;;
esac

mkdir -p "$runs"
n=1
while [[ -e "$runs/$role-$n.last.md" || -e "$runs/$role-$n.jsonl" ]]; do n=$((n + 1)); done
last="$runs/$role-$n.last.md"
log="$runs/$role-$n.jsonl"

args=(exec)
if [[ $role == resume ]]; then
	[[ -s "$runs/session-id" ]] || { echo "no recorded session for $slug — run implement first" >&2; exit 1; }
	args+=(resume "$(cat "$runs/session-id")")
fi
args+=(-m "$model" -c "model_reasoning_effort=\"$effort\"" -c 'approval_policy="never"' "${config[@]}" --json -o "$last" -)

remote_refs() { git -C "$main_root" ls-remote origin; }
containers() {
	if command -v docker >/dev/null 2>&1; then
		docker ps -a --format '{{.ID}} {{.Names}}' 2>/dev/null | sort || true
	fi
}
main_before=$(git -C "$main_root" rev-parse main)
origin_before=$(git -C "$main_root" rev-parse origin/main)
# A check that cannot read the remote is blind, not green.
remote_before=$(remote_refs) || { echo "[codex-run] cannot read origin's refs, so a push could not be detected — refusing to run" >&2; exit 1; }
containers_before=$(containers)

echo "[codex-run] $slug $role-$n: $model/$effort in $target (limit ${timeout_s}s)"
started=$SECONDS
(cd "$target" && GIT_TERMINAL_PROMPT=0 exec "$codex_bin" "${args[@]}" <"$prompt" >"$log" 2>"$runs/$role-$n.stderr") &
pid=$!

# macOS has no timeout(1). A guard that hangs is not reporting.
timed_out=0
while kill -0 "$pid" 2>/dev/null; do
	if ((SECONDS - started >= timeout_s)); then
		timed_out=1
		kill -TERM "$pid" 2>/dev/null || true
		for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
		kill -KILL "$pid" 2>/dev/null || true
		break
	fi
	sleep 1
done
status=0
wait "$pid" || status=$?

failed=0
if ((timed_out)); then
	echo "[codex-run] timed out after ${timeout_s}s" >&2
	failed=1
fi

# A worktree's refs live in the primary repository, so the agent can move main.
main_after=$(git -C "$main_root" rev-parse main)
origin_after=$(git -C "$main_root" rev-parse origin/main)
if [[ $main_after != "$main_before" ]]; then
	echo "[codex-run] main moved: $main_before -> $main_after" >&2
	failed=1
fi
if [[ $origin_after != "$origin_before" ]]; then
	echo "[codex-run] origin/main moved: $origin_before -> $origin_after" >&2
	failed=1
fi
if ! remote_after=$(remote_refs); then
	echo "[codex-run] cannot read origin's refs after the run — push check did not run" >&2
	failed=1
elif [[ $remote_after != "$remote_before" ]]; then
	echo "[codex-run] remote refs changed — something pushed:" >&2
	diff <(echo "$remote_before") <(echo "$remote_after") >&2 || true
	failed=1
fi
# Containers the run created and removed are fine; one that existed before and
# is gone now belonged to someone else.
gone=$(comm -23 <(echo "$containers_before") <(containers))
if [[ -n $gone ]]; then
	echo "[codex-run] containers that existed before the run are gone:" >&2
	echo "$gone" >&2
	failed=1
fi

if [[ $role == implement ]]; then
	session=$(grep -m1 '"type":"thread.started"' "$log" 2>/dev/null | sed -E 's/.*"thread_id":"([^"]+)".*/\1/' || true)
	[[ -n $session ]] && echo "$session" >"$runs/session-id"
fi

if ((status != 0 && !timed_out)); then
	echo "[codex-run] codex exited $status — see $runs/$role-$n.stderr" >&2
	failed=1
fi
if [[ ! -s $last ]]; then
	echo "[codex-run] empty last message — an empty handback is not a clean one" >&2
	failed=1
fi

echo "[codex-run] $((SECONDS - started))s, last message: $last"
exit "$failed"
