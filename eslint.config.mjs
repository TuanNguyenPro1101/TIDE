import tsParser from '@typescript-eslint/parser';
import noHardcodedDisplayStrings from './tools/eslint-rules/no-hardcoded-display-strings.mjs';
import noRawDesignTokens from './tools/eslint-rules/no-raw-design-tokens.mjs';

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
          'no-raw-design-tokens': noRawDesignTokens,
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
              message:
                'Univer imports belong only in packages/calc-engine (headless engine) and packages/grid (the UI surface). Everything else goes through ICalcEngine or @tide/grid.',
            },
            {
              // Reaching into a sibling package's src/ by relative path skips
              // the package boundary entirely: no declared dependency, and the
              // import still points at source once the package is built. Use
              // the workspace name, and keep a package's tests in that package.
              group: ['../../*/src', '../../*/src/*', '../../../*/src', '../../../*/src/*'],
              message:
                "Do not reach into another package by relative path. Import @tide/<pkg>, and keep a package's tests inside it.",
            },
          ],
        },
      ],
      'tide/no-hardcoded-display-strings': 'error',
      'tide/no-raw-design-tokens': 'error',
    },
  },
  {
    // The two named packages allowed to see Univer (D47). Two, not "anywhere
    // in the web app": an engine swap has to stay a bounded set of files.
    files: [
      'packages/calc-engine/**/*.{js,mjs,cjs,ts,tsx}',
      'packages/grid/**/*.{js,mjs,cjs,ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': 'off',
    },
  },
];
