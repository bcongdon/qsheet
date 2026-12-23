import type { Boot } from '../../core/types.ts';
import { messageOf } from '../../core/errors.ts';
import { el } from './dom.ts';
import { loadEngine } from './engines.ts';
import { drawGraphviz } from './graphviz.ts';
import { renderMath } from './math.ts';
import { drawMermaid } from './mermaid.ts';

const CALLOUT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/;
// The source each waiting diagram was written as.
const sources = new WeakMap<HTMLElement, HTMLElement>();
type DrawDiagram = (panel: HTMLElement, source: string, boot: Partial<Boot>) => Promise<void>;
const DIAGRAMS: Record<string, { className: string; draw: DrawDiagram }> = {
  mermaid: { className: 'diagram mermaid', draw: drawMermaid },
  dot: { className: 'diagram graphviz', draw: drawGraphviz },
  graphviz: { className: 'diagram graphviz', draw: drawGraphviz },
};

/** The part that needs no library: styles callouts and swaps each diagram's source for the panel it is drawn in. */
export function markRich(root: Element) {
  for (const quote of root.querySelectorAll('blockquote')) markCallout(quote);
  for (const code of root.querySelectorAll<HTMLElement>('pre > code')) {
    const language = languageOf(code);
    if (!language || !Object.hasOwn(DIAGRAMS, language)) continue;
    const panel = el('div', `${DIAGRAMS[language].className} is-waiting`);
    sources.set(panel, code);
    code.parentElement?.replaceWith(panel);
  }
}

/** Draws the diagrams, code and math inside `root`, all at once. Safe to run twice. */
export async function enhanceRich<Root extends Element>(root: Root, boot: Partial<Boot> = {}): Promise<Root> {
  markRich(root);
  await Promise.all([
    ...[...root.querySelectorAll<HTMLElement>('.diagram.is-waiting')].map((panel) =>
      drawDiagram(panel, boot),
    ),
    ...[...root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')].map((code) =>
      highlight(code, boot),
    ),
    renderMath(root, boot),
  ]);
  return root;
}

const languageOf = (code: Element) => code.className.match(/language-([\w-]+)/)?.[1];

function markCallout(quote: Element) {
  const first = quote.querySelector('p');
  const kind = first?.textContent?.match(CALLOUT)?.[1];
  if (!kind) return;
  quote.classList.add('callout', `callout-${kind.toLowerCase()}`);
  const label = kind[0] + kind.slice(1).toLowerCase();
  first.innerHTML = first.innerHTML.replace(/^\[!\w+\]\s*/, `<strong>${label}</strong> `);
}

/** A diagram that can't be drawn goes back to its source, with the reason under it. */
async function drawDiagram(panel: HTMLElement, boot: Partial<Boot>) {
  const code = sources.get(panel);
  if (!code) throw new Error('A waiting diagram has no source');
  const language = languageOf(code);
  try {
    await DIAGRAMS[language ?? ''].draw(panel, code.textContent, boot);
    panel.classList.remove('is-waiting');
  } catch (error) {
    const source = el('pre');
    source.append(code);
    panel.replaceWith(source);
    source.after(el('div', 'render-error', `${language}: ${messageOf(error)}`));
  }
}

async function highlight(code: HTMLElement, boot: Partial<Boot>) {
  const language = languageOf(code);
  try {
    const prism = await loadEngine('prism', boot);
    const grammar = language ? prism.languages[language] : undefined;
    if (language && grammar) code.innerHTML = prism.highlight(code.textContent, grammar, language);
  } catch (error) {
    code.parentElement?.after(el('div', 'render-error', `${language}: ${messageOf(error)}`));
  }
}
