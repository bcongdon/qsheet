// Types for files that come without any.
declare module '*.css';

// Bundled from js-yaml by build.ts.
declare module '*/vendor/js-yaml.mjs' {
  export { load, JSON_SCHEMA } from 'js-yaml';
}

declare module '*/playwright-core/index.mjs' {
  export * from 'playwright-core';
}
