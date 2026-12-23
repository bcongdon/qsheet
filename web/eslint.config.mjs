import js from '@eslint/js';
import globals from 'globals';
import ts from 'typescript-eslint';

const strict = {
  'no-unused-vars': 'off',
  '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'prefer-const': ['error', { destructuring: 'all' }],
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'max-depth': ['warn', 4],
  '@typescript-eslint/consistent-type-imports': 'error',
  // A null check that explains itself beats a promise to the compiler. Tests may assume what they set up.
  '@typescript-eslint/no-non-null-assertion': 'error',
};

export default [
  { ignores: ['dist/', 'cli/vendor/', 'web/node_modules/', '.qsheet/', '.galley/'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { rules: strict },
  // tsc knows which names exist, and does this better.
  { files: ['**/*.ts'], rules: { 'no-undef': 'off' } },
  { files: ['bin/**', 'web/*.mjs'], languageOptions: { globals: globals.node } },
  {
    files: ['test/**', 'blocks/*/*.test.ts', 'scripts/**'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  // core/ and block schemas run in both Node and the browser, so they may use neither one's globals. tsc can't tell,
  // because it checks everything with both.
  {
    files: ['core/**', 'blocks/**/schema.ts', 'blocks/schemas.ts'],
    languageOptions: { globals: globals['shared-node-browser'] },
    rules: { 'no-undef': 'error' },
  },
];
