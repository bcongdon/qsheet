import { el } from './dom.js';
import { loadEngine } from './engines.js';
import { drawGraphviz } from './graphviz.js';
import { drawMermaid } from './mermaid.js';

const CALLOUT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/;
const MATH = /\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$/g;
const NEVER_MATH = 'code,pre,script,style,svg,.katex';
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

async function renderMath(root, boot) {
  const nodes = textNodes(root).filter((node) => /\$[^$]/.test(node.textContent));
  if (!nodes.length) return;
  const katex = await loadEngine('katex', boot);
  addKatexStyles(boot);
  for (const node of nodes) node.replaceWith(withMath(node.textContent, katex));
}

/** Math works on text nodes so it never mutates code, attributes, SVGs, or widget source. */
function textNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode())
    if (!walker.currentNode.parentElement.closest(NEVER_MATH)) nodes.push(walker.currentNode);
  return nodes;
}

function addKatexStyles(boot) {
  if (document.querySelector('[data-qsheet-katex-css]')) return;
  const link = el('link');
  link.rel = 'stylesheet';
  link.href = `${boot.basePath || ''}/assets/vendor/katex.css`;
  link.dataset.qsheetKatexCss = '';
  document.head.append(link);
}

function withMath(text, katex) {
  const fragment = document.createDocumentFragment();
  let end = 0;
  for (const match of text.matchAll(MATH)) {
    const [source, display, inline] = match;
    const node = display ? el('div', 'math-display') : el('span', 'math-inline');
    katex.render(display || inline, node, { displayMode: !!display, throwOnError: false, trust: false });
    fragment.append(document.createTextNode(text.slice(end, match.index)), node);
    end = match.index + source.length;
  }
  fragment.append(document.createTextNode(text.slice(end)));
  return fragment;
}
