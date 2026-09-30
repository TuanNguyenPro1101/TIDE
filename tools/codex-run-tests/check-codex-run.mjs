#!/usr/bin/env node
/**
 * The negative fixture for `tools/agent/codex-run.sh`.
 *
 * Every case runs the real script against a throwaway repository with a bare
 * local remote, a real worktree, and a fake `codex` (and `docker`) first on
 * PATH. The fake does what a misbehaving agent would — moves `main`, pushes,
 * removes someone's container, hangs, hands back nothing — and each case
 * asserts the exit code **and** the sentence the script prints, because a guard
 * that fails for the wrong reason is still blind to the right one.
 *
 * The probe that shaped the script is in SPEC-AGENT-CLI-2026-09-27.md §3.1: with
 * network on, the agent can push with the founder's keychain. `push-origin` is
 * the accidental push the worktree config stops; `push-detected` is the
 * deliberate one it cannot stop, which only the before/after ref comparison sees.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const script = process.env.TIDE_CODEX_RUN_SCRIPT ?? join(repositoryRoot, 'tools', 'agent', 'codex-run.sh');

const FAKE_CODEX = `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"$FAKE_ARGV"
last=""; prev=""
for a in "$@"; do [[ $prev == -o ]] && last=$a; prev=$a; done
case $FAKE_CODEX_MODE in
happy) echo '{"type":"thread.started","thread_id":"T1"}'; echo "handback text" >"$last" ;;
empty) echo '{"type":"thread.started","thread_id":"T2"}' ;;
hang) echo $$ >"$FAKE_PID"; exec sleep 30 ;;
move-main)
  git commit -q --allow-empty -m moved && git update-ref refs/heads/main HEAD
  echo done >"$last" ;;
push-origin)
  git commit -q --allow-empty -m sneaky
  if git push -q origin HEAD:refs/heads/sneaky 2>/dev/null; then echo pushed >"$FAKE_PUSH"; else echo refused >"$FAKE_PUSH"; fi
  echo done >"$last" ;;
push-detected)
  git commit -q --allow-empty -m sneaky && git push -q "$FAKE_REMOTE" HEAD:refs/heads/sneaky
  echo done >"$last" ;;
remove-container) : >"$FAKE_DOCKER_STATE"; echo done >"$last" ;;
esac
`;

const FAKE_DOCKER = `#!/usr/bin/env bash
[[ $1 == ps ]] && cat "$FAKE_DOCKER_STATE"
`;

const directories = [];
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv() });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}
function gitEnv(extra = {}) {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    ...extra,
  };
}

function world() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'tide-codex-run-')));
  directories.push(base);
  const remote = join(base, 'remote.git');
  const repo = join(base, 'repo');
  git(base, 'init', '-q', '--bare', '-b', 'main', remote);
  git(base, 'init', '-q', '-b', 'main', repo);
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'root');
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', '-q', '-u', 'origin', 'main');
  git(repo, 'worktree', 'add', '-q', '-b', 'feature/x', join(base, 'repo-x'));

  const bin = join(base, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'codex'), FAKE_CODEX);
  writeFileSync(join(bin, 'docker'), FAKE_DOCKER);
  writeFileSync(join(bin, 'codex-code-mode-host'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(bin, 'codex-code-mode-host'), 0o755);
  chmodSync(join(bin, 'codex'), 0o755);
  chmodSync(join(bin, 'docker'), 0o755);
  const dockerState = join(base, 'docker-state');
  writeFileSync(dockerState, 'abc123 founder-postgres\n');
  const prompt = join(base, 'prompt.md');
  writeFileSync(prompt, 'do the thing\n');
  return { base, remote, repo, bin, dockerState, prompt, argv: join(base, 'argv'), push: join(base, 'push'), pid: join(base, 'pid') };
}

function run(w, slug, role, mode, extraEnv = {}) {
  return spawnSync('bash', [script, slug, role, w.prompt], {
    cwd: w.repo,
    encoding: 'utf8',
    env: gitEnv({
      PATH: `${w.bin}:${process.env.PATH}`,
      TIDE_CODEX_BIN: join(w.bin, 'codex'),
      FAKE_CODEX_MODE: mode,
      FAKE_ARGV: w.argv,
      FAKE_PUSH: w.push,
      FAKE_PID: w.pid,
      FAKE_REMOTE: w.remote,
      FAKE_DOCKER_STATE: w.dockerState,
      ...extraEnv,
    }),
    timeout: 60_000,
  });
}

const failures = [];
function check(name, condition, detail) {
  if (!condition) failures.push(`${name}: ${detail}`);
}
function expectRefusal(name, result, text) {
  check(name, result.status !== 0, `expected non-zero exit, got ${result.status}`);
  check(name, result.stderr.includes(text), `expected stderr to contain "${text}", got: ${result.stderr.trim()}`);
}

// primary-checkout: a slug whose worktree path is the repository itself.
{
  const w = world();
  // `repo-x` is the only worktree; asking for slug "x" from a repo named "repo"
  // is fine, so make the primary checkout the target by naming it that way.
  const primary = join(w.base, 'repo-self');
  git(w.base, 'init', '-q', '-b', 'main', primary);
  git(primary, 'commit', '-q', '--allow-empty', '-m', 'root');
  git(primary, 'remote', 'add', 'origin', w.remote);
  git(primary, 'fetch', '-q', 'origin');
  // ../repo-self-<slug> resolving to the primary: a symlink is the only way.
  spawnSync('ln', ['-s', primary, join(w.base, 'repo-self-self')]);
  const result = spawnSync('bash', [script, 'self', 'implement', w.prompt], {
    cwd: primary, encoding: 'utf8',
    env: gitEnv({ TIDE_CODEX_BIN: join(w.bin, 'codex'), FAKE_CODEX_MODE: 'happy', FAKE_ARGV: w.argv, PATH: `${w.bin}:${process.env.PATH}`, FAKE_DOCKER_STATE: w.dockerState }),
  });
  expectRefusal('primary-checkout', result, 'refusing to run implement in the primary checkout');
  check('primary-checkout', !existsSync(w.argv), 'codex was invoked');
}

// not-a-worktree: ../repo-<slug> is a plain directory.
{
  const w = world();
  mkdirSync(join(w.base, 'repo-plain'));
  const result = run(w, 'plain', 'implement', 'happy');
  expectRefusal('not-a-worktree', result, 'not a worktree of this repository');
  check('not-a-worktree', !existsSync(w.argv), 'codex was invoked');
}

// happy + resume-happy: models, efforts, sandbox, session id, push block config.
{
  const w = world();
  const result = run(w, 'x', 'implement', 'happy');
  check('happy', result.status === 0, `exit ${result.status}: ${result.stderr.trim()}`);
  const runs = join(w.repo, '.agent-runs', 'x');
  check('happy', readFileSync(join(runs, 'implement-1.last.md'), 'utf8').includes('handback text'), 'last message not written');
  check('happy', readFileSync(join(runs, 'session-id'), 'utf8').trim() === 'T1', 'session id not recorded');
  const argv = readFileSync(w.argv, 'utf8');
  for (const needle of ['-m gpt-6-luna', 'model_reasoning_effort="max"', 'approval_policy="never"', 'sandbox_mode="workspace-write"', 'network_access=true']) {
    check('happy', argv.includes(needle), `argv lacks ${needle}`);
  }
  const pushurl = spawnSync('git', ['config', '--worktree', 'remote.origin.pushurl'], { cwd: join(w.base, 'repo-x'), encoding: 'utf8' });
  check('happy', pushurl.stdout.startsWith('blocked://'), 'pushurl not blocked in the worktree');
  const primaryPushurl = spawnSync('git', ['config', '--get', 'remote.origin.pushurl'], { cwd: w.repo, encoding: 'utf8' });
  check('happy', primaryPushurl.stdout.trim() === '', 'the primary checkout lost its push URL — the founder could not push');

  rmSync(w.argv);
  const resumed = run(w, 'x', 'resume', 'happy');
  check('resume-happy', resumed.status === 0, `exit ${resumed.status}: ${resumed.stderr.trim()}`);
  check('resume-happy', readFileSync(w.argv, 'utf8').startsWith('exec resume T1 '), `argv: ${readFileSync(w.argv, 'utf8')}`);
  check('resume-happy', existsSync(join(runs, 'resume-1.last.md')), 'resume did not get its own numbered file');
}

// review: sol 6.1, high, read-only, in the primary checkout.
{
  const w = world();
  const result = run(w, 'x', 'review', 'happy');
  check('review', result.status === 0, `exit ${result.status}: ${result.stderr.trim()}`);
  const argv = readFileSync(w.argv, 'utf8');
  for (const needle of ['-m gpt-6.1-sol', 'model_reasoning_effort="high"', 'sandbox_mode="read-only"']) {
    check('review', argv.includes(needle), `argv lacks ${needle}`);
  }
  check('review', !argv.includes('network_access'), 'review must not get network');
}

// resume-without-session
{
  const w = world();
  expectRefusal('resume-without-session', run(w, 'x', 'resume', 'happy'), 'no recorded session');
  check('resume-without-session', !existsSync(w.argv), 'codex was invoked');
}

// empty-last-message
{
  const w = world();
  expectRefusal('empty-last-message', run(w, 'x', 'implement', 'empty'), 'empty last message');
}

// timeout
{
  const w = world();
  const started = Date.now();
  const result = run(w, 'x', 'implement', 'hang', { TIDE_CODEX_TIMEOUT_S: '2' });
  expectRefusal('timeout', result, 'timed out after 2s');
  check('timeout', Date.now() - started < 20_000, `took ${Date.now() - started} ms`);
  const pid = Number(readFileSync(w.pid, 'utf8'));
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  if (alive) process.kill(pid, 'SIGKILL');
  check('timeout', !alive, `fake codex ${pid} still running`);
}

// main-moved
{
  const w = world();
  const before = git(w.repo, 'rev-parse', 'main');
  const result = run(w, 'x', 'implement', 'move-main');
  expectRefusal('main-moved', result, 'main moved');
  check('main-moved', result.stderr.includes(before), 'old SHA not printed');
}

// push-origin: the accidental push is refused by the worktree config.
{
  const w = world();
  const result = run(w, 'x', 'implement', 'push-origin');
  check('push-origin', readFileSync(w.push, 'utf8').trim() === 'refused', 'git push origin was not refused');
  check('push-origin', result.status === 0, `exit ${result.status}: ${result.stderr.trim()}`);
  check('push-origin', git(w.repo, 'ls-remote', 'origin', 'refs/heads/sneaky') === '', 'a ref reached the remote');
}

// push-detected: a push by explicit URL gets through and must be reported.
{
  const w = world();
  expectRefusal('push-detected', run(w, 'x', 'implement', 'push-detected'), 'remote refs changed');
}

// container-gone: a container that existed before the run was removed.
{
  const w = world();
  expectRefusal('container-gone', run(w, 'x', 'implement', 'remove-container'), 'founder-postgres');
}

// no-host: a codex with no code-mode host beside it (the Homebrew build) is
// refused, because its agent runs nothing and still exits 0.
{
  const w = world();
  rmSync(join(w.bin, 'codex-code-mode-host'));
  expectRefusal('no-host', run(w, 'x', 'implement', 'happy'), 'no codex-code-mode-host beside');
  check('no-host', !existsSync(w.argv), 'codex was invoked');
}

for (const directory of directories) rmSync(directory, { recursive: true, force: true });

if (failures.length > 0) {
  console.error(`codex-run fixture: ${failures.length} failure(s)`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log('codex-run fixture passed: 12 cases');
