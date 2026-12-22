import { el } from './dom.js';
import { loadEngine } from './engines.js';
import { drawGraphviz } from './graphviz.js';
import { renderMath } from './math.js';
import { drawMermaid } from './mermaid.js';

const CALLOUT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/;
// The source each waiting diagram was written as.
const sources = new WeakMap();
const DIAGRAMS = {
  mermaid: { className: 'diagram mermaid', draw: drawMermaid },
  dot: { className: 'diagram graphviz', draw: drawGraphviz },
  graphviz: { className: 'diagram graphviz', draw: drawGraphviz },
};

/** The part that needs no library: styles callouts and swaps each diagram's source for the panel it is drawn in. */
export function markRich(root) {
  for (const quote of root.querySelectorAll('blockquote')) markCallout(quote);
  for (const code of root.querySelectorAll('pre > code')) {
    const language = languageOf(code);
    if (!Object.hasOwn(DIAGRAMS, language)) continue;
    const panel = el('div', `${DIAGRAMS[language].className} is-waiting`);
    sources.set(panel, code);
    code.parentElement.replaceWith(panel);
  }
}

/** Draws the diagrams, code and math inside `root`, all at once. Safe to run twice. */
export async function enhanceRich(root, boot = {}) {
  markRich(root);
  await Promise.all([
    ...[...root.querySelectorAll('.diagram.is-waiting')].map((panel) => drawDiagram(panel, boot)),
    ...[...root.querySelectorAll('pre > code[class*="language-"]')].map((code) => highlight(code, boot)),
    renderMath(root, boot),
  ]);
  return root;
}

const languageOf = (code) => code.className.match(/language-([\w-]+)/)?.[1];

function markCallout(quote) {
  const first = quote.querySelector('p');
  const kind = first?.textContent.match(CALLOUT)?.[1];
  if (!kind) return;
  quote.classList.add('callout', `callout-${kind.toLowerCase()}`);
  const label = kind[0] + kind.slice(1).toLowerCase();
  first.innerHTML = first.innerHTML.replace(/^\[!\w+\]\s*/, `<strong>${label}</strong> `);
}

/** A diagram that can't be drawn goes back to its source, with the reason under it. */
async function drawDiagram(panel, boot) {
  const code = sources.get(panel);
  const language = languageOf(code);
  try {
    await DIAGRAMS[language].draw(panel, code.textContent, boot);
    panel.classList.remove('is-waiting');
  } catch (error) {
    const source = el('pre');
    source.append(code);
    panel.replaceWith(source);
    source.after(el('div', 'render-error', `${language}: ${error.message}`));
  }
}

async function highlight(code, boot) {
  const language = languageOf(code);
  try {
    const prism = await loadEngine('prism', boot);
    const grammar = prism.languages[language];
    if (grammar) code.innerHTML = prism.highlight(code.textContent, grammar, language);
  } catch (error) {
    code.parentElement.after(el('div', 'render-error', `${language}: ${error.message}`));
  }
}
