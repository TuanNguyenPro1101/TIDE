#!/usr/bin/env bash
# List processes whose working directory is inside a worktree, excluding this
# process and its ancestors.
#
# Why this exists, and why it is not a `ps | grep`: every brief used to carry
#
#   ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
#
# which enumerates by PROCESS NAME. F63 handed back having run exactly that,
# honestly, and got an empty result — while eleven of its own shells, blocked on
# a fifo, were still running 68 to 86 minutes later. None of them was node, so
# that set could never have contained them. `AGENTS.md` already says to ask what
# set a guard enumerates; this one enumerates by WORKING DIRECTORY, which is the
# property every process a round starts actually shares.
#
# It also finds them after `worktree.sh done` has removed the directory: the
# kernel keeps the path on the process, so a retired worktree still reports.
set -euo pipefail

target=${1:?usage: stray-processes.sh <worktree path>}

# Resolve while it still exists; a retired worktree keeps its old path on the
# process, so fall back to the argument rather than failing.
if [[ -d $target ]]; then
	target=$(cd "$target" && pwd -P)
fi
target=${target%/}

# Refuse on the primary checkout, for the same reason dispose.sh does. Editors,
# language servers, MCP servers and the founder's own shells live there
# legitimately and forever, so "rooted here" carries no information — the first
# run of this check reported twenty-five of them. In a round's worktree nothing
# but the agent's own shell chain should be rooted, which is what makes the
# question answerable there.
primary=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || echo /nonexistent/x)")
if [[ -d $primary ]]; then
	primary=$(cd "$primary" && pwd -P)
	if [[ $target == "$primary" ]]; then
		echo "stray-processes: refusing to check the primary checkout — editors and" >&2
		echo "stray-processes: servers live there legitimately, so the answer is noise" >&2
		exit 2
	fi
fi

if ! command -v lsof >/dev/null 2>&1; then
	echo "stray-processes: lsof is not on PATH, so this check DID NOT RUN" >&2
	echo "stray-processes: do not read that as 'no stray processes'" >&2
	exit 2
fi

# Every ancestor of this shell is legitimately rooted here — the agent's shell,
# the script that called us, this script. Excluding only $$ would report them.
# Space-delimited, because macOS ships bash 3.2 and has no associative arrays —
# the same 3.2 `deploy/README.md` names as this project's floor.
skip=" "
pid=$$
while [[ -n $pid && $pid != 0 ]]; do
	skip="$skip$pid "
	pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ' || true)
done

# One known noise shape, kept deliberately: if you PIPE this check's output —
# `dispose.sh | tail` — the reader is a sibling rooted in the same directory,
# not an ancestor, so it is listed. The documented invocation is bare, and the
# row names itself. Erring toward sensitivity is the right side for a guard
# whose whole reason to exist is that the previous one was blind.
found=0
while read -r candidate; do
	[[ -n $candidate ]] || continue
	case $skip in *" $candidate "*) continue ;; esac
	# lsof and ps are two samples of a moving system: a process that exits
	# between them has no command line, and reporting a blank row would be a
	# finding nobody can act on.
	#
	# `|| true` is load-bearing, and its absence was a defect until 2026-09-07.
	# `ps` exits non-zero for a pid that is gone; under this script's own
	# `set -euo pipefail` that made the *assignment* fail, so the script died
	# here — one line before the check written to handle exactly this race, and
	# without printing anything. Both callers read a non-zero exit as "strays
	# found": `dispose.sh` announced the machine was not as you found it and
	# listed nothing, and `worktree.sh done` refused to retire the worktree,
	# telling the operator to stop processes that no longer existed. Found by
	# running the script, not by reading it — the trace ended on this line.
	command_line=$(ps -o command= -p "$candidate" 2>/dev/null | cut -c1-100 || true)
	[[ -n $command_line ]] || continue
	if [[ $found -eq 0 ]]; then
		echo "stray processes still rooted in $target:"
		found=1
	fi
	printf '  %s  %s  %s\n' \
		"$candidate" \
		"$(ps -o etime= -p "$candidate" 2>/dev/null | tr -d ' ')" \
		"$command_line"
done < <(
	lsof -a -d cwd -Fpn 2>/dev/null \
		| awk -v t="$target" '
			/^p/ { pid = substr($0, 2) }
			/^n/ {
				path = substr($0, 2)
				if (path == t || index(path, t "/") == 1) print pid
			}
		' \
		| sort -u || true
)

if [[ $found -eq 1 ]]; then
	echo
	echo "These outlive the round. dispose.sh cannot see them — it takes down"
	echo "compose, and these are not containers. Stop them before handing back."
	exit 1
fi

echo "no stray processes rooted in $target"
