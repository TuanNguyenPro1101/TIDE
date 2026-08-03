import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(repositoryRoot, 'tools/eslint-fixtures/forbidden-univer-import.ts');
const eslint = new ESLint({ cwd: repositoryRoot });
const [result] = await eslint.lintFiles([fixture]);
const boundaryViolation = result.messages.find((message) => message.ruleId === 'no-restricted-imports');

if (!boundaryViolation) {
  console.error('Expected the Univer import boundary fixture to fail linting.');
  process.exit(1);
}

console.log('Univer import boundary fixture correctly fails linting.');
