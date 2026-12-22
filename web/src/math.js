import { el } from './dom.js';
import { loadEngine } from './engines.js';

/**
 * `$$display$$` and `$inline$`. So that prices stay text, an inline formula can't start with a space, end with one, or
 * have a digit right after it. `\$` is always a plain dollar sign.
 */
const MATH = /(?<!\\)\$\$([\s\S]+?)\$\$|(?<![\\$])\$(?![\s$])([^\n$]*?[^\s$\\])\$(?!\d)/;
const ESCAPED_DOLLAR = /\\\$/;
const MATH_OR_ESCAPE = new RegExp(`${MATH.source}|${ESCAPED_DOLLAR.source}`, 'g');
const NEVER_MATH = 'code,pre,script,style,svg,.katex,.literal-dollar';

export const hasMath = (text) => MATH.test(text);

/**
 * Markdown drops the backslash of `\$` before `renderMath` could see it. In an element of its own, the dollar sign can't
 * pair up with another, however often the page is searched for math.
 */
export const escapedDollar = {
  name: 'escapedDollar',
  level: 'inline',
  start: (source) => source.match(ESCAPED_DOLLAR)?.index,
  tokenizer(source) {
    if (source.startsWith('\\$')) return { type: 'escapedDollar', raw: '\\$' };
  },
  renderer: () => literalDollar().outerHTML,
};

/** An image's alt text is an attribute, where an element would show up as its source. */
export function unescapeAltDollars(token) {
  if (token.type !== 'image' || !token.text.includes('\\$')) return;
  token.text = token.text.replaceAll('\\$', '$');
  delete token.tokens; // so that the alt text is taken from `text`
}

const literalDollar = () => el('span', 'literal-dollar', '$');

export async function renderMath(root, boot) {
  const nodes = textNodes(root).filter((node) => node.textContent.search(MATH_OR_ESCAPE) >= 0);
  if (!nodes.length) return;
  const katex = nodes.some((node) => hasMath(node.textContent)) ? await loadKatex(boot) : null;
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

async function loadKatex(boot) {
  const katex = await loadEngine('katex', boot);
  if (document.querySelector('[data-qsheet-katex-css]')) return katex;
  const link = el('link');
  link.rel = 'stylesheet';
  link.href = `${boot.basePath || ''}/assets/vendor/katex.css`;
  link.dataset.qsheetKatexCss = '';
  document.head.append(link);
  return katex;
}

function withMath(text, katex) {
  const fragment = document.createDocumentFragment();
  let end = 0;
  for (const match of text.matchAll(MATH_OR_ESCAPE)) {
    const [source, display, inline] = match;
    const formula = display || inline;
    const node = formula ? drawFormula(formula, !!display, katex) : literalDollar();
    fragment.append(document.createTextNode(text.slice(end, match.index)), node);
    end = match.index + source.length;
  }
  fragment.append(document.createTextNode(text.slice(end)));
  return fragment;
}

function drawFormula(formula, displayMode, katex) {
  const node = displayMode ? el('div', 'math-display') : el('span', 'math-inline');
  katex.render(formula, node, { displayMode, throwOnError: false, trust: false });
  return node;
}
