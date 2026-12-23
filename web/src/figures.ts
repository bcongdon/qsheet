import type { Segment } from '../../core/types.ts';
import { el } from './dom.ts';
import { hasMath } from './math.ts';

const DIAGRAM_KINDS = ['mermaid', 'dot', 'graphviz'];
const MERMAID_NAMES: Record<string, string> = {
  sequenceDiagram: 'Sequence',
  flowchart: 'Flowchart',
  graph: 'Flowchart',
  classDiagram: 'Classes',
  erDiagram: 'Entities',
  gantt: 'Timeline',
  timeline: 'Timeline',
  pie: 'Breakdown',
  mindmap: 'Mind map',
  journey: 'Journey',
  gitGraph: 'Branches',
};

/**
 * Turns the page's `{ segment, node }` entries into the nodes to show. A diagram, and any diagrams or math right
 * after it, become captioned cards in one grid; everything else stays as it is.
 */
/** A segment of the page and the node drawn for it. */
interface FigureEntry {
  segment: Segment;
  node: Node;
}

export function groupFigures(entries: FigureEntry[]) {
  const nodes: Node[] = [];
  let index = 0;
  while (index < entries.length) {
    if (figureKind(entries[index].segment) !== 'diagram') {
      nodes.push(entries[index].node);
      index++;
      continue;
    }
    const start = index;
    while (index < entries.length && figureKind(entries[index].segment)) index++;
    nodes.push(figureGrid(entries.slice(start, index)));
  }
  return nodes;
}

/** A diagram too wide for its column takes the whole row instead of shrinking until its labels can't be read. */
export function widenLargeFigures(sheet: Element) {
  for (const card of sheet.querySelectorAll('.ks-card')) {
    const svg = card.querySelector<SVGSVGElement>('.diagram svg');
    if (svg && svg.viewBox.baseVal.width > card.clientWidth * 1.25) card.classList.add('is-wide');
  }
}

function figureKind(segment: Segment) {
  if (segment.type !== 'prose') return null;
  const { kind, markdown } = segment;
  if (DIAGRAM_KINDS.includes(kind)) return 'diagram';
  if (kind !== 'heading' && hasMath(markdown)) return 'math';
  return null;
}

function figureGrid(entries: FigureEntry[]) {
  const grid = el('div', 'ks-viz-grid');
  let mathBody: HTMLElement | null = null;
  for (const { segment, node } of entries) {
    const isMath = figureKind(segment) === 'math';
    // Consecutive formulas share a card.
    if (isMath && mathBody) {
      mathBody.append(node);
      continue;
    }
    const { card, body } = figureCard(isMath ? 'Formula' : diagramName(segment), node);
    mathBody = isMath ? body : null;
    grid.append(card);
  }
  return grid;
}

function figureCard(caption: string, node: Node) {
  const head = el('div', 'ks-card-head');
  head.append(el('span', '', caption));
  const body = el('div', 'ks-card-body');
  body.append(node);
  const card = el('section', 'ks-card');
  card.append(head, body);
  return { card, body };
}

/** A figure's caption says what kind of diagram it is, read from the source. */
function diagramName(segment: Segment) {
  if (segment.type !== 'prose' || segment.kind !== 'mermaid') return 'Graph';
  const { markdown } = segment;
  const isCode = (line: string) => line.trim() && !/^\s*(%%|---)/.test(line);
  const [, ...source] = markdown.split('\n');
  const type =
    source
      .find(isCode)
      ?.trim()
      .match(/^[\w-]+/)?.[0] || '';
  if (type.startsWith('stateDiagram')) return 'States';
  return MERMAID_NAMES[type] || 'Diagram';
}
