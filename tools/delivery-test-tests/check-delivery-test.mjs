import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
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
    ',\\"entityId\\":\\"00000000-0000-4000-8000-000000000102\\"',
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
  ',\\"entityId\\":\\"00000000-0000-4000-8000-000000000102\\"',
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
