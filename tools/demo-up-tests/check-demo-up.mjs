import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const repoRoot = new URL('../..', import.meta.url).pathname.replace(/\/$/u, '');
const scriptPath = join(repoRoot, 'tools', 'demo-up.sh');

const fakeDockerDirectory = mkdtempSync(join(tmpdir(), 'tide-demo-up-fixture-'));
const fakeDockerPath = join(fakeDockerDirectory, 'docker');
const fakeCurlPath = join(fakeDockerDirectory, 'curl');
writeFileSync(fakeDockerPath, `#!/bin/sh
set -eu
if [ "$1" = "compose" ] && [ "$2" = "version" ]; then
  exit 0
fi
if [ "$1" = "info" ]; then
  exit 0
fi
if [ "$1" = "compose" ] && [ "$2" = "--project-directory" ] && [ "$4" = "ps" ] && [ "$6" = "keycloak" ]; then
  printf 'fake-keycloak\\n'
  exit 0
fi
if [ "$1" = "inspect" ] && [ "$4" = "fake-keycloak" ]; then
  printf 'exited\\n'
  exit 0
fi
exit 1
`);
// chmod is intentionally done by the fixture at runtime so the repository
// contains no platform-specific executable-mode assumption.
chmodSync(fakeDockerPath, 0o755);
writeFileSync(fakeCurlPath, '#!/bin/sh\nexit 0\n');
chmodSync(fakeCurlPath, 0o755);

try {
  const result = spawnSync('bash', [scriptPath], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${fakeDockerDirectory}:${process.env.PATH ?? ''}`,
      DEMO_UP_TEST_MODE: 'missing-service',
      DEMO_UP_TEST_SERVICE: 'keycloak',
      DEMO_UP_TEST_TIMEOUT_SECONDS: '1',
    },
  });
  const output = `${result.stdout}${result.stderr}`;
  assert.notEqual(result.status, 0, 'a missing service must fail the startup script');
  assert.match(output, /keycloak/u, 'the failure must name the missing service');
  assert.match(output, /TIDE demo-up: FAIL/u, 'the failure must use the operator-facing prefix');
  assert.match(output, /docker compose up -d --build keycloak/u, 'the failure must include a repair command');
  console.log('demo-up fixture rejects an absent Keycloak service with a named repair.');
} finally {
  rmSync(fakeDockerDirectory, { recursive: true, force: true });
}
