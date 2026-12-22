import { assetURL } from './asset-url.js';

const loads = new Map();

/**
 * Loads one of the large libraries in dist/vendor/ (mermaid, viz, prism, katex, dompurify) the first time a page
 * needs it. A standalone page has them inlined already, in window.__QSHEET_ENGINES__.
 */
export async function loadEngine(name, boot = {}) {
  const module = window.__QSHEET_ENGINES__?.[name] || (await loadOnce(name, boot));
  return module.default || module;
}

function loadOnce(name, boot) {
  if (!loads.has(name)) loads.set(name, name === 'mermaid' ? loadModule(name) : loadScript(name, boot));
  return loads.get(name);
}

/** Mermaid is split into many files and fetches the ones a diagram needs, which takes a module. */
const loadModule = (name) => import(new URL(assetURL(`vendor/${name}.js`), location.href).href);

function loadScript(name, boot) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = assetURL(`vendor/${name}.js`);
    if (boot.cspNonce) script.nonce = boot.cspNonce;
    script.onload = () => resolve(window.__QSHEET_ENGINES__[name]);
    script.onerror = () => reject(new Error(`Could not load local ${name} engine`));
    document.head.append(script);
  });
}

/** Resolves once a style sheet from dist/ applies, or failed to load: text without it beats no text. */
export function loadStyles(name) {
  if (!loads.has(name))
    loads.set(
      name,
      new Promise((resolve) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = assetURL(name);
        link.onload = link.onerror = () => resolve();
        document.head.append(link);
      }),
    );
  return loads.get(name);
}
