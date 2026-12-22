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
  { ignores: ['dist/', 'cli/vendor/', 'web/node_modules/', '.qsheet/', '.galley/'] },
  js.configs.recommended,
  { rules: strict },
  {
    files: ['bin/**', 'cli/**', 'scripts/**', 'test/**', 'blocks/*/*.test.mjs', 'web/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  // Browser tests and the screenshot tools pass functions into the page.
  {
    files: ['test/**', 'blocks/*/*.test.mjs', 'scripts/ui-snapshot.mjs', 'scripts/screenshots.mjs'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    files: ['web/src/**', 'blocks/*/*.js', 'blocks/views.js'],
    languageOptions: { globals: globals.browser },
  },
  // core/ and block schemas run in both Node and the browser, so they may use neither one's globals.
  {
    files: ['core/**', 'blocks/**/schema.mjs', 'blocks/schemas.mjs'],
    languageOptions: { globals: globals['shared-node-browser'] },
  },
];
