import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(repositoryRoot, 'tools/eslint-fixtures/forbidden-design-token.ts');
const tokenFile = path.join(repositoryRoot, 'apps/web/src/design/tokens.css');

if (!fs.existsSync(fixture) || !fs.existsSync(tokenFile)) {
  console.error('Design token fixture or token source is missing.');
  process.exit(1);
}

const eslint = new ESLint({ cwd: repositoryRoot });
const [result] = await eslint.lintFiles([fixture]);
const tokenViolations = result.messages.filter((message) => message.ruleId === 'tide/no-raw-design-tokens');

if (tokenViolations.length < 3) {
  console.error('Expected the design token fixture to fail for color, radius, and font size.');
  console.error(result.messages);
  process.exit(1);
}

const sourceFiles = [];
function collectCssFiles(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) collectCssFiles(entryPath);
    if (entry.isFile() && entry.name.endsWith('.css')) sourceFiles.push(entryPath);
  }
}

collectCssFiles(path.join(repositoryRoot, 'apps/web/src'));

// A `var(--x)` naming a token that does not exist fails silently: the property
// is simply dropped and the element renders with no background, no colour, no
// radius. Nothing else catches it — the raw-value scan above only looks for
// literals, and a missing background is exactly what a literal-hunting rule
// pushes authors towards. `--color-surface-muted` shipped this way.
const declaredTokens = new Set(
  [...fs.readFileSync(tokenFile, 'utf8').matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((match) => match[1]),
);
const undefinedTokenUses = sourceFiles.flatMap((filePath) => {
  const source = fs.readFileSync(filePath, 'utf8');
  const declaredHere = new Set(
    [...source.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((match) => match[1]),
  );
  return [...new Set([...source.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]))]
    .filter((token) => !declaredTokens.has(token) && !declaredHere.has(token))
    .map((token) => `${path.relative(repositoryRoot, filePath)} uses undefined token ${token}`);
});

if (undefinedTokenUses.length > 0) {
  console.error('Undefined design tokens referenced:');
  console.error(undefinedTokenUses.join('\n'));
  process.exit(1);
}
const rawCssViolations = sourceFiles
  .filter((filePath) => filePath !== tokenFile)
  .flatMap((filePath) => {
    const source = fs.readFileSync(filePath, 'utf8');
    const violations = [];
    if (/(?:#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|oklch)\()/i.test(source)) {
      violations.push(`${path.relative(repositoryRoot, filePath)} contains a raw color`);
    }
    const rawDimension = [...source.matchAll(/(?:border-radius|font-size)\s*:\s*([^;\n]+)/gi)]
      .some((match) => !match[1].trim().startsWith('var('));
    if (rawDimension) {
      violations.push(`${path.relative(repositoryRoot, filePath)} contains a raw radius or font size`);
    }
    return violations;
  });

if (rawCssViolations.length > 0) {
  console.error('Raw design tokens found outside tokens.css:');
  console.error(rawCssViolations.join('\n'));
  process.exit(1);
}

console.log('Design token fixture correctly fails for raw color, radius, and font size.');
console.log(`Design token CSS scan passed: ${sourceFiles.length} stylesheet(s) checked, ${declaredTokens.size} token(s) declared.`);
