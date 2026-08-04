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
console.log(`Design token CSS scan passed: ${sourceFiles.length} stylesheet(s) checked.`);
