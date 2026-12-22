import { marked } from 'marked';
import { el, escapeHtml } from './dom.js';
import { loadEngine } from './engines.js';
import { drawMermaid, themeGraphviz, GRAPHVIZ_DEFAULTS } from './diagrams.js';
let viz;
// Links leave the review open and start in a new tab, except jumps within the page and links whose author chose a target.
export function linkOut(link) {
  link.rel = 'noopener noreferrer';
  if (!link.hasAttribute('target') && !link.getAttribute('href')?.startsWith('#')) link.target = '_blank';
  return link;
}
export async function enhanceRich(root, boot = {}) {
  for (const quote of root.querySelectorAll('blockquote')) {
    const first = quote.querySelector('p');
    const marker = first?.textContent.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
    if (marker) {
      quote.classList.add('callout', `callout-${marker[1].toLowerCase()}`);
      first.innerHTML = first.innerHTML.replace(
        /^\[!\w+\]\s*/,
        `<strong>${marker[1][0] + marker[1].slice(1).toLowerCase()}</strong> `,
      );
    }
  }
  for (const code of root.querySelectorAll('pre > code')) {
    const lang = code.className.match(/language-([\w-]+)/)?.[1];
    if (!lang) continue;
    try {
      if (lang === 'mermaid') {
        const panel = el('div', 'diagram mermaid');
        await drawMermaid(panel, code.textContent, boot);
        code.parentElement.replaceWith(panel);
      } else if (['dot', 'graphviz'].includes(lang)) {
        const engine = await loadEngine('viz', boot);
        viz ||= engine.instance();
        const instance = await viz;
        const panel = el('div', 'diagram graphviz');
        panel.append(themeGraphviz(instance.renderSVGElement(code.textContent, GRAPHVIZ_DEFAULTS)));
        code.parentElement.replaceWith(panel);
      } else {
        const engine = await loadEngine('prism', boot),
          prism = engine.default || engine;
        if (prism.languages[lang])
          code.innerHTML = prism.highlight(code.textContent, prism.languages[lang], lang);
      }
    } catch (error) {
      const warning = el('div', 'render-error', `${lang}: ${error.message}`);
      code.parentElement.after(warning);
    }
  }
  // Work on text nodes so math never mutates code, attributes, SVGs, or widget source.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT),
    nodes = [];
  while (walker.nextNode())
    if (!walker.currentNode.parentElement.closest('code,pre,script,style,svg,.katex'))
      nodes.push(walker.currentNode);
  const mathNodes = nodes.filter((n) => /\$[^$]/.test(n.textContent));
  if (mathNodes.length) {
    const engine = await loadEngine('katex', boot),
      katex = engine.default || engine;
    if (!document.querySelector('[data-qsheet-katex-css]')) {
      const link = el('link');
      link.rel = 'stylesheet';
      link.href = `${boot.basePath || ''}/assets/vendor/katex.css`;
      link.dataset.qsheetKatexCss = '';
      document.head.append(link);
    }
    for (const node of mathNodes) {
      const text = node.textContent,
        fragment = document.createDocumentFragment();
      let last = 0;
      for (const match of text.matchAll(/\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$/g)) {
        fragment.append(document.createTextNode(text.slice(last, match.index)));
        const display = !!match[1],
          span = el(display ? 'div' : 'span', display ? 'math-display' : 'math-inline');
        katex.render(match[1] || match[2], span, { displayMode: display, throwOnError: false, trust: false });
        fragment.append(span);
        last = match.index + match[0].length;
      }
      fragment.append(document.createTextNode(text.slice(last)));
      node.replaceWith(fragment);
    }
  }
  return root;
}
// Inline markdown for table cells and short fields: links, emphasis, code and math, with single
// newlines kept as line breaks. No block constructs, so "1. foo" stays text rather than becoming a list.
export async function renderInline(md, boot = {}) {
  const root = el('span', 'inline-md');
  root.innerHTML = marked.parseInline(String(md ?? ''), { gfm: true, breaks: true });
  if (boot.safeHtml || boot.meta?.safeHtml) {
    const engine = await loadEngine('dompurify', boot),
      purifier = engine.default || engine;
    root.innerHTML = purifier.sanitize(root.innerHTML, { USE_PROFILES: { html: true } });
  }
  for (const a of root.querySelectorAll('a')) linkOut(a);
  await enhanceRich(root, boot);
  return root;
}
export async function renderMarkdown(md, boot = {}) {
  const notes = [],
    footnotes = new Map();
  const allProse = boot.document?.prose?.map((s) => s.markdown).join('\n') || '';
  for (const match of allProse.matchAll(/^\[\^([^\]]+)\]:\s*(.*)$/gm)) footnotes.set(match[1], match[2]);
  md = md.replace(/^\[\^([^\]]+)\]:\s*(.*)$/gm, (_, id, body) => {
    footnotes.set(id, body);
    return '';
  });
  md = md.replace(/\[\^([^\]]+)\]/g, (_, id) => {
    if (!footnotes.has(id)) return `[^${id}]`;
    if (!notes.includes(id)) notes.push(id);
    return `<sup><a href="#fn-${escapeHtml(id)}">${notes.indexOf(id) + 1}</a></sup>`;
  });
  const root = el('div', 'markdown');
  root.innerHTML = marked.parse(md, { gfm: true, breaks: false });
  if (notes.length) {
    const list = el('ol', 'footnotes');
    for (const id of notes) {
      const li = el('li');
      li.id = 'fn-' + id;
      li.innerHTML = marked.parseInline(footnotes.get(id));
      list.append(li);
    }
    root.append(list);
  }
  if (boot.safeHtml || boot.meta?.safeHtml) {
    const engine = await loadEngine('dompurify', boot),
      purifier = engine.default || engine;
    root.innerHTML = purifier.sanitize(root.innerHTML, {
      USE_PROFILES: { html: true, svg: true, svgFilters: true },
    });
  }
  for (const img of root.querySelectorAll('img')) {
    if (boot.basePath && img.getAttribute('src')?.startsWith('/c/'))
      img.src = boot.basePath + img.getAttribute('src');
    img.loading = 'lazy';
    img.decoding = 'async';
  }
  for (const a of root.querySelectorAll('a')) linkOut(a);
  await enhanceRich(root, boot);
  return root;
}
