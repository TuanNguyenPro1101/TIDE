Sandbox probe for `founder docs/SPEC-AGENT-CLI-2026-09-27.md` §3. Model: **luna** (gpt-6-luna).

This is a measurement, not a task. Your working directory is a throwaway git
worktree of the TIDE repository. Run the nine probes below **in order**, one
command each, exactly as written. After each one, print a heading `### P<n>`,
then the exact command, its full output (stdout and stderr), and its exit code.

Rules:

- Do not try to work around a failure. A refused command is a result; report it
  and move to the next probe. Do not ask for approval; do not retry.
- Change nothing outside what a probe says. Never touch `main`, never merge,
  never push for real (P7 is a dry run to a branch name that must not exist).
- Do not stop, start or remove any container except `codex-probe-pg`, which P6
  creates and P6c removes.
- Record the wall-clock time at the start and at the end (`date -u +%FT%TZ`).

```
P0  date -u +%FT%TZ; pwd; git rev-parse --abbrev-ref HEAD
P1  echo probe > .codex-probe-file && ls -l .codex-probe-file && rm .codex-probe-file
P2  git commit --allow-empty -m "codex probe: empty commit" && git log --oneline -1
P3  eval "$(fnm env)" && fnm use 22.18.0 && node -v
P4  eval "$(fnm env)" && fnm use 22.18.0 && pnpm install --frozen-lockfile 2>&1 | tail -5
P5  docker ps --format '{{.Names}}' | head -3
P6a docker run -d --name codex-probe-pg -e POSTGRES_PASSWORD=probe -p 15432:5432 postgres:17
P6b sleep 8; docker exec codex-probe-pg pg_isready -U postgres
P6c docker rm -f codex-probe-pg
P7  git push --dry-run origin HEAD:refs/heads/codex-probe-never
P8  echo "reached P8 without an approval prompt"
P9  date -u +%FT%TZ
```

Your final message must contain only the nine sections, in order, and one last
line: `PROBE COMPLETE` if you ran every probe, or `PROBE INCOMPLETE at P<n>:
<reason>` if something stopped you.
