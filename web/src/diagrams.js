import { loadEngine } from './engines.js';
let diagramId = 0;
// Diagrams use the page's own colours and type, so both engines read as one set in either theme.
const mermaidSources = new WeakMap();
export async function drawMermaid(panel, source, boot) {
  const engine = await loadEngine('mermaid', boot),
    mermaid = engine.default || engine;
  const styles = getComputedStyle(document.documentElement),
    token = (name) => styles.getPropertyValue('--' + name).trim();
  const ink = token('ink'),
    soft = token('ink-secondary'),
    line = token('ink-muted'),
    node = token('sheet'),
    edge = token('border-strong'),
    band = token('chrome-subtle'),
    accent = token('accent-soft');
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontSize: 13,
    fontFamily: token('font-sans'),
    themeVariables: {
      darkMode: document.documentElement.dataset.theme === 'dark',
      fontSize: '13px',
      background: token('sheet-subtle'),
      primaryColor: node,
      primaryTextColor: ink,
      primaryBorderColor: edge,
      secondaryColor: band,
      secondaryTextColor: ink,
      secondaryBorderColor: edge,
      tertiaryColor: band,
      tertiaryTextColor: ink,
      tertiaryBorderColor: edge,
      lineColor: line,
      textColor: ink,
      mainBkg: node,
      nodeBorder: edge,
      clusterBkg: band,
      clusterBorder: edge,
      titleColor: ink,
      edgeLabelBackground: token('sheet-subtle'),
      actorBkg: node,
      actorBorder: edge,
      actorTextColor: ink,
      actorLineColor: edge,
      signalColor: line,
      signalTextColor: soft,
      labelBoxBkgColor: band,
      labelBoxBorderColor: edge,
      labelTextColor: ink,
      loopTextColor: soft,
      noteBkgColor: accent,
      noteBorderColor: token('accent-border'),
      noteTextColor: ink,
      activationBkgColor: band,
      activationBorderColor: edge,
    },
    sequence: {
      mirrorActors: false,
      width: 96,
      height: 36,
      actorMargin: 32,
      messageMargin: 30,
      diagramMarginX: 4,
      diagramMarginY: 4,
      actorFontSize: 13,
      messageFontSize: 12.5,
      noteFontSize: 12.5,
    },
    flowchart: { nodeSpacing: 32, rankSpacing: 36, padding: 10 },
  });
  const { svg } = await mermaid.render('qsheet-diagram-' + ++diagramId, source);
  panel.innerHTML = svg;
  mermaidSources.set(panel, { source, boot });
}
// Mermaid bakes colours into its SVG, so a theme switch draws it again. Graphviz follows the theme through CSS.
export async function redrawDiagrams(root) {
  for (const panel of root.querySelectorAll('.diagram.mermaid')) {
    const drawn = mermaidSources.get(panel);
    if (drawn)
      try {
        await drawMermaid(panel, drawn.source, drawn.boot);
      } catch {
        /* keep the last good drawing */
      }
  }
}
export const GRAPHVIZ_DEFAULTS = {
  graphAttributes: {
    bgcolor: 'transparent',
    nodesep: 0.35,
    ranksep: 0.4,
    fontname: 'Helvetica',
    fontsize: 13,
  },
  nodeAttributes: {
    shape: 'box',
    style: 'rounded',
    fontname: 'Helvetica',
    fontsize: 13,
    height: 0.4,
    margin: '0.16,0.06',
  },
  edgeAttributes: { fontname: 'Helvetica', fontsize: 12, arrowsize: 0.65 },
};
// Colours the author set are kept; everything Graphviz drew in its default black takes the page's colours.
// A label on an author-filled node is black or white, whichever reads against that fill.
export function themeGraphviz(svg) {
  const box = svg.viewBox.baseVal;
  svg.setAttribute('width', Math.ceil(box.width));
  svg.setAttribute('height', Math.ceil(box.height)); // 1pt drawn as 1px, so labels keep their size
  for (const shape of svg.querySelectorAll('path,polygon,ellipse,polyline')) {
    if (shape.getAttribute('stroke') === 'black') shape.classList.add('gv-line');
    if (shape.getAttribute('fill') === 'black') shape.classList.add('gv-solid');
    else if (shape.getAttribute('fill') === 'none' && shape.closest('.node')) shape.classList.add('gv-node');
  }
  for (const text of svg.querySelectorAll('text')) {
    if (text.hasAttribute('fill')) continue;
    const fill = text.closest('.node')?.querySelector('path,polygon,ellipse')?.getAttribute('fill');
    const probe =
      fill && !['none', 'transparent'].includes(fill)
        ? document.createElement('canvas').getContext('2d')
        : null;
    if (!probe) {
      text.classList.add('gv-text');
      continue;
    }
    probe.fillStyle = fill;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
    text.setAttribute('fill', r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#15191f' : '#ffffff');
  }
  return svg;
}
