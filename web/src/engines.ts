import type { Boot } from '../../core/types.ts';
import type { DOMPurify } from 'dompurify';
import type * as katex from 'katex';
import type mermaid from 'mermaid';
import type * as prism from 'prismjs';
import type * as viz from '@viz-js/viz';
import { assetURL } from './asset-url.ts';

/** The large libraries by the name `loadEngine` takes. Type-only, so none of them ends up in the main bundle. */
interface Engines {
  mermaid: typeof mermaid;
  viz: typeof viz;
  prism: typeof prism;
  katex: typeof katex;
  dompurify: DOMPurify;
}

// A module or script load, and a style sheet load, share the map.
const loads = new Map<string, Promise<unknown>>();

/**
 * Loads one of the large libraries in dist/vendor/ (mermaid, viz, prism, katex, dompurify) the first time a page
 * needs it. A standalone page has them inlined already, in window.__QSHEET_ENGINES__.
 */
export async function loadEngine<Name extends keyof Engines>(
  name: Name,
  boot: Pick<Boot, 'cspNonce'> = {},
): Promise<Engines[Name]> {
  // What the library's file registered or exported; only its name says which library it is.
  const module = (window.__QSHEET_ENGINES__?.[name] || (await loadOnce(name, boot))) as Engines[Name] & {
    default?: Engines[Name];
  };
  return module.default || module;
}

function loadOnce(name: keyof Engines, boot: Pick<Boot, 'cspNonce'>) {
  if (!loads.has(name)) loads.set(name, name === 'mermaid' ? loadModule(name) : loadScript(name, boot));
  return loads.get(name);
}

/** Mermaid is split into many files and fetches the ones a diagram needs, which takes a module. */
const loadModule = (name: string) => import(new URL(assetURL(`vendor/${name}.js`), location.href).href);

function loadScript(name: string, boot: Pick<Boot, 'cspNonce'>) {
  return new Promise<unknown>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = assetURL(`vendor/${name}.js`);
    if (boot.cspNonce) script.nonce = boot.cspNonce;
    script.onload = () => resolve(window.__QSHEET_ENGINES__?.[name]);
    script.onerror = () => reject(new Error(`Could not load local ${name} engine`));
    document.head.append(script);
  });
}

/** Resolves once a style sheet from dist/ applies, or failed to load: text without it beats no text. */
export function loadStyles(name: string) {
  if (!loads.has(name))
    loads.set(
      name,
      new Promise<void>((resolve) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = assetURL(name);
        link.onload = link.onerror = () => resolve();
        document.head.append(link);
      }),
    );
  return loads.get(name);
}
