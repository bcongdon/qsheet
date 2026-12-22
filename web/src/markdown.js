import { Marked } from 'marked';
import { el, escapeHtml } from './dom.js';
import { loadEngine } from './engines.js';
import { escapedDollar, unescapeAltDollars } from './math.js';
import { enhanceRich } from './rich-content.js';

const marked = new Marked({ extensions: [escapedDollar], walkTokens: unescapeAltDollars });

const FOOTNOTE_DEFINITION = /^\[\^([^\]]+)\]:\s*(.*)$/gm;
const FOOTNOTE_REFERENCE = /\[\^([^\]]+)\]/g;

/** Links leave the review open and start in a new tab, except jumps within the page and links whose author chose a target. */
export function linkOut(link) {
  link.rel = 'noopener noreferrer';
  if (!link.hasAttribute('target') && !link.getAttribute('href')?.startsWith('#')) link.target = '_blank';
  return link;
}

/**
 * Inline markdown for table cells and short fields: links, emphasis, code and math, with single newlines kept as
 * line breaks. No block constructs, so "1. foo" stays text rather than becoming a list.
 */
export async function renderInline(md, boot = {}) {
  const root = el('span', 'inline-md');
  root.innerHTML = marked.parseInline(String(md ?? ''), { gfm: true, breaks: true });
  await sanitize(root, boot, { html: true });
  for (const link of root.querySelectorAll('a')) linkOut(link);
  return enhanceRich(root, boot);
}

/** A whole piece of prose, with footnotes, images, callouts, diagrams, code and math. */
export async function renderMarkdown(md, boot = {}) {
  const { body, footnotes } = extractFootnotes(md, boot);
  const root = el('div', 'markdown');
  root.innerHTML = marked.parse(body, { gfm: true, breaks: false });
  if (footnotes.length) root.append(footnoteList(footnotes));
  await sanitize(root, boot, { html: true, svg: true, svgFilters: true });
  for (const image of root.querySelectorAll('img')) prepareImage(image, boot);
  for (const link of root.querySelectorAll('a')) linkOut(link);
  return enhanceRich(root, boot);
}

/** Only when the canvas asks for it (`safeHtml`); by default the author's HTML is trusted. */
async function sanitize(root, boot, profiles) {
  if (!boot.safeHtml && !boot.meta?.safeHtml) return;
  const purifier = await loadEngine('dompurify', boot);
  root.innerHTML = purifier.sanitize(root.innerHTML, { USE_PROFILES: profiles });
}

/**
 * Takes footnote definitions out of `md` and numbers the references to them. The page renders prose piece by piece,
 * so a definition may be in another piece of the document. Returns the used footnotes in order.
 */
function extractFootnotes(md, boot) {
  const definitions = new Map();
  const allProse = boot.document?.prose?.map((piece) => piece.markdown).join('\n') || '';
  for (const [, id, text] of allProse.matchAll(FOOTNOTE_DEFINITION)) definitions.set(id, text);

  const used = [];
  const body = md
    .replace(FOOTNOTE_DEFINITION, (_, id, text) => {
      definitions.set(id, text);
      return '';
    })
    .replace(FOOTNOTE_REFERENCE, (reference, id) => {
      if (!definitions.has(id)) return reference;
      if (!used.includes(id)) used.push(id);
      return `<sup><a href="#fn-${escapeHtml(id)}">${used.indexOf(id) + 1}</a></sup>`;
    });
  return { body, footnotes: used.map((id) => ({ id, text: definitions.get(id) })) };
}

function footnoteList(footnotes) {
  const list = el('ol', 'footnotes');
  for (const { id, text } of footnotes) {
    const item = el('li');
    item.id = `fn-${id}`;
    item.innerHTML = marked.parseInline(text);
    list.append(item);
  }
  return list;
}

function prepareImage(image, boot) {
  const src = image.getAttribute('src');
  // Stored assets are addressed from the server's root, which a proxy may have moved.
  if (boot.basePath && src?.startsWith('/c/')) image.src = boot.basePath + src;
  image.loading = 'lazy';
  image.decoding = 'async';
}
