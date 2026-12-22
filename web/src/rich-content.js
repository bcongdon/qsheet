import { el } from './dom.js';
import { loadEngine } from './engines.js';
import { drawGraphviz } from './graphviz.js';
import { renderMath } from './math.js';
import { drawMermaid } from './mermaid.js';

const CALLOUT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/;
const DIAGRAMS = {
  mermaid: { className: 'diagram mermaid', draw: drawMermaid },
  dot: { className: 'diagram graphviz', draw: drawGraphviz },
  graphviz: { className: 'diagram graphviz', draw: drawGraphviz },
};

/** Turns callouts, diagrams, code and math inside `root` into their finished form. Safe to run twice. */
export async function enhanceRich(root, boot = {}) {
  for (const quote of root.querySelectorAll('blockquote')) markCallout(quote);
  for (const code of root.querySelectorAll('pre > code')) await enhanceCode(code, boot);
  await renderMath(root, boot);
  return root;
}

function markCallout(quote) {
  const first = quote.querySelector('p');
  const kind = first?.textContent.match(CALLOUT)?.[1];
  if (!kind) return;
  quote.classList.add('callout', `callout-${kind.toLowerCase()}`);
  const label = kind[0] + kind.slice(1).toLowerCase();
  first.innerHTML = first.innerHTML.replace(/^\[!\w+\]\s*/, `<strong>${label}</strong> `);
}

/** Draws a diagram or highlights code. A failure is reported under the source, which stays readable. */
async function enhanceCode(code, boot) {
  const language = code.className.match(/language-([\w-]+)/)?.[1];
  if (!language) return;
  try {
    if (Object.hasOwn(DIAGRAMS, language)) await replaceWithDiagram(code, DIAGRAMS[language], boot);
    else await highlight(code, language, boot);
  } catch (error) {
    code.parentElement.after(el('div', 'render-error', `${language}: ${error.message}`));
  }
}

async function replaceWithDiagram(code, { className, draw }, boot) {
  const panel = el('div', className);
  await draw(panel, code.textContent, boot);
  code.parentElement.replaceWith(panel);
}

async function highlight(code, language, boot) {
  const prism = await loadEngine('prism', boot);
  const grammar = prism.languages[language];
  if (grammar) code.innerHTML = prism.highlight(code.textContent, grammar, language);
}
