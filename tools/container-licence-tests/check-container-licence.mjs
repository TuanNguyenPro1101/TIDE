import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAssetDirectory, comparePackageLists } from '../container-licences.mjs';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const checker = path.join(repositoryRoot, 'tools/container-licences.mjs');
const fixtures = path.join(repositoryRoot, 'tools/container-licence-fixtures');

function readPackages(filePath) {
  return fs.readFileSync(filePath, 'utf8').split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
}

function runStaticCase() {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-container-licence-'));
  try {
    fs.copyFileSync(path.join(fixtures, 'unlisted-install.fixture'), path.join(temporaryRoot, 'Dockerfile'));
    const inventory = path.join(temporaryRoot, 'inventory.json');
    fs.writeFileSync(inventory, JSON.stringify({
      dockerfiles: [{ path: 'Dockerfile', baseImages: ['node:22.18.0-bookworm-slim'], installs: [] }],
      exclusions: [],
      images: [],
    }));

    try {
      execFileSync(process.execPath, [checker, '--root', temporaryRoot, '--inventory', inventory], {
        cwd: repositoryRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      if (error.status !== 1) throw new Error(`Expected static fixture to exit 1, got ${error.status ?? 'no status'}.`);
      const stderr = String(error.stderr ?? '');
      if (!stderr.includes('Dockerfile') || !stderr.includes('apt-get install')) {
        throw new Error(`Static fixture did not name its Dockerfile and install:\n${stderr}`);
      }
      console.log('Static container fixture failed with Dockerfile and install names.');
      return;
    }
    throw new Error('Expected the unlisted install fixture to fail with exit code 1 and name Dockerfile plus apt-get install.');
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

function runPackageCase() {
  const comparison = comparePackageLists(
    readPackages(path.join(fixtures, 'package-actual.txt')),
    readPackages(path.join(fixtures, 'package-baseline.txt')),
    'fixture-image',
  );
  if (comparison.ok) throw new Error('Expected package fixture to fail with added libreoffice and removed nodejs.');
  if (!comparison.added.includes('libreoffice') || !comparison.removed.includes('nodejs')) {
    throw new Error(`Package fixture did not name both directions: ${JSON.stringify(comparison)}`);
  }
  console.log('Package baseline fixture failed with added and removed package names.');
}

function runGlobalNodePackageCase() {
  const comparison = comparePackageLists(['corepack'], [], 'fixture-api-global-node');
  if (comparison.ok || !comparison.added.includes('corepack')) {
    throw new Error(`Global Node package fixture did not report corepack: ${JSON.stringify(comparison)}`);
  }
  console.log('Global Node package baseline fixture failed when corepack was reintroduced.');
}

function runAssetCase() {
  const findings = checkAssetDirectory(path.join(fixtures, 'assets'), [
    { path: 'missing.ttf', licenseFile: 'missing-copyright.txt' },
  ]);
  if (!findings.some((finding) => finding.includes('missing-copyright.txt'))) {
    throw new Error(`Asset fixture did not report missing-copyright.txt: ${findings.join('\n')}`);
  }
  console.log('Asset fixture failed with its missing licence-file name.');
}

const caseIndex = process.argv.indexOf('--case');
const selectedCase = caseIndex === -1 ? 'all' : process.argv[caseIndex + 1];
if (!['all', 'static', 'packages', 'assets'].includes(selectedCase)) {
  throw new Error('Usage: node tools/container-licence-tests/check-container-licence.mjs [--case static|packages|assets]');
}

if (selectedCase === 'all' || selectedCase === 'static') runStaticCase();
if (selectedCase === 'all' || selectedCase === 'packages') runPackageCase();
if (selectedCase === 'all' || selectedCase === 'packages') runGlobalNodePackageCase();
if (selectedCase === 'all' || selectedCase === 'assets') runAssetCase();
