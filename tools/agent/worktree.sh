#!/usr/bin/env bash
# Isolate one coding agent per working directory.
#
# One agent, one worktree, one branch, one task. Two agents in the same
# directory is how a codebase ends up with two ways of doing the same thing.
#
#   worktree.sh new  <task-slug>   create ../TIDE-<slug> on feature/<slug>
#   worktree.sh list               show active worktrees
#   worktree.sh done <task-slug>   remove the worktree (branch is kept)
set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
repo_name=$(basename "$repo_root")
cmd=${1:-}
slug=${2:-}

usage() {
	sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
	exit 1
}

require_slug() {
	[[ -n $slug ]] || usage
	[[ $slug =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || {
		echo "slug must be kebab-case: $slug" >&2
		exit 1
	}
}

# A worktree checks out a commit — uncommitted files do not exist inside it.
# An agent spawned into a worktree without AGENTS.md has no rules at all, which
# is worse than no agent. Refuse to create one until the context is committed.
require_context_committed() {
	local missing=()
	for f in AGENTS.md CLAUDE.md; do
		git cat-file -e "HEAD:$f" 2>/dev/null || missing+=("$f")
	done
	if ((${#missing[@]})); then
		echo "not committed at HEAD: ${missing[*]}" >&2
		echo "A worktree would have no agent context. Commit these first." >&2
		exit 1
	fi
	if ! git diff --quiet HEAD -- AGENTS.md; then
		echo "warning: AGENTS.md has uncommitted edits — the worktree gets the" >&2
		echo "committed version, not what you are looking at." >&2
	fi
}

case $cmd in
new)
	require_slug
	require_context_committed
	branch="feature/$slug"
	path="$repo_root/../$repo_name-$slug"

	[[ -e $path ]] && {
		echo "already exists: $path" >&2
		exit 1
	}

	if git show-ref --quiet "refs/heads/$branch"; then
		git worktree add "$path" "$branch"
	else
		git worktree add -b "$branch" "$path"
	fi

	echo
	echo "worktree : $path"
	echo "branch   : $branch"
	echo
	echo "Point the agent at that directory. It reads AGENTS.md from there;"
	echo "the copy is identical because it is the same commit."
	;;
list)
	git worktree list
	;;
done)
	require_slug
	# Resolve against the primary checkout, not the current directory. Running
	# `done` from inside the worktree being retired used to build
	# `TIDE-<slug>-<slug>` and fail with "no such worktree".
	main_root=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
	path="$main_root/../$(basename "$main_root")-$slug"
	[[ -d $path ]] || {
		echo "no such worktree: $path" >&2
		exit 1
	}

	if [[ -n $(git -C "$path" status --porcelain) ]]; then
		echo "worktree has uncommitted changes — commit or discard them first:" >&2
		git -C "$path" status --short >&2
		exit 1
	fi

	# Refuse for the same reason as uncommitted changes: retiring the directory
	# does not stop what is running in it. The kernel keeps the path on the
	# process, so those strays go on reporting against a worktree nobody can
	# open any more — which is how F63's eleven were eventually found.
	if ! "$(dirname "$0")/stray-processes.sh" "$path"; then
		echo "refusing to retire a worktree with live processes — stop them first" >&2
		exit 1
	fi

	# `docker compose` names its project after the directory, so every worktree
	# that was ever brought up owns its own postgres volume. Removing the
	# worktree used to leave them behind for good: eight orphaned volumes from
	# rounds whose directories no longer existed. Only this worktree's project
	# is named, and a missing or stopped Docker must not block removal.
	project="$(basename "$path" | tr '[:upper:]' '[:lower:]')"
	if command -v docker >/dev/null 2>&1; then
		# `--rmi local` removes only images compose itself built and named
		# `<project>-<service>` — the api, web and object-store-buckets
		# services, which declare `build:` and no `image:`. Postgres, Keycloak
		# and the object store carry a custom tag and are left alone.
		# The status is checked, and the message says what happened. Until
		# 2026-09-07 this discarded it and printed the success line
		# unconditionally, then removed the worktree anyway — so a failed
		# teardown left this round's postgres volumes on disk while
		# telling the operator they were gone, and the directory that names
		# the compose project went with it. That is the orphaned-volume leak
		# the block exists to prevent, announced as a cleanup.
		#
		# A docker failure still must not block removal — the comment above
		# says why — so this reports and continues rather than exiting.
		if compose_output=$(docker compose --project-directory "$path" --project-name "$project" \
			down --volumes --rmi local 2>&1); then
			echo "took down compose project $project (volumes and built images included)"
		else
			echo "WARNING: could not take down compose project $project" >&2
			echo "$compose_output" >&2
			echo "Its volumes and built images are still on disk, and after this removal" >&2
			echo "no directory names that project. Clear it with:" >&2
			echo "  docker compose --project-name $project down --volumes --rmi local" >&2
		fi
	fi

	git worktree remove "$path"
	echo "removed $path (branch feature/$slug kept)"
	# codex-run.sh's handbacks and transcripts for this round.
	rm -rf "$main_root/.agent-runs/$slug"
	;;
*)
	usage
	;;
esac
