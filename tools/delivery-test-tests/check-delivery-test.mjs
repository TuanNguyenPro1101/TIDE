import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const XLSX = require('xlsx');

const repositoryRoot = new URL('../..', import.meta.url).pathname.replace(/\/$/u, '');
const deliveryScript = join(repositoryRoot, 'deploy', 'delivery-test.sh');
const ciWorkflowPath = join(repositoryRoot, '.github', 'workflows', 'ci.yml');

// BRIEF-OS1 — MinIO withdrew its public images. The fixture is now a single
// Ceph RGW image (quay.io/ceph/ceph), and ci.yml is a third surface that
// names it directly (the new `object-store` job's `docker run`), so the
// guard now enumerates Compose, Kubernetes *and* ci.yml for one reference
// instead of two references over Compose and Kubernetes.
const f74ExpectedReference = 'quay.io/ceph/ceph:v19.2.3@sha256:af0c5903e901e329adabe219dfc8d0c3efc1f05102a753902f33ee16c26b6cee';

const f74PlatformChildDigests = new Set([
  '7c69e59beaeea61ca714e71cb84ff6d5e533db7f1fd84143dd9ba6649a5fd2ec',
  '865adb13cc6c0c0fbea23e7217ecf1555975816a8b999792b54d1f5c3fea0717',
]);

// Any `ceph/ceph` reference, anywhere in the text: a YAML `image:` line, a
// `docker run` argument, or a shell constant assignment.
const f74ReferencePattern = /quay\.io\/ceph\/ceph:[^\s'"@]+@sha256:[0-9a-f]{64}/gu;

function f74ExtractReferences(contents) {
  return [...contents.matchAll(f74ReferencePattern)].map((match) => match[0]);
}

function f74ExtractScriptReferences(contents, constantName) {
  const pattern = new RegExp(`^${constantName}='([^']+)'$`, 'gmu');
  return [...contents.matchAll(pattern)].map((match) => match[1]);
}

function f74DescribeReference(reference) {
  const match = /^(quay\.io\/ceph\/ceph):([^@]+)@(sha256:([0-9a-f]{64}))$/u.exec(reference ?? '');
  const digest = match?.[3] ?? null;
  const digestHex = match?.[4] ?? null;
  return {
    reference,
    namespace: match?.[1] ?? null,
    releaseTag: match?.[2] ?? null,
    digest,
    digestHexLength: digestHex?.length ?? null,
    isExpectedIndex: reference === f74ExpectedReference,
    isPlatformChild: digestHex !== null && f74PlatformChildDigests.has(digestHex),
  };
}

// Re-scoped, not kept (BRIEF-OS1 v3): the original ban was never about Docker
// Hub in general, only that MinIO's own images failed to pull from there
// (BRIEF-F74.md:15-31). Ceph publishes to quay.io, so the ban is now "the
// reference is on the registry its project publishes to" — anything naming
// `ceph/ceph` outside `quay.io/` is wrong regardless of pinning.
const f74WrongRegistryPattern = /(?<!quay\.io\/)\bceph\/ceph(?::\S+)?/gu;

function f74CollectWrongRegistryReferences(fileName, contents) {
  return [...contents.matchAll(f74WrongRegistryPattern)].map((match) => ({ file: fileName, reference: match[0] }));
}

function f74AssertSurfaceParity(surfaces) {
  const details = [];
  const wrongRegistry = [];
  for (const { file, contents } of surfaces) {
    const references = f74ExtractReferences(contents);
    assert.ok(references.length > 0, `${file} must name the F74 object-store image reference at least once`);
    for (const reference of references) {
      const described = f74DescribeReference(reference);
      assert.ok(described.isExpectedIndex, `${file} names ${reference}, which is not the approved pinned index ${f74ExpectedReference}`);
      assert.ok(!described.isPlatformChild, `${file} names a platform-child digest, not the multi-arch index: ${reference}`);
      details.push({ file, reference });
    }
    wrongRegistry.push(...f74CollectWrongRegistryReferences(file, contents));
  }
  assert.deepEqual(wrongRegistry, [], 'F74 object-store references must be on the registry the project publishes to (quay.io)');
  return details;
}

const composeContents = readFileSync(join(repositoryRoot, 'docker-compose.yml'), 'utf8');
const dependencyContents = readFileSync(join(repositoryRoot, 'deploy', 'delivery-dependencies.yaml'), 'utf8');
const deliveryContents = readFileSync(deliveryScript, 'utf8');
const ciWorkflowContents = readFileSync(ciWorkflowPath, 'utf8');

function assertM6DeliveryLegs(contents) {
  const requiredFragments = [
    "echo 'M6_DELIVERY_REGISTER_PUBLISH=PASS'",
    '/api/template-versions/${M6_REGISTER_TEMPLATE_VERSION_ID}/publish',
    "echo 'M6_DELIVERY_RESULT_GENERATE=PASS'",
    "echo 'DL1_DELIVERY_RESULT_DUE_AT=PASS'",
    '/api/template-versions/${M6_RESULT_TEMPLATE_VERSION_ID}/objective-result',
    '{\\"tvId\\":\\"${M6_RESULT_TEMPLATE_VERSION_ID}\\",\\"periodId\\":\\"${OBJECTIVE_REGISTER_QUARTER_PERIOD_ID}\\",\\"scenarioId\\":\\"00000000-0000-4000-8000-000000000601\\",\\"hvId\\":\\"00000000-0000-4000-8000-000000000201\\",\\"entityId\\":\\"00000000-0000-4000-8000-000000000102\\"}',
    "echo 'M6_DELIVERY_OBJECTIVE_REPORT=PASS'",
    '/api/reports/objectives?periodId=${OBJECTIVE_REGISTER_QUARTER_PERIOD_ID}',
    "echo 'M6_DELIVERY_TEXT_XLSX=PASS'",
    'prove_export XLSX 504b unit-a-demo "$M6_RESULT_SUBMISSION_ID" Q3 \'M6 exact alpha explanation\'',
  ];
  for (const fragment of requiredFragments) {
    assert.equal(contents.split(fragment).length - 1, 1, `delivery flow must contain exactly one ${fragment}`);
  }
  assert.equal(
    contents.split('prove_m6_objective_delivery "$PUBLISH_TOKEN"').length - 1,
    1,
    'the main ingress flow must invoke the M6 objective delivery witness exactly once',
  );
}

assertM6DeliveryLegs(deliveryContents);
for (const removed of [
  "echo 'M6_DELIVERY_REGISTER_PUBLISH=PASS'",
  '/api/template-versions/${M6_REGISTER_TEMPLATE_VERSION_ID}/publish',
  "echo 'M6_DELIVERY_RESULT_GENERATE=PASS'",
  "echo 'DL1_DELIVERY_RESULT_DUE_AT=PASS'",
  '/api/template-versions/${M6_RESULT_TEMPLATE_VERSION_ID}/objective-result',
  '{\\"tvId\\":\\"${M6_RESULT_TEMPLATE_VERSION_ID}\\",\\"periodId\\":\\"${OBJECTIVE_REGISTER_QUARTER_PERIOD_ID}\\",\\"scenarioId\\":\\"00000000-0000-4000-8000-000000000601\\",\\"hvId\\":\\"00000000-0000-4000-8000-000000000201\\",\\"entityId\\":\\"00000000-0000-4000-8000-000000000102\\"}',
  "echo 'M6_DELIVERY_OBJECTIVE_REPORT=PASS'",
  '/api/reports/objectives?periodId=${OBJECTIVE_REGISTER_QUARTER_PERIOD_ID}',
  "echo 'M6_DELIVERY_TEXT_XLSX=PASS'",
  'prove_export XLSX 504b unit-a-demo "$M6_RESULT_SUBMISSION_ID" Q3 \'M6 exact alpha explanation\'',
  'prove_m6_objective_delivery "$PUBLISH_TOKEN"',
]) {
  assert.throws(
    () => assertM6DeliveryLegs(deliveryContents.replace(removed, '')),
    undefined,
    `deleting ${removed} must make the delivery fixture fail`,
  );
}
const f74Surfaces = [
  { file: 'docker-compose.yml', contents: composeContents },
  { file: 'deploy/delivery-dependencies.yaml', contents: dependencyContents },
  { file: '.github/workflows/ci.yml', contents: ciWorkflowContents },
];

// Invariant 1 & 2 (BRIEF-OS1): every fixture image is pinned by its
// multi-arch index digest, never a platform child, and the same reference
// appears on every surface — this enumerates all three.
f74AssertSurfaceParity(f74Surfaces);

// Invariant 3: the preflight resolves the same reference, before the cluster
// is built (delivery-test.sh:133-143 calls f74_preflight_dependency_images).
const preflightReferences = f74ExtractScriptReferences(deliveryContents, 'F74_OBJECT_STORE_REFERENCE');
assert.deepEqual(
  preflightReferences,
  [f74ExpectedReference],
  'delivery-test.sh must declare F74_OBJECT_STORE_REFERENCE exactly once, matching the pinned index',
);
assert.ok(
  !f74DescribeReference(f74ExpectedReference).isPlatformChild,
  'the pinned index reference must not itself be a platform-child digest',
);
console.log('F74 surface parity and immutable index pin fixture passed.');

// Negative fixture 1 (BRIEF-OS1 Part B): a surface whose reference differs
// from the others must fail.
{
  const mismatched = ciWorkflowContents.replace(f74ExpectedReference, f74ExpectedReference.replace('v19.2.3', 'v19.2.4'));
  assert.throws(
    () => f74AssertSurfaceParity([
      ...f74Surfaces.filter((surface) => surface.file !== '.github/workflows/ci.yml'),
      { file: '.github/workflows/ci.yml', contents: mismatched },
    ]),
    undefined,
    'a surface whose reference differs from the others must fail the F74 parity check',
  );
  console.log('WATCHED_RED f74-surface-mismatch');
}

// Negative fixture 2 (BRIEF-OS1 Part B): a reference pinned to a platform
// child (never the multi-arch index) must fail.
{
  const [platformChildDigest] = f74PlatformChildDigests;
  const platformChild = dependencyContents.replaceAll(
    /sha256:[0-9a-f]{64}/gu,
    `sha256:${platformChildDigest}`,
  );
  assert.throws(
    () => f74AssertSurfaceParity([
      ...f74Surfaces.filter((surface) => surface.file !== 'deploy/delivery-dependencies.yaml'),
      { file: 'deploy/delivery-dependencies.yaml', contents: platformChild },
    ]),
    undefined,
    'a reference pinned to a platform-child digest must fail the F74 parity check',
  );
  console.log('WATCHED_RED f74-platform-child-pin');
}

function createFakeCommands() {
  const directory = mkdtempSync(join(tmpdir(), 'tide-delivery-fixture-'));
  const dockerPath = join(directory, 'docker');
  const curlPath = join(directory, 'curl');
  const sleepPath = join(directory, 'sleep');
  const dockerScript = [
    '#!/bin/sh',
    'set -eu',
    "if [ \"$1\" = manifest ] && [ \"$2\" = inspect ]; then",
    "  printf '%s\\n' \"$3\" >> \"$FAKE_MANIFEST_LOG\"",
    "  if [ \"$FAKE_MODE\" = manifest-denied ] && [ \"$3\" = \"$F74_DENIED_REFERENCE\" ]; then",
    "    printf 'fake manifest denial for %s\\n' \"$3\" >&2",
    '    exit 1',
    '  fi',
    "  printf '{}\\n'",
    '  exit 0',
    'fi',
    'exit 1',
  ].join('\n');
  writeFileSync(dockerPath, dockerScript + '\n');
  writeFileSync(curlPath, `#!/bin/sh
set -eu
output=''
url=''
for argument in "$@"; do
  case "$argument" in
    --output) expect_output=1 ;;
    http://*) url="$argument" ;;
    *)
      if [ "\${expect_output:-0}" = '1' ]; then
        output="$argument"
        unset expect_output
      fi
      ;;
  esac
done
printf '%s\\n' "$*" >> "$FAKE_CURL_LOG"
write_body() {
  printf '%s' "$1" > "$output"
}
write_status() {
  printf '%s' "$1"
}
if printf '%s' "$url" | grep -q '/protocol/openid-connect/token'; then
  token_count=$(cat "$FAKE_TOKEN_COUNT")
  printf '%s' "$((token_count + 1))" > "$FAKE_TOKEN_COUNT"
  if [ "$FAKE_MODE" = 'refresh-failure' ]; then
    write_body '{"error":{"code":"INVALID_GRANT"}}'
    write_status 401
  else
    write_body '{"access_token":"refreshed-token"}'
    write_status 200
  fi
  exit 0
fi
if printf '%s' "$url" | grep -q '/api/submissions/'; then
  if printf '%s' "$url" | grep -q '/api/submissions/.*/export$'; then
    write_body '{"exportId":"fixture-export"}'
    write_status 202
    exit 0
  fi
  api_count=$(cat "$FAKE_API_COUNT")
  printf '%s' "$((api_count + 1))" > "$FAKE_API_COUNT"
  if [ "$api_count" -eq 0 ]; then
    write_body '{"error":{"code":"TOKEN_EXPIRED"}}'
    write_status 401
  elif [ "$FAKE_MODE" = 'refresh-success-submitted' ]; then
    write_body '{"submission":{"state":"SUBMITTED"}}'
    write_status 200
  else
    write_body '{"submission":{"state":"DRAFT"},"latestEvent":{"failureCode":"MIN_CASH_COMMENT_REQUIRED"}}'
    write_status 200
  fi
  exit 0
fi
if printf '%s' "$url" | grep -q '/api/exports/fixture-export/file'; then
  file_count=$(cat "$FAKE_FILE_COUNT")
  printf '%s' "$((file_count + 1))" > "$FAKE_FILE_COUNT"
  if [ "$FAKE_MODE" = 'export-file-500' ]; then
    write_body '{"error":{"code":"FILE_UNAVAILABLE"}}'
    write_status 500
    exit 0
  fi
  if [ "$FAKE_MODE" = 'export-file-refresh' ] && [ "$file_count" -eq 0 ]; then
    write_body '{"error":{"code":"TOKEN_EXPIRED"}}'
    write_status 401
    exit 0
  fi
  {
    printf 'PK'
    i=0
    while [ "$i" -lt 120 ]; do printf 'x'; i=$((i + 1)); done
  } > "$output"
  write_status 200
  exit 0
fi
if printf '%s' "$url" | grep -q '/api/exports/fixture-export$'; then
  export_count=$(cat "$FAKE_EXPORT_COUNT")
  printf '%s' "$((export_count + 1))" > "$FAKE_EXPORT_COUNT"
  if [ "$FAKE_MODE" = 'export-401' ] || { [ "$FAKE_MODE" = 'export-refresh-success' ] && [ "$export_count" -eq 0 ]; }; then
    write_body '{"error":{"code":"TOKEN_EXPIRED"}}'
    write_status 401
  else
    write_body '{"state":"DONE"}'
    write_status 200
  fi
  exit 0
fi
write_body '{}'
write_status 404
`);
  writeFileSync(sleepPath, '#!/bin/sh\nexit 0\n');
  chmodSync(dockerPath, 0o755);
  chmodSync(curlPath, 0o755);
  chmodSync(sleepPath, 0o755);
  return directory;
}

function runFixture(mode, invocation) {
  const commandDirectory = createFakeCommands();
  const stateDirectory = mkdtempSync(join(tmpdir(), 'tide-delivery-state-'));
  const environment = {
    ...process.env,
    PATH: `${commandDirectory}:${process.env.PATH ?? ''}`,
    TIDE_DELIVERY_TEST_LIBRARY_ONLY: '1',
    FAKE_MODE: mode,
    FAKE_CURL_LOG: join(stateDirectory, 'curl.log'),
    FAKE_API_COUNT: join(stateDirectory, 'api.count'),
    FAKE_TOKEN_COUNT: join(stateDirectory, 'token.count'),
    FAKE_EXPORT_COUNT: join(stateDirectory, 'export.count'),
    FAKE_FILE_COUNT: join(stateDirectory, 'file.count'),
    FAKE_MANIFEST_LOG: join(stateDirectory, 'manifest.log'),
    F74_DENIED_REFERENCE: f74ExpectedReference,
  };
  writeFileSync(environment.FAKE_CURL_LOG, '');
  writeFileSync(environment.FAKE_API_COUNT, '0');
  writeFileSync(environment.FAKE_TOKEN_COUNT, '0');
  writeFileSync(environment.FAKE_EXPORT_COUNT, '0');
  writeFileSync(environment.FAKE_FILE_COUNT, '0');
  writeFileSync(environment.FAKE_MANIFEST_LOG, '');

  try {
    const result = spawnSync('bash', ['-c', `
      set +e
      source "$DELIVERY_SCRIPT"
      rm -rf "$TMP_DIR"
      TMP_DIR="$FIXTURE_TMP"
      mkdir -p "$TMP_DIR"
      ACCESS_TOKEN=expired-token
      ${invocation}
      fixture_status=$?
      printf 'fixture-status=%s\\n' "$fixture_status"
      exit "$fixture_status"
    `], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        ...environment,
        DELIVERY_SCRIPT: deliveryScript,
        FIXTURE_TMP: stateDirectory,
      },
    });
    return {
      ...result,
      output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
      apiCalls: Number.parseInt(String(requireText(environment.FAKE_API_COUNT)), 10),
      tokenCalls: Number.parseInt(String(requireText(environment.FAKE_TOKEN_COUNT)), 10),
      exportCalls: Number.parseInt(String(requireText(environment.FAKE_EXPORT_COUNT)), 10),
      fileCalls: Number.parseInt(String(requireText(environment.FAKE_FILE_COUNT)), 10),
      manifestReferences: readFileSync(environment.FAKE_MANIFEST_LOG, 'utf8').trim().split('\n').filter(Boolean),
    };
  } finally {
    rmSync(commandDirectory, { recursive: true, force: true });
    rmSync(stateDirectory, { recursive: true, force: true });
  }
}

function requireText(path) {
  return readFileSync(path, 'utf8').trim();
}

const manifestDenied = runFixture('manifest-denied', 'f74_preflight_dependency_images');
assert.notEqual(
  manifestDenied.status,
  0,
  'a denied dependency manifest must fail the preflight:\n' + manifestDenied.output,
);
assert.ok(
  manifestDenied.output.includes('[delivery-test] dependency image unavailable: ' + f74ExpectedReference),
  manifestDenied.output,
);
assert.deepEqual(
  manifestDenied.manifestReferences,
  [f74ExpectedReference],
  'the denial case must inspect the single F74 object-store reference once',
);

const manifestSuccess = runFixture('manifest-success', 'f74_preflight_dependency_images');
assert.equal(manifestSuccess.status, 0, manifestSuccess.output);
assert.ok(
  manifestSuccess.output.includes('[delivery-test] dependency image resolved: ' + f74ExpectedReference),
  manifestSuccess.output,
);
assert.deepEqual(
  manifestSuccess.manifestReferences,
  [f74ExpectedReference],
  'the success case must inspect the single F74 object-store reference once',
);

const exportFailure = runFixture('export-401', 'prove_export XLSX 504b');
assert.notEqual(exportFailure.status, 0, 'a non-200 export poll must fail');
assert.match(exportFailure.output, /export poll returned HTTP 401 code=TOKEN_EXPIRED after .*\(1 polls\)/u);
assert.equal(exportFailure.exportCalls, 1, 'the export poll must stop on the first HTTP failure');

const exportRefresh = runFixture('export-refresh-success', 'prove_export XLSX 504b demo-user');
assert.equal(exportRefresh.status, 0, `an export may recover once after a 401 refresh: ${exportRefresh.output}`);
assert.equal(exportRefresh.exportCalls, 2, 'the export refresh path must make one retry poll');
assert.equal(exportRefresh.tokenCalls, 1, 'the export refresh path may refresh only once');

const submittedRefresh = runFixture('refresh-success-submitted', 'wait_until_submitted expired-submission submission-id demo-user');
assert.equal(submittedRefresh.status, 0, `a submit poll must recover once after a 401 refresh: ${submittedRefresh.output}`);
assert.equal(submittedRefresh.apiCalls, 2);
assert.equal(submittedRefresh.tokenCalls, 1);

const failedRefresh = runFixture('refresh-success-failed', 'wait_until_failed_submit expired-submission submission-id MIN_CASH_COMMENT_REQUIRED demo-user');
assert.equal(failedRefresh.status, 0, `the failed-submit poll must recover once after a 401 refresh: ${failedRefresh.output}`);
assert.equal(failedRefresh.apiCalls, 2);
assert.equal(failedRefresh.tokenCalls, 1);

const refreshFailure = runFixture('refresh-failure', 'wait_until_submitted expired-submission submission-id demo-user');
assert.notEqual(refreshFailure.status, 0, `a failed token refresh must fail the poll: ${refreshFailure.output}`);
assert.match(refreshFailure.output, /token request for demo-user returned HTTP 401/u);
assert.equal(refreshFailure.apiCalls, 1);
assert.equal(refreshFailure.tokenCalls, 1);

// The download is a separate request from the poll, and CI proved it needs its
// own proof: the poll refreshed an expired token, the download kept using the
// run-global one, and all we learned was "export file GET failed".
const exportFileFailure = runFixture('export-file-500', 'prove_export XLSX 504b demo-user');
assert.notEqual(exportFileFailure.status, 0, 'a non-200 export file GET must fail');
assert.match(exportFileFailure.output, /export file GET returned HTTP 500 code=FILE_UNAVAILABLE after/u);

const exportFileRefresh = runFixture('export-file-refresh', 'prove_export XLSX 504b demo-user');
assert.equal(exportFileRefresh.status, 0, `an export file GET may recover once after a 401 refresh: ${exportFileRefresh.output}`);
assert.equal(exportFileRefresh.fileCalls, 2, 'the file GET refresh path must make one retry');
assert.equal(exportFileRefresh.tokenCalls, 1, 'the file GET may refresh only once');

const workbookFixtureDirectory = mkdtempSync(join(tmpdir(), 'tide-m6-xlsx-fixture-'));
const workbookFixture = join(workbookFixtureDirectory, 'objective-result.xlsx');
const workbook = XLSX.utils.book_new();
const worksheet = XLSX.utils.aoa_to_sheet([['header'], ['ignored'], ['M6 exact alpha explanation']]);
XLSX.utils.book_append_sheet(workbook, worksheet, 'OBJECTIVES');
writeFileSync(workbookFixture, XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' }));
const exactText = spawnSync('bash', ['-c', `set -eu; source "$DELIVERY_SCRIPT"; assert_xlsx_text_at_cell "$WORKBOOK_FIXTURE" OBJECTIVES A3 "M6 exact alpha explanation"`], {
  cwd: repositoryRoot,
  encoding: 'utf8',
  env: { ...process.env, DELIVERY_SCRIPT: deliveryScript, WORKBOOK_FIXTURE: workbookFixture, TIDE_DELIVERY_TEST_LIBRARY_ONLY: '1' },
});
assert.equal(exactText.status, 0, `the XLSX content helper must accept the exact literal: ${exactText.stdout}\n${exactText.stderr}`);
const wrongText = spawnSync('bash', ['-c', `set +e; source "$DELIVERY_SCRIPT"; assert_xlsx_text_at_cell "$WORKBOOK_FIXTURE" OBJECTIVES A3 "M6 different literal"`], {
  cwd: repositoryRoot,
  encoding: 'utf8',
  env: { ...process.env, DELIVERY_SCRIPT: deliveryScript, WORKBOOK_FIXTURE: workbookFixture, TIDE_DELIVERY_TEST_LIBRARY_ONLY: '1' },
});
assert.notEqual(wrongText.status, 0, 'the XLSX content helper must reject a different literal in the same non-trivial PK file');
rmSync(workbookFixtureDirectory, { recursive: true, force: true });
console.log('M6 XLSX content helper exact-literal and wrong-literal controls passed.');

const emptyRoot = mkdtempSync(join(tmpdir(), 'tide-no-node-modules-'));
const missingModule = spawnSync('bash', ['-c', `set +e; source "$DELIVERY_SCRIPT"; REPOSITORY_ROOT="$EMPTY_ROOT"; require_xlsx_module`], {
  cwd: repositoryRoot,
  encoding: 'utf8',
  env: { ...process.env, DELIVERY_SCRIPT: deliveryScript, EMPTY_ROOT: emptyRoot, TIDE_DELIVERY_TEST_LIBRARY_ONLY: '1' },
});
assert.notEqual(missingModule.status, 0, 'the preflight must refuse a checkout without apps/api/node_modules/xlsx');
assert.match(missingModule.stderr, /missing prerequisite: apps\/api\/node_modules\/xlsx/u);
const presentModule = spawnSync('bash', ['-c', `set -eu; source "$DELIVERY_SCRIPT"; require_xlsx_module`], {
  cwd: repositoryRoot,
  encoding: 'utf8',
  env: { ...process.env, DELIVERY_SCRIPT: deliveryScript, TIDE_DELIVERY_TEST_LIBRARY_ONLY: '1' },
});
assert.equal(presentModule.status, 0, `the preflight must accept an installed checkout: ${presentModule.stderr}`);
rmSync(emptyRoot, { recursive: true, force: true });
console.log('M6 XLSX module preflight refuses a bare checkout and accepts an installed one.');

function runF45CleanupFixture(options) {
  const fixtureDirectory = mkdtempSync(join(tmpdir(), 'tide-f45-cleanup-'));
  const commandDirectory = join(fixtureDirectory, 'bin');
  mkdirSync(commandDirectory);

  const clusterState = join(fixtureDirectory, 'cluster.state');
  const registryState = join(fixtureDirectory, 'registry.state');
  const clusterDeleteState = join(fixtureDirectory, 'cluster-delete.state');
  const registryDeleteState = join(fixtureDirectory, 'registry-delete.state');
  const dockerNetworkState = join(fixtureDirectory, 'docker-network.state');
  const dockerImagesState = join(fixtureDirectory, 'docker-images.state');
  const hangingPidFile = join(fixtureDirectory, 'hanging.pid');
  const logs = {
    k3d: join(fixtureDirectory, 'k3d.log'),
    helm: join(fixtureDirectory, 'helm.log'),
    kubectl: join(fixtureDirectory, 'kubectl.log'),
    docker: join(fixtureDirectory, 'docker.log'),
    all: join(fixtureDirectory, 'docker-k3d.log'),
  };
  for (const logPath of Object.values(logs)) writeFileSync(logPath, '');

  const clusterPresent = options.clusterPresent ?? (options.kind === 'cluster' && options.resourcePresent);
  const registryPresent = options.registryPresent ?? (options.kind === 'registry' && options.resourcePresent);
  const dockerNetworkNames = options.dockerNetworkNames ?? (options.dockerNetworkPresent ? ['k3d-tide-local'] : []);
  writeFileSync(clusterState, clusterPresent ? 'present\n' : 'absent\n');
  writeFileSync(registryState, registryPresent ? 'present\n' : 'absent\n');
  const clusterDeleteAction = options.clusterDeleteAction ?? (options.kind === 'cluster' && options.deleteRemoves ? 'remove' : 'stay');
  const registryDeleteAction = options.registryDeleteAction ?? (options.kind === 'registry' && options.deleteRemoves ? 'remove' : 'stay');
  const clusterDeleteExit = options.clusterDeleteExit ?? (options.kind === 'cluster' ? (options.deleteExit ?? 0) : 0);
  const registryDeleteExit = options.registryDeleteExit ?? (options.kind === 'registry' ? (options.deleteExit ?? 0) : 0);
  writeFileSync(clusterDeleteState, clusterDeleteAction + ' ' + clusterDeleteExit + '\n');
  writeFileSync(registryDeleteState, registryDeleteAction + ' ' + registryDeleteExit + '\n');
  writeFileSync(dockerNetworkState, dockerNetworkNames.join('\n') + '\n');
  writeFileSync(dockerImagesState, (options.dockerImagesPresent ?? []).join('\n') + '\n');

  const environment = {
    ...process.env,
    PATH: commandDirectory + ':' + (process.env.PATH ?? ''),
    TIDE_DELIVERY_TEST_LIBRARY_ONLY: '1',
    TIDE_CLUSTER_NAME: 'tide-local',
    TIDE_REGISTRY_NAME: 'tide-registry',
    TIDE_KEEP_CLUSTER: '0',
    TIDE_KEEP_IMAGES: '0',
    DELIVERY_SCRIPT: deliveryScript,
    F45_TEMP_DIR: join(fixtureDirectory, 'tmp'),
    F45_KIND: options.kind ?? '',
    F45_NAME: options.name ?? '',
    F45_WAS_PRESENT: options.wasPresent ? '1' : '0',
    F45_CLUSTER_STATE: clusterState,
    F45_REGISTRY_STATE: registryState,
    F45_CLUSTER_DELETE_STATE: clusterDeleteState,
    F45_REGISTRY_DELETE_STATE: registryDeleteState,
    F45_CLUSTER_LIST_ACTION: options.clusterListAction ?? '',
    F45_REGISTRY_LIST_ACTION: options.registryListAction ?? '',
    F45_CLUSTER_LIST_NAME: options.clusterListName ?? (options.kind === 'cluster' ? (options.listName ?? 'tide-local') : 'tide-local'),
    F45_REGISTRY_LIST_NAME: options.registryListName ?? (options.kind === 'registry' ? (options.listName ?? 'tide-registry') : 'tide-registry'),
    F45_DOCKER_NETWORK_ACTION: options.dockerNetworkAction ?? '',
    F45_DOCKER_IMAGE_ACTION: options.dockerImageAction ?? '',
    F45_DOCKER_NETWORK_LIST_ACTION: options.dockerNetworkListAction ?? '',
    F45_DOCKER_IMAGE_LIST_ACTION: options.dockerImageListAction ?? '',
    F45_DOCKER_NETWORK_STATE: dockerNetworkState,
    F45_DOCKER_IMAGES_STATE: dockerImagesState,
    F45_HANGING_PID_FILE: hangingPidFile,
    F45_ALL_LOG: logs.all,
    F45_CLUSTER_LIST_TIMEOUT_SECONDS: '2',
    F45_REGISTRY_LIST_TIMEOUT_SECONDS: '2',
    F45_CLUSTER_DELETE_TIMEOUT_SECONDS: '2',
    F45_REGISTRY_DELETE_TIMEOUT_SECONDS: '2',
    F45_DOCKER_NETWORK_RM_TIMEOUT_SECONDS: '2',
    F45_DOCKER_IMAGE_RM_TIMEOUT_SECONDS: '2',
    F45_TEST_TIMEOUT_SECONDS: '2',
    F45_K3D_LOG: logs.k3d,
    F45_HELM_LOG: logs.helm,
    F45_KUBECTL_LOG: logs.kubectl,
    F45_DOCKER_LOG: logs.docker,
  };

  const k3dPath = join(commandDirectory, 'k3d');
  writeFileSync(k3dPath, `#!/bin/sh
set -eu
printf '%s\\n' "$*" >> "$F45_K3D_LOG"
printf 'k3d %s\\n' "$*" >> "$F45_ALL_LOG"
case "$1:$2" in
  cluster:list)
    if [ "$F45_CLUSTER_LIST_ACTION" = hang ]; then
      /bin/sleep 30 &
      hang_pid=$!
      printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
      wait "$hang_pid"
    fi
    if [ "$F45_CLUSTER_LIST_ACTION" = fail ]; then exit 1; fi
    if [ "$(cat "$F45_CLUSTER_STATE")" = 'present' ]; then
      printf '%s\\n' "$F45_CLUSTER_LIST_NAME"
    fi
    ;;
  registry:list)
    if [ "$F45_REGISTRY_LIST_ACTION" = hang ]; then
      /bin/sleep 30 &
      hang_pid=$!
      printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
      wait "$hang_pid"
    fi
    if [ "$F45_REGISTRY_LIST_ACTION" = fail ]; then exit 1; fi
    if [ "$(cat "$F45_REGISTRY_STATE")" = 'present' ]; then
      printf '%s\\n' "$F45_REGISTRY_LIST_NAME"
    fi
    ;;
  cluster:delete)
    IFS=' ' read -r delete_action delete_exit < "$F45_CLUSTER_DELETE_STATE"
    if [ "$delete_action" = 'hang' ]; then
      /bin/sleep 30 &
      hang_pid=$!
      printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
      wait "$hang_pid"
    fi
    if [ "$delete_action" = 'remove' ]; then
      printf '%s\\n' absent > "$F45_CLUSTER_STATE"
    fi
    exit "$delete_exit"
    ;;
  registry:delete)
    IFS=' ' read -r delete_action delete_exit < "$F45_REGISTRY_DELETE_STATE"
    if [ "$delete_action" = 'hang' ]; then
      /bin/sleep 30 &
      hang_pid=$!
      printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
      wait "$hang_pid"
    fi
    if [ "$delete_action" = 'remove' ]; then
      printf '%s\\n' absent > "$F45_REGISTRY_STATE"
    fi
    exit "$delete_exit"
    ;;
  *)
    exit 64
    ;;
esac
`);
  chmodSync(k3dPath, 0o755);

  for (const [command, logVariable] of [
    ['helm', 'F45_HELM_LOG'],
    ['kubectl', 'F45_KUBECTL_LOG'],
    ['docker', 'F45_DOCKER_LOG'],
  ]) {
    const commandPath = join(commandDirectory, command);
    const commandBody = command === 'docker' ? `#!/bin/sh
set -eu
printf '%s\\n' "$*" >> "$${logVariable}"
printf 'docker %s\\n' "$*" >> "$F45_ALL_LOG"
if [ "$1:$2" = 'network:rm' ] && [ "$F45_DOCKER_NETWORK_ACTION" = hang ]; then
  /bin/sleep 30 &
  hang_pid=$!
  printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
  wait "$hang_pid"
fi
if [ "$1:$2" = 'image:rm' ] && [ "$F45_DOCKER_IMAGE_ACTION" = hang ]; then
  /bin/sleep 30 &
  hang_pid=$!
  printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
  wait "$hang_pid"
fi
if [ "$1:$2" = 'network:rm' ] && [ "$F45_DOCKER_NETWORK_ACTION" = fail ]; then exit 1; fi
if [ "$1:$2" = 'image:rm' ] && [ "$F45_DOCKER_IMAGE_ACTION" = fail ]; then exit 1; fi
if [ "$1:$2" = 'network:ls' ]; then
  if [ "$F45_DOCKER_NETWORK_LIST_ACTION" = hang ]; then
    /bin/sleep 30 &
    hang_pid=$!
    printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
    wait "$hang_pid"
  fi
  if [ "$F45_DOCKER_NETWORK_LIST_ACTION" = fail ]; then exit 1; fi
  cat "$F45_DOCKER_NETWORK_STATE"
  exit 0
fi
if [ "$1:$2" = 'image:ls' ]; then
  if [ "$F45_DOCKER_IMAGE_LIST_ACTION" = hang ]; then
    /bin/sleep 30 &
    hang_pid=$!
    printf '%s\\n' "$hang_pid" > "$F45_HANGING_PID_FILE"
    wait "$hang_pid"
  fi
  if [ "$F45_DOCKER_IMAGE_LIST_ACTION" = fail ]; then exit 1; fi
  cat "$F45_DOCKER_IMAGES_STATE"
  exit 0
fi
exit 0
` : '#!/bin/sh\nset -eu\nprintf "%s\\n" "$*" >> "$' + logVariable + '"\nexit 0\n';
    writeFileSync(commandPath, commandBody);
    chmodSync(commandPath, 0o755);
  }

  const startedAt = process.hrtime.bigint();
  const result = spawnSync('bash', ['-c', `
    source "$DELIVERY_SCRIPT"
    set +e
    rm -rf "$TMP_DIR"
    TMP_DIR="$F45_TEMP_DIR"
    mkdir -p "$TMP_DIR"
    if [ "$F45_RUN_HELPER" = '1' ]; then
      case "$F45_HELPER_KIND" in
        network) f45_run_bounded "$F45_TEST_TIMEOUT_SECONDS" "$TMP_DIR/bounded.stdout" docker network rm k3d-tide-local ;;
        image) f45_run_bounded "$F45_TEST_TIMEOUT_SECONDS" "$TMP_DIR/bounded.stdout" docker image rm -f localhost:5111/tide-api:f45-fixture ;;
      esac
      helper_status=$?
      printf 'bounded-status=%s\\n' "$helper_status"
      exit 0
    fi
    if [ "$F45_RUN_STARTUP" = '1' ]; then
      f45_check_resource_ownership
      startup_status=$?
      printf 'startup-status=%s\\n' "$startup_status"
      printf 'ownership-flags=%s|%s\\n' "$CLUSTER_WAS_PRESENT" "$REGISTRY_WAS_PRESENT"
      if [ "$F45_RUN_CLEANUP" = '1' ]; then
        if [ "$startup_status" -ne 0 ]; then exit "$startup_status"; fi
        DELIVERY_TEST_REACHED_THE_END=1
        true
        cleanup
      fi
      exit "$startup_status"
    fi
    if [ "$F45_RUN_CLEANUP" = '1' ]; then
      CLUSTER_WAS_PRESENT=0
      REGISTRY_WAS_PRESENT=0
      DELIVERY_TEST_REACHED_THE_END=1
      true
      cleanup
    else
      f45_dispose_owned "$F45_KIND" "$F45_NAME" "$F45_WAS_PRESENT"
      fixture_status=$?
      printf 'fixture-status=%s\\n' "$fixture_status"
      exit "$fixture_status"
    fi
  `], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      ...environment,
      TIDE_IMAGE_TAG: 'f45-fixture',
      F45_RUN_CLEANUP: options.runCleanup ? '1' : '0',
      F45_RUN_STARTUP: options.runStartup ? '1' : '0',
      F45_RUN_HELPER: options.runHelper ? '1' : '0',
      F45_HELPER_KIND: options.helperKind ?? '',
    },
  });
  const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
  let hangingPid = '';
  if (existsSync(hangingPidFile)) hangingPid = readFileSync(hangingPidFile, 'utf8').trim();
  let hangingPidDeadWhenReturned = false;
  if (hangingPid !== '') {
    try {
      const state = execFileSync('ps', ['-o', 'stat=', '-p', hangingPid], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      hangingPidDeadWhenReturned = state === '' || state.startsWith('Z');
    } catch {
      hangingPidDeadWhenReturned = true;
    }
    if (!hangingPidDeadWhenReturned) {
      try { process.kill(Number(hangingPid), 'SIGKILL'); } catch {}
    }
  }

  try {
    return {
      ...result,
      elapsedMs,
      hangingPidDeadWhenReturned,
      hangingPid,
      logs: Object.fromEntries(Object.entries(logs).map(([name, path]) => [name, readFileSync(path, 'utf8')])),
    };
  } finally {
    rmSync(fixtureDirectory, { recursive: true, force: true });
  }
}

const f45FixtureFailures = [];
function f45Check(label, assertion) {
  try {
    assertion();
  } catch (error) {
    f45FixtureFailures.push(label + ': ' + error.message);
  }
}

function f45AssertMarker(label, result, marker, expectedStream) {
  const otherStream = expectedStream === 'stdout' ? 'stderr' : 'stdout';
  f45Check(label + ' marker on ' + expectedStream, () => {
    assert.ok(result[expectedStream].includes(marker), marker + ' missing from ' + expectedStream + '\nstdout:\n' + result.stdout + '\nstderr:\n' + result.stderr);
  });
  f45Check(label + ' marker absent from ' + otherStream, () => {
    assert.ok(!result[otherStream].includes(marker), marker + ' unexpectedly appeared on ' + otherStream + '\n' + result[otherStream]);
  });
}

function f45DeleteInvocationCount(result, kind, name) {
  const expected = kind + ' delete ' + name;
  return result.logs.k3d.split('\n').filter((invocation) => invocation === expected).length;
}

const f45Kinds = [
  { kind: 'cluster', name: 'tide-local' },
  { kind: 'registry', name: 'tide-registry', listName: 'k3d-tide-registry' },
];
const f45DirectCases = [
  { id: 'K1', wasPresent: false, resourcePresent: false, deleteExit: 0, deleteRemoves: false, marker: 'NOT_CREATED', stream: 'stdout', deleteCalls: 0 },
  { id: 'K2', wasPresent: false, resourcePresent: true, deleteExit: 0, deleteRemoves: true, marker: 'DELETED', stream: 'stdout', deleteCalls: 1 },
  { id: 'K3', wasPresent: false, resourcePresent: true, deleteExit: 1, deleteRemoves: false, marker: 'FAILED', stream: 'stderr', deleteCalls: 1 },
  { id: 'K4', wasPresent: false, resourcePresent: true, deleteExit: 0, deleteRemoves: false, marker: 'FAILED', stream: 'stderr', deleteCalls: 1 },
  { id: 'K5', wasPresent: true, resourcePresent: true, deleteExit: 1, deleteRemoves: false, marker: 'SKIPPED_PREEXISTING', stream: 'stdout', deleteCalls: 0 },
  { id: 'K6', wasPresent: false, resourcePresent: true, deleteExit: 1, deleteRemoves: true, marker: 'DELETED', stream: 'stdout', deleteCalls: 1 },
];

for (const kindFixture of f45Kinds) {
  for (const fixture of f45DirectCases) {
    const label = fixture.id + ' ' + kindFixture.kind;
    const result = runF45CleanupFixture({
      ...fixture,
      kind: kindFixture.kind,
      name: kindFixture.name,
      listName: kindFixture.listName,
    });
    const marker = 'F45_' + kindFixture.kind.toUpperCase() + '_DELETE=' + fixture.marker + ' name=' + kindFixture.name;
    f45Check(label + ' exits 0', () => assert.equal(result.status, 0, result.stderr));
    f45AssertMarker(label, result, marker, fixture.stream);
    f45Check(label + ' delete invocation count', () => {
      assert.equal(f45DeleteInvocationCount(result, kindFixture.kind, kindFixture.name), fixture.deleteCalls, result.logs.k3d);
    });
    if (fixture.id === 'K1') {
      f45Check(label + ' has no FAILED text on stderr', () => assert.doesNotMatch(result.stderr, /FAILED/u));
    }
  }
}

const f45Cleanup = runF45CleanupFixture({
  runCleanup: true,
  clusterPresent: false,
  registryPresent: false,
  clusterDeleteExit: 0,
  registryDeleteExit: 1,
});
f45Check('K7 cleanup exits 0 with its success witness', () => assert.equal(f45Cleanup.status, 0,
  f45Cleanup.stderr + '\nk3d:\n' + f45Cleanup.logs.k3d + '\ndocker:\n' + f45Cleanup.logs.docker));
f45AssertMarker('K7 cluster', f45Cleanup, 'F45_CLUSTER_DELETE=NOT_CREATED name=tide-local', 'stdout');
f45AssertMarker('K7 registry', f45Cleanup, 'F45_REGISTRY_DELETE=NOT_CREATED name=tide-registry', 'stdout');
f45Check('K7 invokes no k3d delete', () => {
  assert.ok(f45Cleanup.logs.k3d.split('\n').every((invocation) => !invocation.includes(' delete ')), f45Cleanup.logs.k3d);
});
for (const command of ['k3d', 'helm', 'kubectl', 'docker']) {
  f45Check('K7 uses the fake ' + command + ' command', () => {
    assert.notEqual(f45Cleanup.logs[command].trim(), '', command + ' fake was not called');
  });
}

function f45AssertFixtureDidNotTimeOut(label, result) {
  f45Check(label + ' completed before the fixture spawn timeout', () => {
    assert.equal(result.error, undefined, result.error?.message ?? result.stderr);
    assert.ok(result.elapsedMs < 10_000, 'elapsed=' + result.elapsedMs + 'ms');
  });
}

function f45AssertHungMessageOnce(label, result) {
  f45Check(label + ' emits the hung-Docker message once', () => {
    const count = (result.stderr.match(/Docker did not answer within the limit and is probably hung/gu) ?? []).length;
    assert.equal(count, 1, result.stderr);
  });
}

function f45AssertNoDockerOrK3dAfter(label, result, invocation) {
  f45Check(label + ' makes no Docker or k3d call after the timeout', () => {
    const lines = result.logs.all.trim().split('\n').filter(Boolean);
    const timeoutIndex = lines.indexOf(invocation);
    assert.notEqual(timeoutIndex, -1, 'missing timed-out invocation ' + invocation + '\n' + result.logs.all);
    assert.deepEqual(lines.slice(timeoutIndex + 1), [], result.logs.all);
  });
}

// T1 — the wrong implementation has an unbounded k3d cluster list in a pipe.
const f45T1 = runF45CleanupFixture({ kind: 'cluster', name: 'tide-local', resourcePresent: true, clusterListAction: 'hang' });
f45AssertFixtureDidNotTimeOut('T1 bounded cluster list', f45T1);
f45AssertMarker('T1 cluster list timeout', f45T1, 'F45_CLUSTER_DELETE=UNKNOWN name=tide-local', 'stderr');
f45Check('T1 skips delete when the list times out', () => assert.equal(f45DeleteInvocationCount(f45T1, 'cluster', 'tide-local'), 0, f45T1.logs.k3d));
f45Check('T1 kills the hanging k3d child', () => assert.equal(f45T1.hangingPidDeadWhenReturned, true, 'pid=' + f45T1.hangingPid));

// T2 — a failed list is unknown, never the absent result used by old code.
for (const kindFixture of f45Kinds) {
  const listActionKey = kindFixture.kind === 'cluster' ? 'clusterListAction' : 'registryListAction';
  const result = runF45CleanupFixture({
    kind: kindFixture.kind,
    name: kindFixture.name,
    resourcePresent: true,
    [listActionKey]: 'fail',
    listName: kindFixture.listName,
  });
  f45AssertMarker('T2 failed ' + kindFixture.kind + ' list', result,
    'F45_' + kindFixture.kind.toUpperCase() + '_DELETE=UNKNOWN name=' + kindFixture.name, 'stderr');
  f45Check('T2 skips ' + kindFixture.kind + ' delete after list failure', () => {
    assert.equal(f45DeleteInvocationCount(result, kindFixture.kind, kindFixture.name), 0, result.logs.k3d);
  });
}

// T3 — the first timed-out delete stops every later k3d and Docker command.
const f45T3 = runF45CleanupFixture({ runCleanup: true, clusterPresent: true, registryPresent: false, clusterDeleteAction: 'hang' });
f45AssertFixtureDidNotTimeOut('T3 bounded cluster delete', f45T3);
f45AssertHungMessageOnce('T3 cluster delete timeout', f45T3);
f45AssertMarker('T3 cluster delete timeout', f45T3, 'F45_CLUSTER_DELETE=UNKNOWN name=tide-local', 'stderr');
f45AssertNoDockerOrK3dAfter('T3', f45T3, 'k3d cluster delete tide-local');
f45Check('T3 kills the hanging k3d child', () => assert.equal(f45T3.hangingPidDeadWhenReturned, true, 'pid=' + f45T3.hangingPid));

// T4 — full cleanup reports one actionable message and skips later Docker calls.
const f45T4 = runF45CleanupFixture({ runCleanup: true, clusterPresent: false, registryPresent: false, clusterListAction: 'hang' });
f45AssertFixtureDidNotTimeOut('T4 cleanup after cluster list timeout', f45T4);
f45AssertHungMessageOnce('T4 cluster list timeout', f45T4);
f45Check('T4 manual cleanup names both resources and every image tag', () => {
  const manual = f45T4.stderr;
  for (const expected of [
    'k3d cluster delete tide-local',
    'k3d registry delete tide-registry',
    'docker network rm k3d-tide-local',
    'localhost:5111/tide-api:f45-fixture',
    'localhost:5111/tide-web:f45-fixture',
    'localhost:5111/tide-api:f45-fixture-amd64',
    'localhost:5111/tide-web:f45-fixture-amd64',
    'localhost:5111/tide-api:f45-fixture-arm64',
    'localhost:5111/tide-web:f45-fixture-arm64',
  ]) assert.ok(manual.includes(expected), expected + ' missing from manual commands:\n' + manual);
});
f45Check('T4 skips network and image removal after the first timeout', () => {
  assert.doesNotMatch(f45T4.logs.docker, /network rm|image rm/u, f45T4.logs.docker);
});
f45Check('T4 kills the hanging k3d child', () => assert.equal(f45T4.hangingPidDeadWhenReturned, true, 'pid=' + f45T4.hangingPid));

// T5/T5b — startup refuses unknown ownership before any create/delete.
for (const fixture of [
  { id: 'T5', kind: 'registry', registryPresent: true, registryListAction: 'fail', text: 'registry list' },
  { id: 'T5b', kind: 'cluster', clusterPresent: true, clusterListAction: 'fail', text: 'cluster list' },
]) {
  const result = runF45CleanupFixture({ runStartup: true, ...fixture });
  f45Check(fixture.id + ' startup refuses unknown ownership', () => assert.notEqual(result.status, 0, result.stdout + result.stderr));
  f45Check(fixture.id + ' names the failed list', () => assert.match(result.stderr, new RegExp(fixture.text, 'u'), result.stderr));
  f45Check(fixture.id + ' invokes no k3d create or delete', () => {
    assert.doesNotMatch(result.logs.k3d, /\b(?:cluster|registry)\s+(?:create|delete)\b/u, result.logs.k3d);
  });
}

// T6/T6b/T6c — startup ownership flags reflect both resources and the alias.
const f45T6 = runF45CleanupFixture({ runStartup: true, clusterPresent: false, registryPresent: false });
f45Check('T6 accepts both resources absent and marks both unowned', () => {
  assert.equal(f45T6.status, 0, f45T6.stderr);
  assert.match(f45T6.stdout, /ownership-flags=0\|0/u, f45T6.stdout);
});

// T7a/T7b — the helper bounds each direct Docker removal and kills its child.
for (const fixture of [
  { id: 'T7a', helperKind: 'network', dockerNetworkAction: 'hang' },
  { id: 'T7b', helperKind: 'image', dockerImageAction: 'hang' },
]) {
  const result = runF45CleanupFixture({ runHelper: true, ...fixture });
  f45AssertFixtureDidNotTimeOut(fixture.id + ' bounded Docker command', result);
  f45Check(fixture.id + ' returns timeout status 124', () => assert.match(result.stdout, /bounded-status=124/u, result.stdout + result.stderr));
  f45Check(fixture.id + ' kills the hanging Docker child', () => assert.equal(result.hangingPidDeadWhenReturned, true, 'pid=' + result.hangingPid));
}

// T8 — cleanup failure is reflected in the run's final verdict.
const f45T8 = runF45CleanupFixture({ runCleanup: true, clusterPresent: false, registryPresent: false, clusterListAction: 'hang' });
f45AssertFixtureDidNotTimeOut('T8 cleanup verdict after list timeout', f45T8);
f45Check('T8 changes a passed run to exit 1', () => assert.equal(f45T8.status, 1, f45T8.stdout + f45T8.stderr));
f45Check('T8 emits the cleanup-unconfirmed verdict', () => assert.match(f45T8.stderr,
  /\[delivery-test\] the run passed, but cleanup could not confirm it removed what it created — see the F45 markers above/u, f45T8.stderr));
f45Check('T8 does not print the cleanup success line', () => assert.doesNotMatch(f45T8.stdout, /completed and cleaned up/u, f45T8.stdout));

// T8b — a delete that leaves its resource present is also unconfirmed cleanup.
const f45T8b = runF45CleanupFixture({
  runCleanup: true,
  clusterPresent: true,
  registryPresent: false,
  clusterDeleteAction: 'stay',
  clusterDeleteExit: 0,
});
f45Check('T8b marks a still-present cluster FAILED', () => {
  assert.match(f45T8b.stderr, /F45_CLUSTER_DELETE=FAILED name=tide-local/u, f45T8b.stderr);
});
f45Check('T8b changes a passed run to exit 1', () => assert.equal(f45T8b.status, 1, f45T8b.stdout + f45T8b.stderr));
f45Check('T8b emits the cleanup-unconfirmed verdict without success', () => {
  assert.match(f45T8b.stderr, /the run passed, but cleanup could not confirm it removed what it created/u, f45T8b.stderr);
  assert.doesNotMatch(f45T8b.stdout, /completed and cleaned up/u, f45T8b.stdout);
});

// T7c/T7d — the call sites in cleanup() itself are bounded.
for (const fixture of [
  { id: 'T7c', dockerNetworkAction: 'hang', invocation: 'docker network rm k3d-tide-local' },
  { id: 'T7d', dockerImageAction: 'hang', invocation: 'docker image rm -f localhost:5111/tide-api:f45-fixture localhost:5111/tide-web:f45-fixture localhost:5111/tide-api:f45-fixture-amd64 localhost:5111/tide-web:f45-fixture-amd64 localhost:5111/tide-api:f45-fixture-arm64 localhost:5111/tide-web:f45-fixture-arm64' },
]) {
  const result = runF45CleanupFixture({ runCleanup: true, clusterPresent: false, registryPresent: false, ...fixture });
  f45AssertFixtureDidNotTimeOut(fixture.id + ' cleanup Docker command', result);
  f45AssertHungMessageOnce(fixture.id + ' cleanup Docker timeout', result);
  f45Check(fixture.id + ' cleanup exits 1', () => assert.equal(result.status, 1, result.stdout + result.stderr));
  f45Check(fixture.id + ' kills the hanging Docker child', () => assert.equal(result.hangingPidDeadWhenReturned, true, 'pid=' + result.hangingPid));
  f45AssertNoDockerOrK3dAfter(fixture.id, result, fixture.invocation);
  f45Check(fixture.id + ' reports cleanup unconfirmed', () => assert.match(result.stderr,
    /the run passed, but cleanup could not confirm it removed what it created/u, result.stderr));
}

// T11/T12 — a prompt rm error is harmless only when a bounded listing proves
// the exact owned Docker resource or tags are already absent.
const dockerRemovalFailureFixtures = [
  { id: 'T11a', dockerNetworkAction: 'fail', expectedStatus: 0 },
  { id: 'T11b', dockerNetworkAction: 'fail', dockerNetworkPresent: true, marker: 'F45_DOCKER_NETWORK_RM=FAILED name=k3d-tide-local', expectedStatus: 1 },
  { id: 'T11c', dockerNetworkAction: 'fail', dockerNetworkListAction: 'fail', marker: 'F45_DOCKER_NETWORK_RM=UNKNOWN name=k3d-tide-local', expectedStatus: 1 },
  { id: 'T11d', dockerNetworkAction: 'fail', dockerNetworkNames: ['k3d-tide-local-neighbor'], expectedStatus: 0 },
  { id: 'T12a', dockerImageAction: 'fail', expectedStatus: 0 },
  { id: 'T12b', dockerImageAction: 'fail', dockerImagesPresent: ['localhost:5111/tide-api:f45-fixture'], marker: 'F45_DOCKER_IMAGE_RM=FAILED name=f45-fixture', expectedStatus: 1 },
  { id: 'T12c', dockerImageAction: 'fail', dockerImageListAction: 'fail', marker: 'F45_DOCKER_IMAGE_RM=UNKNOWN name=f45-fixture', expectedStatus: 1 },
  { id: 'T12d', dockerImageAction: 'fail', dockerImagesPresent: ['localhost:5111/tide-api:f45-fixture-neighbor'], expectedStatus: 0 },
];
for (const fixture of dockerRemovalFailureFixtures) {
  const result = runF45CleanupFixture({ runCleanup: true, clusterPresent: false, registryPresent: false, ...fixture });
  f45Check(fixture.id + ' does not time out', () => assert.ok(result.status !== null, result.error?.message));
  f45Check(fixture.id + ' uses §6 cleanup verdict', () => {
    assert.equal(result.status, fixture.expectedStatus, result.stdout + result.stderr);
    if (fixture.marker) {
      assert.ok(result.stderr.includes(fixture.marker), result.stderr);
      assert.match(result.stderr, /the run passed, but cleanup could not confirm it removed what it created/u, result.stderr);
      assert.doesNotMatch(result.stdout, /completed and cleaned up/u, result.stdout);
    } else {
      assert.match(result.stdout, /completed and cleaned up/u, result.stdout);
      assert.doesNotMatch(result.stderr, /F45_DOCKER_(?:NETWORK|IMAGE)_RM=(?:FAILED|UNKNOWN)/u, result.stderr);
    }
  });
}

for (const fixture of [
  { id: 'T11e', dockerNetworkAction: 'fail', dockerNetworkListAction: 'hang', invocation: 'docker network ls --format {{.Name}}', marker: 'F45_DOCKER_NETWORK_RM=UNKNOWN name=k3d-tide-local' },
  { id: 'T12e', dockerImageAction: 'fail', dockerImageListAction: 'hang', invocation: 'docker image ls --format {{.Repository}}:{{.Tag}}', marker: 'F45_DOCKER_IMAGE_RM=UNKNOWN name=f45-fixture' },
]) {
  const result = runF45CleanupFixture({ runCleanup: true, clusterPresent: false, registryPresent: false, ...fixture });
  f45AssertFixtureDidNotTimeOut(fixture.id + ' bounded post-check', result);
  f45AssertHungMessageOnce(fixture.id + ' post-check timeout', result);
  f45Check(fixture.id + ' exits 1 with an UNKNOWN cleanup marker', () => {
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.ok(result.stderr.includes(fixture.marker), result.stderr);
  });
  f45Check(fixture.id + ' kills the hanging Docker child', () => assert.equal(result.hangingPidDeadWhenReturned, true, 'pid=' + result.hangingPid));
  f45AssertNoDockerOrK3dAfter(fixture.id, result, fixture.invocation);
}

const f45T6b = runF45CleanupFixture({
  runStartup: true,
  clusterPresent: true,
  registryPresent: true,
  registryListName: 'k3d-tide-registry',
});
f45Check('T6b accepts both present resources including the k3d registry alias', () => {
  assert.equal(f45T6b.status, 0, f45T6b.stderr);
  assert.match(f45T6b.stdout, /ownership-flags=1\|1/u, f45T6b.stdout);
});

const f45T6c = runF45CleanupFixture({ runStartup: true, clusterPresent: false, registryPresent: true });
f45Check('T6c accepts absent cluster and present registry', () => {
  assert.equal(f45T6c.status, 0, f45T6c.stderr);
  assert.match(f45T6c.stdout, /ownership-flags=0\|1/u, f45T6c.stdout);
  assert.doesNotMatch(f45T6c.stderr, /refusing an existing cluster without/u, f45T6c.stderr);
});

// T9 proves the same-shell connection from startup ownership to cleanup.
const f45T9 = runF45CleanupFixture({
  runStartup: true,
  runCleanup: true,
  clusterPresent: true,
  registryPresent: true,
  registryListName: 'k3d-tide-registry',
});
f45Check('T9 preserves startup ownership through cleanup and exits 0', () => assert.equal(f45T9.status, 0, f45T9.stdout + f45T9.stderr));
f45AssertMarker('T9 cluster', f45T9, 'F45_CLUSTER_DELETE=SKIPPED_PREEXISTING name=tide-local', 'stdout');
f45AssertMarker('T9 registry', f45T9, 'F45_REGISTRY_DELETE=SKIPPED_PREEXISTING name=tide-registry', 'stdout');
f45Check('T9 does not delete either preexisting resource', () => {
  assert.doesNotMatch(f45T9.logs.k3d, /\b(?:cluster|registry) delete\b/u, f45T9.logs.k3d);
});

// T10 checks source placement and ownership of the startup assignments.
f45Check('T10 startup check runs after library-only and before cleanup trap', () => {
  const contents = readFileSync(deliveryScript, 'utf8');
  const startupName = 'f45_check_resource_ownership';
  const startupFunction = contents.match(/^f45_check_resource_ownership\(\) \{\n[\s\S]*?^\}/mu);
  assert.ok(startupFunction, 'missing ' + startupName + ' function');
  const startupFunctionStart = startupFunction.index;
  const startupFunctionEnd = startupFunctionStart + startupFunction[0].length;
  const libraryOnlyStart = contents.indexOf("if [[ \"${TIDE_DELIVERY_TEST_LIBRARY_ONLY:-0}\" == '1'");
  assert.notEqual(libraryOnlyStart, -1, 'missing library-only guard');
  const libraryOnlyReturn = contents.indexOf('  return 0\nfi', libraryOnlyStart);
  assert.notEqual(libraryOnlyReturn, -1, 'missing library-only return');
  const libraryOnlyEnd = libraryOnlyReturn + '  return 0\nfi'.length;
  const topLevelCalls = [...contents.matchAll(/^\s*f45_check_resource_ownership\s*$/gmu)];
  assert.equal(topLevelCalls.length, 1, 'expected one top-level startup call');
  const startupCall = topLevelCalls[0].index;
  const cleanupTrap = contents.search(/^trap cleanup EXIT$/mu);
  assert.ok(startupCall > libraryOnlyEnd, 'startup call must follow the library-only return');
  assert.ok(cleanupTrap > startupCall, 'startup call must precede trap cleanup EXIT');
  for (const name of ['CLUSTER_WAS_PRESENT', 'REGISTRY_WAS_PRESENT']) {
    const assignment = new RegExp('^[\\t ]*' + name + '[\\t ]*=[\\t ]*1\\b.*$', 'gm');
    const matches = [...contents.matchAll(assignment)];
    assert.equal(matches.length, 1, name + ' must be assigned present exactly once');
    assert.ok(matches[0].index >= startupFunctionStart && matches[0].index < startupFunctionEnd,
      name + ' present assignment must live in the startup function');
  }
});

if (f45FixtureFailures.length > 0) {
  assert.fail('F45 cleanup fixture failures:\n' + f45FixtureFailures.map((failure) => '- ' + failure).join('\n'));
}
console.log('F45 cleanup fixtures T1-T12 (including lettered cases) passed; K1-K7 remain green.');

// F65 — four separate 401s in this script have been diagnosed by hand, each
// time by decoding a token and subtracting. The reporter that makes the
// failure name its own cause is itself a guard, so it gets its own fixture:
// a token past the 305 s ceiling must be named, and a fresh one must not be,
// or the line is noise on every unrelated failure.
function jwtAged(ageSeconds) {
  const issued = Math.floor(Date.now() / 1000) - ageSeconds;
  const payload = Buffer.from(JSON.stringify({ iat: issued, exp: issued + 300 })).toString('base64url');
  return `header.${payload}.signature`;
}

const agedToken = runFixture('refresh-success', `token_age_line parent_token ${jwtAged(400)}`);
assert.match(agedToken.output, /F65 parent_token age=4\d\ds .*PAST THE CEILING/u, agedToken.output);

const freshToken = runFixture('refresh-success', `token_age_line parent_token ${jwtAged(10)}`);
assert.match(freshToken.output, /F65 parent_token age=\d+s remaining=\d+s ceiling=305s\s*$/mu, freshToken.output);
assert.doesNotMatch(freshToken.output, /PAST THE CEILING/u, freshToken.output);

const undecodable = runFixture('refresh-success', 'token_age_line parent_token not-a-jwt');
assert.match(undecodable.output, /F65 parent_token: not a decodable JWT/u, undecodable.output);

// The trap reads locals of the frame that failed, so the report must reach
// every token variable by name rather than only the run-global ones.
const allTokens = runFixture(
  'refresh-success',
  `parent_token=${jwtAged(400)}; unit_b_token=${jwtAged(10)}; report_token_ages`,
);
assert.match(allTokens.output, /F65 parent_token age=4\d\ds .*PAST THE CEILING/u, allTokens.output);
assert.match(allTokens.output, /F65 unit_b_token age=\d+s/u, allTokens.output);

// The verdict marker. A run whose parse failed after two of seven steps
// reached the EXIT trap with a zero status and printed "completed and cleaned
// up"; `AGENTS.md` had said that line was the script's verdict, and it was
// not. The marker is what makes it one, so deleting it must not be quiet.
//
// This is a structural assertion and says so: it proves the marker is
// initialised, set exactly once, set on the script's last line, and read by
// the trap. The behavioural proof is a full run, which needs a cluster.
{
  const script = readFileSync(join(repositoryRoot, 'deploy', 'delivery-test.sh'), 'utf8');
  const lines = script.trimEnd().split('\n');
  const assignments = lines.filter((line) => /^DELIVERY_TEST_REACHED_THE_END=/u.test(line));
  assert.deepEqual(
    assignments,
    ['DELIVERY_TEST_REACHED_THE_END=0', 'DELIVERY_TEST_REACHED_THE_END=1'],
    'the delivery script must initialise the completion marker and set it exactly once',
  );
  assert.equal(
    lines[lines.length - 1],
    'DELIVERY_TEST_REACHED_THE_END=1',
    'the completion marker must be the last line, or a run can stop short and still claim it finished',
  );
  assert.match(
    script,
    /if \[ "\$status" -eq 0 \] && \[ "\$DELIVERY_TEST_REACHED_THE_END" -ne 1 \]/u,
    'cleanup must refuse a zero exit from a run that never reached the end',
  );
  console.log('WATCHED_STRUCTURE delivery-test completion marker');
}

console.log('delivery-test fixtures distinguish export poll and file-GET failures, one-refresh recovery, refresh failure, an expired token naming itself, and a run that stopped short.');
