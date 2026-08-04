import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const BANNED_DEPENDENCIES = new Set([
  'prisma',
  '@prisma/client',
  'typeorm',
  'sequelize',
  'mikro-orm',
  'redis',
  'ioredis',
  'kafkajs',
  '@elastic/elasticsearch',
  'clickhouse',
  'next',
]);

const dependencySections = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];

export function findBannedDependencies(packageJson, filePath) {
  const findings = [];

  for (const section of dependencySections) {
    const dependencies = packageJson[section];
    if (!dependencies || typeof dependencies !== 'object') {
      continue;
    }

    for (const dependencyName of Object.keys(dependencies)) {
      if (BANNED_DEPENDENCIES.has(dependencyName)) {
        findings.push({ filePath, section, dependencyName });
      }
    }
  }

  return findings;
}

export function workspacePackageFiles(root = repositoryRoot) {
  const files = [path.join(root, 'package.json')];

  for (const workspaceRoot of ['apps', 'packages']) {
    const directory = path.join(root, workspaceRoot);
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        files.push(path.join(directory, entry.name, 'package.json'));
      }
    }
  }

  return files.filter((filePath) => fs.existsSync(filePath));
}

export function checkPackageFiles(files) {
  return files.flatMap((filePath) => {
    const packageJson = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return findBannedDependencies(packageJson, filePath);
  });
}

export function formatFindings(findings, root = repositoryRoot) {
  return findings
    .map(({ filePath, section, dependencyName }) => {
      const relativePath = path.relative(root, filePath);
      return `- ${relativePath}: ${section}.${dependencyName}`;
    })
    .join('\n');
}

function requestedFiles(args) {
  const fileFlagIndex = args.indexOf('--file');
  if (fileFlagIndex === -1) {
    return workspacePackageFiles();
  }

  const filePath = args[fileFlagIndex + 1];
  if (!filePath || args.length !== fileFlagIndex + 2) {
    throw new Error('Usage: node tools/dep-check.mjs [--file package.json]');
  }

  return [path.resolve(process.cwd(), filePath)];
}

export function main(args = process.argv.slice(2)) {
  let files;
  try {
    files = requestedFiles(args);
  } catch (error) {
    console.error(error.message);
    return 2;
  }

  const findings = checkPackageFiles(files);
  if (findings.length > 0) {
    console.error('Banned dependencies found:');
    console.error(formatFindings(findings));
    return 1;
  }

  console.log(`Dependency allowlist passed: scanned ${files.length} package.json files.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
