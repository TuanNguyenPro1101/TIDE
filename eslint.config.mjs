import tsParser from '@typescript-eslint/parser';
import noHardcodedDisplayStrings from './tools/eslint-rules/no-hardcoded-display-strings.mjs';

export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/*.d.ts'],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parser: tsParser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      tide: {
        rules: {
          'no-hardcoded-display-strings': noHardcodedDisplayStrings,
        },
      },
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@univerjs/*'],
              message: 'Univer imports belong only in packages/calc-engine.',
            },
          ],
        },
      ],
      'tide/no-hardcoded-display-strings': 'error',
    },
  },
  {
    files: ['packages/calc-engine/**/*.{js,mjs,cjs,ts,tsx}'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
];
