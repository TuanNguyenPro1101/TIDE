#!/usr/bin/env node
/**
 * The negative fixture for `tools/agent/stray-processes.sh`.
 *
 * `AGENTS.md` said this guard had one, and its closing line said every guard in
 * the table does. Neither was true of this row until 2026-09-07: what had been
 * watched red in F64 was a stray planted by hand during that round, never a
 * committed fixture, and nothing anywhere ran the script. It is wired into
 * `dispose.sh` and `worktree.sh done`, so every round's disposal depended on it
 * and nothing checked it.
 *
 * That mattered the same week. The script died on its own `set -euo pipefail`:
 * `ps` exits non-zero for a pid that vanished between the `lsof` sample and the
 * `ps` sample, which failed the *assignment* one line above the check written
 * for exactly that race. It exited 1 with no output, and both callers read a
 * non-zero exit as "strays found" — so `worktree.sh done` refused to retire a
 * worktree over processes that no longer existed. `vanished-pid` below is that
 * case, made deterministic with a fake `lsof`, and it is red against the
 * script as it stood before `f5a86c9`.
 *
 * Deliberately not built, so nobody rebuilds it: a case for the missing-`lsof`
 * branch. Reaching it means running the script with a PATH that has no `lsof`
 * but still has git, ps, awk, sort, cut and tr — a shim tree more brittle than
 * the four lines it would guard, on a branch that already prints "this check
 * DID NOT RUN" and exits 2 rather than answering "clean".
 */
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
// Overridable so the watched-red claim above stays checkable rather than
// remembered: point it at the pre-f5a86c9 script and `vanished-pid` goes red.
//   git show f5a86c9^:tools/agent/stray-processes.sh > /tmp/old.sh
//   TIDE_STRAY_PROCESSES_SCRIPT=/tmp/old.sh pnpm stray-processes:test
const guard = process.env.TIDE_STRAY_PROCESSES_SCRIPT
  ?? join(repositoryRoot, 'tools', 'agent', 'stray-processes.sh');

function runGuard(target, pathPrefix) {
  const env = { ...process.env };
  if (pathPrefix) env.PATH = `${pathPrefix}:${env.PATH}`;
  // Run from the repository, never from `target`: a shell sitting in the
  // target directory is itself rooted there, and this guard is right to say so.
  return spawnSync('bash', [guard, target], { cwd: repositoryRoot, encoding: 'utf8', env });
}

/** A pid that certainly no longer exists: spawned, waited for, and reaped. */
async function deadPid() {
  const child = spawn('sh', ['-c', 'exit 0']);
  const pid = child.pid;
  await new Promise((resolve) => child.on('exit', resolve));
  return pid;
}

const directories = [];
function scratch(name) {
  const directory = mkdtempSync(join(tmpdir(), `tide-stray-${name}-`));
  directories.push(directory);
  // Resolved, and that is load-bearing. On macOS `mkdtemp` hands back
  // `/var/folders/...` while the guard does `cd "$target" && pwd -P` and gets
  // `/private/var/folders/...`. The first draft of this fixture wrote the
  // unresolved path into the fake `lsof`, so the guard's `awk` matched nothing,
  // the loop body never ran, and `vanished-pid` passed against the broken
  // script as happily as against the fixed one — a fixture that reached none of
  // the code it names.
  return realpathSync(directory);
}

let failures = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`ok   ${name}`);
    return;
  }
  failures += 1;
  console.error(`FAIL ${name}\n${detail}`);
}

try {
  // The control. A red below is the case, not the guard being broken.
  const clean = scratch('clean');
  const cleanRun = runGuard(clean);
  check(
    'clean — an empty directory answers "no stray processes" and exits 0',
    cleanRun.status === 0 && cleanRun.stdout.includes('no stray processes rooted in'),
    `exit ${cleanRun.status}\n${cleanRun.stdout}${cleanRun.stderr}`,
  );

  // WATCHED RED: a real process whose working directory is the target. This is
  // F63's shape — eleven shells blocked on a fifo, none of them named `node`,
  // which is why the `ps | grep` this replaced returned zero against them.
  const occupied = scratch('occupied');
  const stray = spawn('sh', ['-c', 'sleep 30'], { cwd: occupied, stdio: 'ignore' });
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  const strayRun = runGuard(occupied);
  check(
    'planted-stray — a live process rooted in the target is reported, exit 1',
    strayRun.status === 1
      && strayRun.stdout.includes('stray processes still rooted in')
      && strayRun.stdout.includes(String(stray.pid)),
    `exit ${strayRun.status} (expected 1, pid ${stray.pid})\n${strayRun.stdout}${strayRun.stderr}`,
  );
  stray.kill('SIGKILL');
  await new Promise((resolve) => stray.on('exit', resolve));

  // WATCHED RED against the pre-f5a86c9 script: `lsof` names a pid that is
  // already gone. The guard must answer "clean" — the process is not a stray,
  // it is not anything — rather than dying on the `ps` that cannot describe it.
  const vanished = scratch('vanished');
  const shim = scratch('shim');
  const gone = await deadPid();
  writeFileSync(join(shim, 'lsof'), `#!/bin/sh\nprintf 'p${gone}\\nn${vanished}\\n'\n`);
  chmodSync(join(shim, 'lsof'), 0o755);
  const vanishedRun = runGuard(vanished, shim);
  check(
    'vanished-pid — a pid that exited between the two samples is not a stray, and not a crash',
    vanishedRun.status === 0 && vanishedRun.stdout.includes('no stray processes rooted in'),
    `exit ${vanishedRun.status} (expected 0; before f5a86c9 this was 1 with no output)\n`
    + `${vanishedRun.stdout}${vanishedRun.stderr}`,
  );

  // The primary checkout stays refused, and says so rather than answering.
  const primaryRun = runGuard(repositoryRoot);
  check(
    'primary-checkout — refused with exit 2, because the answer there is noise',
    primaryRun.status === 2 && primaryRun.stderr.includes('refusing to check the primary checkout'),
    `exit ${primaryRun.status} (expected 2)\n${primaryRun.stdout}${primaryRun.stderr}`,
  );
} finally {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
}

if (failures > 0) process.exit(1);
console.log('\nstray-processes fixtures passed: 4 cases, 1 watched red.');
