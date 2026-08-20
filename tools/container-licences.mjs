import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultInventory = path.join(repositoryRoot, 'deploy/container-licences.json');
const binaryAssetExtensions = new Set([
  '.bin',
  '.eot',
  '.gif',
  '.ico',
  '.jpeg',
  '.jpg',
  '.otf',
  '.pdf',
  '.png',
  '.ttf',
  '.wasm',
  '.webp',
  '.woff',
  '.woff2',
  '.xlsx',
  '.zip',
]);

/**
 * This inventory proves surface, not licence classification. Debian records
 * package copyright in free text under /usr/share/doc and Alpine records it
 * differently; automatically assigning legal meaning to either is not a
 * reliable guard. The load-bearing comparison is the package set: a shipped
 * image has the pinned base image's OS surface and nothing else until a
 * Dockerfile adds an install command, at which point this check goes red.
 */

function normalisePath(value) {
  return value.split(path.sep).join('/');
}

function normaliseList(values) {
  return [...new Set(values.map((value) => String(value).trim()).filter(Boolean))].sort();
}

function isDockerfileName(name) {
  return name.toLowerCase() === 'dockerfile' || name.toLowerCase().startsWith('dockerfile.');
}

function walkFiles(root, predicate, skipNodeModules = true) {
  const files = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.name === '.git' || (skipNodeModules && ['node_modules', '.pnpm'].includes(entry.name))) continue;
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(filePath);
      else if (entry.isFile() && predicate(entry.name, filePath)) files.push(filePath);
    }
  };
  visit(root);
  return files;
}

export function findDockerfiles(root) {
  return walkFiles(root, (name) => isDockerfileName(name));
}

function logicalDockerfileInstructions(source) {
  const instructions = [];
  let current = '';
  let startLine = 1;
  const lines = source.split(/\r?\n/u);

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (!current && (!trimmed || trimmed.startsWith('#'))) continue;
    if (!current) startLine = index + 1;
    const continued = /\\\s*$/u.test(trimmed);
    const piece = trimmed.replace(/\\\s*$/u, '');
    current = current ? `${current} ${piece}` : piece;
    if (!continued) {
      instructions.push({ text: current, line: startLine });
      current = '';
    }
  }
  if (current) instructions.push({ text: current, line: startLine });
  return instructions;
}

function installMatches(instruction) {
  const matches = [];
  const patterns = [
    /\bapt-get\s+(?:(?:--[a-z0-9-]+(?:=\S+)?|-[a-z]+)\s+)*install\b[^;&|]*/giu,
    /\bapt\s+(?:(?:--[a-z0-9-]+(?:=\S+)?|-[a-z]+)\s+)*install\b[^;&|]*/giu,
    /\bapk\s+(?:(?:--[a-z0-9-]+(?:=\S+)?|-[a-z]+)\s+)*add\b[^;&|]*/giu,
    /\byum\s+(?:(?:--[a-z0-9-]+(?:=\S+)?|-[a-z]+)\s+)*install\b[^;&|]*/giu,
    /\bdnf\s+(?:(?:--[a-z0-9-]+(?:=\S+)?|-[a-z]+)\s+)*install\b[^;&|]*/giu,
    /\bnpm\s+(?:i|install|add)\b[^;&|]*(?:-g|--global)[^;&|]*/giu,
    /\bcurl\b[^;&|\n]*\|\s*(?:sh|bash)\b[^;&|]*/giu,
  ];
  for (const pattern of patterns) {
    for (const match of instruction.text.matchAll(pattern)) {
      const command = match[0].replace(/\s+/gu, ' ').trim();
      if (!matches.some((existing) => existing.command === command)) matches.push({ command, line: instruction.line });
    }
  }
  return matches;
}

export function parseDockerfile(source) {
  const baseImages = [];
  const installs = [];
  for (const instruction of logicalDockerfileInstructions(source)) {
    const from = /^FROM\s+(?:(?:--platform=\S+)\s+)?(\S+)/iu.exec(instruction.text);
    if (from) baseImages.push(from[1]);
    if (/^RUN\b/iu.test(instruction.text)) installs.push(...installMatches(instruction));
  }
  return {
    baseImages: normaliseList(baseImages),
    installs,
  };
}

function pathMap(entries) {
  return new Map(entries.map((entry) => [normalisePath(entry.path), entry]));
}

function declaredInstallMatches(command, declarations) {
  return declarations.some((declaration) => {
    const expected = typeof declaration === 'string' ? declaration : declaration.command;
    return typeof expected === 'string' && command.toLowerCase().includes(expected.toLowerCase());
  });
}

export function checkDockerfileInventory(root, inventory) {
  const findings = [];
  const actualFiles = findDockerfiles(root).map((filePath) => normalisePath(path.relative(root, filePath)));
  const declaredFiles = pathMap(inventory.dockerfiles ?? []);
  const exclusions = pathMap(inventory.exclusions ?? []);

  for (const file of actualFiles) {
    if (exclusions.has(file)) continue;
    const declaration = declaredFiles.get(file);
    if (!declaration) {
      findings.push(`${file}: Dockerfile is not declared in deploy/container-licences.json`);
      continue;
    }

    const parsed = parseDockerfile(fs.readFileSync(path.join(root, file), 'utf8'));
    const expectedBases = new Set(normaliseList(declaration.baseImages ?? []));
    for (const baseImage of parsed.baseImages) {
      if (!expectedBases.has(baseImage)) findings.push(`${file}: base image ${baseImage} is not declared`);
    }
    for (const baseImage of expectedBases) {
      if (!parsed.baseImages.includes(baseImage)) findings.push(`${file}: declared base image ${baseImage} was not found`);
    }
    for (const install of parsed.installs) {
      if (!declaredInstallMatches(install.command, declaration.installs ?? [])) {
        findings.push(`${file}:${install.line}: install ${install.command} is not declared`);
      }
    }
  }

  for (const file of declaredFiles.keys()) {
    if (!actualFiles.includes(file)) findings.push(`${file}: declared Dockerfile was not found`);
  }
  for (const file of exclusions.keys()) {
    if (!actualFiles.includes(file)) findings.push(`${file}: excluded Dockerfile was not found`);
  }
  for (const [file, exclusion] of exclusions) {
    if (declaredFiles.has(file)) findings.push(`${file}: cannot be both declared and excluded (${exclusion.reason})`);
  }

  return findings;
}

export function parsePackageList(source) {
  return normaliseList(source.split(/\r?\n/u));
}

export function comparePackageLists(actual, expected, image = 'image') {
  const actualPackages = normaliseList(actual);
  const expectedPackages = normaliseList(expected);
  const expectedSet = new Set(expectedPackages);
  const actualSet = new Set(actualPackages);
  const added = actualPackages.filter((packageName) => !expectedSet.has(packageName));
  const removed = expectedPackages.filter((packageName) => !actualSet.has(packageName));
  return {
    image,
    actual: actualPackages,
    expected: expectedPackages,
    added,
    removed,
    ok: added.length === 0 && removed.length === 0,
  };
}

export function compareAssetPaths(actual, expected) {
  const actualPaths = normaliseList(actual);
  const expectedPaths = normaliseList(expected);
  const expectedSet = new Set(expectedPaths);
  const actualSet = new Set(actualPaths);
  return {
    actual: actualPaths,
    expected: expectedPaths,
    added: actualPaths.filter((assetPath) => !expectedSet.has(assetPath)),
    removed: expectedPaths.filter((assetPath) => !actualSet.has(assetPath)),
  };
}

export function findAssetFiles(root) {
  return walkFiles(root, (name) => binaryAssetExtensions.has(path.extname(name).toLowerCase()))
    .map((filePath) => normalisePath(path.relative(root, filePath)));
}

function isLicenceOrCopyrightFile(filePath) {
  return /(licen[cs]e|copyright|copying|notice)/iu.test(path.basename(filePath));
}

export function checkAssetDirectory(root, declarations) {
  const findings = [];
  const actual = findAssetFiles(root);
  const expected = declarations.map((declaration) => declaration.path);
  const comparison = compareAssetPaths(actual, expected);
  for (const assetPath of comparison.added) findings.push(`asset ${assetPath} is not declared`);
  for (const assetPath of comparison.removed) findings.push(`declared asset ${assetPath} was not found`);

  for (const declaration of declarations) {
    const assetPath = declaration.path;
    if (!actual.includes(assetPath)) continue;
    const licenceFile = declaration.licenseFile;
    if (typeof licenceFile !== 'string' || !isLicenceOrCopyrightFile(licenceFile)) {
      findings.push(`asset ${assetPath} has no declared licence or copyright file`);
      continue;
    }
    if (path.dirname(assetPath) !== path.dirname(licenceFile)) {
      findings.push(`asset ${assetPath} licence file ${licenceFile} is not beside it`);
      continue;
    }
    if (!fs.existsSync(path.join(root, licenceFile))) {
      findings.push(`asset ${assetPath} is missing adjacent licence/copyright file ${licenceFile}`);
    }
  }
  return findings;
}

function shellQuote(value) {
  const escaped = value.replaceAll("'", "'\"'\"'");
  return `'${escaped}'`;
}

function runContainerCommand(image, command) {
  try {
    return execFileSync('docker', ['run', '--rm', '--entrypoint', 'sh', image, '-c', command], {
      encoding: 'utf8',
      timeout: 55_000,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    const detail = String(error.stderr || error.message || error).trim();
    throw new Error(`${image}: docker check failed: ${detail}`);
  }
}

function packageCommand(packageManager) {
  if (packageManager === 'dpkg') return "dpkg-query -W -f='${Package}\\n' | sort -u";
  // Plain `apk info`, not `--installed`. On nginx:1.27-alpine the latter
  // prints nothing and exits 0 — an empty list that compares as 68 removed
  // packages, so the check could never pass on the web image.
  if (packageManager === 'apk') return "apk info | sed -E 's/-[0-9][^[:space:]]*-r[0-9]+$//' | sort -u";
  throw new Error(`Unsupported container package manager: ${packageManager}`);
}

function assetCommand(roots) {
  const quotedRoots = roots.map(shellQuote).join(' ');
  // One line, and the parentheses escaped twice: `\(` in a template literal is
  // just `(`, which reaches `sh` as a subshell and dies with a syntax error.
  return `find ${quotedRoots} -type d -name node_modules -prune -o -type f `
    + `\\( -iname '*.bin' -o -iname '*.eot' -o -iname '*.gif' -o -iname '*.ico' `
    + `-o -iname '*.jpeg' -o -iname '*.jpg' -o -iname '*.otf' -o -iname '*.pdf' `
    + `-o -iname '*.png' -o -iname '*.ttf' -o -iname '*.wasm' -o -iname '*.webp' `
    + `-o -iname '*.woff' -o -iname '*.woff2' -o -iname '*.xlsx' -o -iname '*.zip' \\) `
    + `-print | sort`;
}

// Node's base image keeps its tooling in more than one place — npm and corepack
// under /usr/local/lib/node_modules, yarn under /opt — so a single root
// inventories half the surface and reports a clean bill for the other half.
// Full paths, not bare names, because the same name under two roots is two
// different packages.
function globalNodePackageCommand(roots) {
  const clauses = roots.map((root) => {
    const quotedRoot = shellQuote(root);
    return `if [ -d ${quotedRoot} ]; then find ${quotedRoot} -mindepth 1 -maxdepth 1 -type d -printf '%p\\n'; fi`;
  });
  return `{ ${clauses.join('; ')}; } | sort -u`;
}

function readBaseline(filePath) {
  return parsePackageList(fs.readFileSync(filePath, 'utf8'));
}

function checkImage(image, inventoryEntry) {
  const findings = [];
  const actualPackages = parsePackageList(runContainerCommand(image.name, packageCommand(inventoryEntry.packageManager)));
  const expectedPackages = readBaseline(path.resolve(repositoryRoot, inventoryEntry.baseline));
  const packageComparison = comparePackageLists(actualPackages, expectedPackages, image.name);
  for (const packageName of packageComparison.added) findings.push(`${image.name}: added OS package ${packageName}`);
  for (const packageName of packageComparison.removed) findings.push(`${image.name}: removed OS package ${packageName}`);

  const actualAssets = runContainerCommand(image.name, assetCommand(inventoryEntry.assetRoots))
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const expectedAssets = inventoryEntry.assets.map((asset) => asset.path);
  const assetComparison = compareAssetPaths(actualAssets, expectedAssets);
  for (const assetPath of assetComparison.added) findings.push(`${image.name}: asset ${assetPath} is not declared`);
  for (const assetPath of assetComparison.removed) findings.push(`${image.name}: declared asset ${assetPath} was not found`);

  const actualAssetSet = new Set(actualAssets);
  for (const asset of inventoryEntry.assets) {
    if (!actualAssetSet.has(asset.path)) continue;
    if (!isLicenceOrCopyrightFile(asset.licenseFile)) {
      findings.push(`${image.name}: asset ${asset.path} has no declared licence or copyright file`);
      continue;
    }
    if (path.posix.dirname(asset.path) !== path.posix.dirname(asset.licenseFile)) {
      findings.push(`${image.name}: asset ${asset.path} licence file ${asset.licenseFile} is not beside it`);
      continue;
    }
    try {
      runContainerCommand(image.name, `test -f ${shellQuote(asset.path)} && test -f ${shellQuote(asset.licenseFile)}`);
    } catch (error) {
      findings.push(`${image.name}: asset ${asset.path} is missing adjacent licence/copyright file ${asset.licenseFile}`);
    }
  }

  let globalNodePackageCount = null;
  const globalNodePackageRoots = typeof inventoryEntry.globalNodePackageRoot === 'string'
    ? [inventoryEntry.globalNodePackageRoot]
    : inventoryEntry.globalNodePackageRoot;
  if (Array.isArray(globalNodePackageRoots) && globalNodePackageRoots.length > 0) {
    if (typeof inventoryEntry.globalNodePackageBaseline !== 'string') {
      findings.push(`${image.name}: globalNodePackageRoot has no globalNodePackageBaseline`);
    } else {
      const actualGlobalPackages = parsePackageList(
        runContainerCommand(image.name, globalNodePackageCommand(globalNodePackageRoots)),
      );
      const expectedGlobalPackages = readBaseline(
        path.resolve(repositoryRoot, inventoryEntry.globalNodePackageBaseline),
      );
      const globalComparison = comparePackageLists(actualGlobalPackages, expectedGlobalPackages, image.name);
      for (const packageName of globalComparison.added) {
        findings.push(`${image.name}: added global Node package ${packageName}`);
      }
      for (const packageName of globalComparison.removed) {
        findings.push(`${image.name}: removed global Node package ${packageName}`);
      }
      globalNodePackageCount = actualGlobalPackages.length;
    }
  }

  return {
    findings,
    packageCount: actualPackages.length,
    assetCount: actualAssets.length,
    globalNodePackageCount,
  };
}

function readInventory(filePath) {
  const inventory = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!inventory || typeof inventory !== 'object') throw new Error(`${filePath}: expected an object`);
  if (!Array.isArray(inventory.dockerfiles) || !Array.isArray(inventory.exclusions) || !Array.isArray(inventory.images)) {
    throw new Error(`${filePath}: expected dockerfiles, exclusions and images arrays`);
  }
  for (const exclusion of inventory.exclusions) {
    if (typeof exclusion?.path !== 'string' || typeof exclusion.reason !== 'string' || exclusion.reason.trim() === '') {
      throw new Error(`${filePath}: every Dockerfile exclusion needs a path and reason`);
    }
  }
  return inventory;
}

function optionsFromArgs(args) {
  const options = { root: repositoryRoot, inventory: defaultInventory, images: [] };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--root' || flag === '--inventory') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error('Usage: node tools/container-licences.mjs [--root path] [--inventory path] [--image image]');
      options[flag === '--root' ? 'root' : 'inventory'] = path.resolve(process.cwd(), value);
      index += 1;
    } else if (flag === '--image') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error('Usage: node tools/container-licences.mjs [--root path] [--inventory path] [--image image]');
      options.images.push(value);
      index += 1;
    } else if (flag === '--help') {
      options.help = true;
    } else {
      throw new Error('Usage: node tools/container-licences.mjs [--root path] [--inventory path] [--image image]');
    }
  }
  return options;
}

export function main(args = process.argv.slice(2)) {
  try {
    const options = optionsFromArgs(args);
    if (options.help) {
      console.log('Usage: node tools/container-licences.mjs [--root path] [--inventory path] [--image image]');
      return 0;
    }
    const inventory = readInventory(options.inventory);

    if (options.images.length === 0) {
      const findings = checkDockerfileInventory(options.root, inventory);
      if (findings.length > 0) {
        console.error('Container Dockerfile inventory violations:');
        for (const finding of findings) console.error(`- ${finding}`);
        return 1;
      }
      console.log(`Container Dockerfile inventory passed: ${inventory.dockerfiles.length} shipping Dockerfiles; ${inventory.exclusions.length} explicit exclusions.`);
      return 0;
    }

    // Keyed by repository, not by the full tag. CI builds `tide-api:ci` while
    // compose and demo-up.sh build `tide-api:latest`, and a guard that only
    // accepts one of them cannot be run on a laptop — which is the reason the
    // comparison lives in this tool rather than in a CI step.
    const repositoryOf = (reference) => reference.split(':', 1)[0];
    const imageEntries = new Map(inventory.images.map((entry) => [repositoryOf(entry.name), entry]));
    const findings = [];
    for (const imageName of options.images) {
      const entry = imageEntries.get(repositoryOf(imageName));
      if (!entry) {
        findings.push(`${imageName}: image is not declared in deploy/container-licences.json`);
        continue;
      }
      const result = checkImage({ name: imageName }, entry);
      findings.push(...result.findings);
      if (result.findings.length === 0) {
        const globalPackages = result.globalNodePackageCount === null
          ? ''
          : `; global Node package baseline matched (${result.globalNodePackageCount} packages)`;
        console.log(`${imageName}: package baseline matched (${result.packageCount} packages); asset inventory matched (${result.assetCount} assets)${globalPackages}.`);
      }
    }
    if (findings.length > 0) {
      console.error('Container image inventory violations:');
      for (const finding of findings) console.error(`- ${finding}`);
      return 1;
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main();
}
