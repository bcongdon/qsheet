import type { MermaidConfig } from 'mermaid';
import type { Boot } from '../../core/types.ts';
import { loadEngine } from './engines.ts';

// What each panel was drawn from, so it can be drawn again.
const drawings = new WeakMap<Element, { source: string; boot: Partial<Boot> }>();
let lastId = 0;
let lastRedraw = 0;
let lastDrawing = Promise.resolve();

/** One at a time, with a pause between: drawing takes long enough that several in a row would freeze the page. */
export function drawMermaid(panel: HTMLElement, source: string, boot: Partial<Boot>): Promise<void> {
  const drawing = lastDrawing
    .then(() => new Promise<void>((resolve) => setTimeout(resolve)))
    .then(() => draw(panel, source, boot));
  lastDrawing = drawing.catch(() => {});
  return drawing;
}

async function draw(panel: HTMLElement, source: string, boot: Partial<Boot>) {
  const mermaid = await loadEngine('mermaid', boot);
  mermaid.initialize(pageConfig());
  const { svg } = await mermaid.render(`qsheet-diagram-${++lastId}`, source);
  panel.innerHTML = svg;
  drawings.set(panel, { source, boot });
}

/** Mermaid bakes colors into its SVG, so a theme switch draws it again. Graphviz follows the theme through CSS. */
export async function redrawDiagrams(root: ParentNode) {
  const thisRedraw = ++lastRedraw;
  for (const panel of root.querySelectorAll<HTMLElement>('.diagram.mermaid')) {
    if (thisRedraw !== lastRedraw) return; // switched again; that one draws them all
    const drawing = drawings.get(panel);
    if (!drawing) continue;
    try {
      await drawMermaid(panel, drawing.source, drawing.boot);
    } catch {
      /* keep the last good drawing */
    }
  }
}

/** The page's own colors and type, so Mermaid and Graphviz diagrams read as one set in either theme. */
function pageConfig(): MermaidConfig {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(`--${name}`).trim();
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontSize: 13,
    fontFamily: token('font-sans'),
    themeVariables: themeVariables(token),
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
  };
}

function themeVariables(token: (name: string) => string) {
  const ink = token('ink');
  const soft = token('ink-secondary');
  const line = token('ink-muted');
  const node = token('sheet');
  const edge = token('border-strong');
  const band = token('chrome-subtle');
  return {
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
    noteBkgColor: token('accent-soft'),
    noteBorderColor: token('accent-border'),
    noteTextColor: ink,
    activationBkgColor: band,
    activationBorderColor: edge,
  };
}
