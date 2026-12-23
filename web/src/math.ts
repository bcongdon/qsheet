import type { TokenizerAndRendererExtension, Token } from 'marked';
import type * as Katex from 'katex';
import type { Boot } from '../../core/types.ts';
import { el } from './dom.ts';
import { loadEngine, loadStyles } from './engines.ts';

/**
 * `$$display$$` and `$inline$`. So that prices stay text, an inline formula can't start with a space, end with one, or
 * have a digit right after it. `\$` is always a plain dollar sign.
 */
const MATH = /(?<!\\)\$\$([\s\S]+?)\$\$|(?<![\\$])\$(?![\s$])([^\n$]*?[^\s$\\])\$(?!\d)/;
const ESCAPED_DOLLAR = /\\\$/;
const MATH_OR_ESCAPE = new RegExp(`${MATH.source}|${ESCAPED_DOLLAR.source}`, 'g');
const NEVER_MATH = 'code,pre,script,style,svg,.katex,.literal-dollar';

export const hasMath = (text: string) => MATH.test(text);

/**
 * Markdown drops the backslash of `\$` before `renderMath` could see it. In an element of its own, the dollar sign can't
 * pair up with another, however often the page is searched for math.
 */
export const escapedDollar: TokenizerAndRendererExtension = {
  name: 'escapedDollar',
  level: 'inline',
  start: (source: string) => source.match(ESCAPED_DOLLAR)?.index,
  tokenizer(source: string) {
    if (source.startsWith('\\$')) return { type: 'escapedDollar', raw: '\\$' };
  },
  renderer: () => literalDollar().outerHTML,
};

/** An image's alt text is an attribute, where an element would show up as its source. */
export function unescapeAltDollars(token: Token) {
  if (token.type !== 'image' || !token.text.includes('\\$')) return;
  token.text = token.text.replaceAll('\\$', '$');
  delete token.tokens; // so that the alt text is taken from `text`
}

const literalDollar = () => el('span', 'literal-dollar', '$');

export async function renderMath(root: Element, boot: Partial<Boot>) {
  const nodes = textNodes(root).filter((node) => node.data.search(MATH_OR_ESCAPE) >= 0);
  if (!nodes.length) return;
  const katex = nodes.some((node) => hasMath(node.data)) ? await loadKatex(boot) : null;
  for (const node of nodes) node.replaceWith(withMath(node.data, katex));
}

/** Math works on text nodes so it never mutates code, attributes, SVGs, or widget source. */
function textNodes(root: Element) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode())
    if (!walker.currentNode.parentElement?.closest(NEVER_MATH)) nodes.push(walker.currentNode as Text);
  return nodes;
}

async function loadKatex(boot: Partial<Boot>) {
  const [katex] = await Promise.all([loadEngine('katex', boot), loadStyles('vendor/katex.css')]);
  return katex;
}

function withMath(text: string, katex: typeof Katex | null) {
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

function drawFormula(formula: string, displayMode: boolean, katex: typeof Katex | null) {
  if (!katex) throw new Error('KaTeX is not loaded');
  const node = displayMode ? el('div', 'math-display') : el('span', 'math-inline');
  katex.render(formula, node, { displayMode, throwOnError: false, trust: false });
  return node;
}
