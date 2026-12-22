import js from '@eslint/js';
import globals from 'globals';

const strict = {
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-empty': ['error', { allowEmptyCatch: true }],
  'prefer-const': ['error', { destructuring: 'all' }],
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'max-depth': ['warn', 4],
};

export default [
  { ignores: ['dist/', 'cli/vendor/', 'web/node_modules/', 'spec-assets/', '.qsheet/', '.galley/'] },
  js.configs.recommended,
  { rules: strict },
  {
    files: ['bin/**', 'cli/**', 'scripts/**', 'test/**', 'web/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  // Browser tests and the snapshot tool pass functions into the page.
  {
    files: ['test/**', 'scripts/ui-snapshot.mjs'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    files: ['web/src/**', 'blocks/*/view.js', 'blocks/views.js'],
    languageOptions: { globals: globals.browser },
  },
  // core/ and block schemas run in both Node and the browser, so they may use neither one's globals.
  {
    files: ['core/**', 'blocks/**/schema.mjs', 'blocks/schemas.mjs'],
    languageOptions: { globals: globals['shared-node-browser'] },
  },
];
