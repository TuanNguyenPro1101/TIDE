import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(repositoryRoot, 'tools/eslint-fixtures/export-generator.ts');
const eslint = new ESLint({ cwd: repositoryRoot });
const [result] = await eslint.lintFiles([fixture]);
const violation = result.messages.find((message) => message.ruleId === 'tide/no-hardcoded-display-strings');

if (!violation) {
  console.error('Expected the export-generator label fixture to fail linting.');
  process.exit(1);
}

console.log('Export-generator label fixture correctly fails linting.');
