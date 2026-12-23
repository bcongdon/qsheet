import { Marked } from 'marked';
import type { Boot, ImageSize, ProseSegment } from '../../core/types.ts';
import { el, escapeHtml } from './dom.ts';
import { loadEngine } from './engines.ts';
import { escapedDollar, unescapeAltDollars } from './math.ts';
import { enhanceRich, markRich } from './rich-content.ts';

const marked = new Marked({ extensions: [escapedDollar], walkTokens: unescapeAltDollars });

const FOOTNOTE_DEFINITION = /^\[\^([^\]]+)\]:\s*(.*)$/gm;
const FOOTNOTE_REFERENCE = /\[\^([^\]]+)\]/g;

/** Links leave the review open and start in a new tab, except jumps within the page and links whose author chose a target. */
export function linkOut(link: HTMLAnchorElement): HTMLAnchorElement {
  link.rel = 'noopener noreferrer';
  if (!link.hasAttribute('target') && !link.getAttribute('href')?.startsWith('#')) link.target = '_blank';
  return link;
}

/**
 * Inline markdown for table cells and short fields: links, emphasis, code and math, with single newlines kept as
 * line breaks. No block constructs, so "1. foo" stays text rather than becoming a list.
 */
export async function renderInline(md: unknown, boot: Partial<Boot> = {}): Promise<HTMLElement> {
  const html = marked.parseInline(String(md ?? ''), { gfm: true, breaks: true, async: false });
  const root = el('span', 'inline-md');
  root.innerHTML = await sanitize(html, boot, { html: true });
  for (const link of root.querySelectorAll('a')) linkOut(link);
  return enhanceRich(root, boot);
}

/**
 * A whole piece of prose, with footnotes, images and callouts. Diagrams, highlighted code and math need large
 * libraries; call `enhanceRich` on the result for those, so that the text doesn't have to wait.
 */
export async function renderMarkdown(md: string, boot: Partial<Boot> = {}): Promise<HTMLElement> {
  const { body, footnotes } = extractFootnotes(md, boot);
  let html = marked.parse(body, { gfm: true, breaks: false, async: false });
  if (footnotes.length) html += footnoteList(footnotes).outerHTML;
  // Images in a template don't start loading, so there is time to say how they should.
  const template = document.createElement('template');
  template.innerHTML = await sanitize(html, boot, { html: true, svg: true, svgFilters: true });
  for (const image of template.content.querySelectorAll('img')) prepareImage(image, boot);
  const root = el('div', 'markdown');
  root.append(template.content);
  for (const link of root.querySelectorAll('a')) linkOut(link);
  markRich(root);
  return root;
}

/** Only when the canvas asks for it (`safeHtml`); by default the author's HTML is trusted. */
async function sanitize(
  html: string,
  boot: Partial<Boot>,
  profiles: { html?: boolean; svg?: boolean; svgFilters?: boolean },
) {
  if (!boot.safeHtml && !boot.meta?.safeHtml) return html;
  const purifier = await loadEngine('dompurify', boot);
  return purifier.sanitize(html, { USE_PROFILES: profiles });
}

const footnotesByProse = new WeakMap<ProseSegment[], [id: string, note: string][]>();

/** Every footnote the document defines. Each passage asks, so it is worked out once. */
function documentFootnotes(prose: ProseSegment[] | undefined) {
  if (!prose) return [];
  if (!footnotesByProse.has(prose)) {
    const text = prose.map((piece) => piece.markdown).join('\n');
    const definitions = [...text.matchAll(FOOTNOTE_DEFINITION)];
    footnotesByProse.set(
      prose,
      definitions.map(([, id, note]) => [id, note]),
    );
  }
  return footnotesByProse.get(prose) ?? [];
}

/**
 * Takes footnote definitions out of `md` and numbers the references to them. The page renders prose piece by piece,
 * so a definition may be in another piece of the document. Returns the used footnotes in order.
 */
function extractFootnotes(md: string, boot: Partial<Boot>) {
  const definitions = new Map(documentFootnotes(boot.document?.prose));
  const used: string[] = [];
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
  return { body, footnotes: used.map((id) => ({ id, text: definitions.get(id) ?? '' })) };
}

function footnoteList(footnotes: { id: string; text: string }[]) {
  const list = el('ol', 'footnotes');
  for (const { id, text } of footnotes) {
    const item = el('li');
    item.id = `fn-${id}`;
    item.innerHTML = marked.parseInline(text, { async: false });
    list.append(item);
  }
  return list;
}

/** Keeps the page from moving when the image arrives. An author's own size comes first. */
export function reserveSpace(image: HTMLImageElement, size: ImageSize | undefined) {
  if (!size || image.hasAttribute('width') || image.hasAttribute('height')) return;
  [image.width, image.height] = size;
}

function prepareImage(image: HTMLImageElement, boot: Partial<Boot>) {
  const src = image.getAttribute('src');
  reserveSpace(image, src ? boot.imageSizes?.[src] : undefined);
  // Stored assets are addressed from the server's root, which a proxy may have moved.
  if (boot.basePath && src?.startsWith('/c/')) image.src = boot.basePath + src;
  image.loading = 'lazy';
  image.decoding = 'async';
}
