import { el } from './dom.js';

const DIAGRAM_FENCE = /^(`{3,}|~{3,})(mermaid|dot|graphviz)\b/;
const MATH = /\$\$[\s\S]+?\$\$|\$[^\n$]+?\$/;
const MERMAID_NAMES = {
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
export function groupFigures(entries) {
  const nodes = [];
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
export function widenLargeFigures(sheet) {
  for (const card of sheet.querySelectorAll('.ks-card')) {
    const svg = card.querySelector('.diagram svg');
    if (svg && svg.viewBox.baseVal.width > card.clientWidth * 1.25) card.classList.add('is-wide');
  }
}

function figureKind({ type, kind, markdown }) {
  if (type !== 'prose') return null;
  if (DIAGRAM_FENCE.test(markdown)) return 'diagram';
  if (kind !== 'heading' && MATH.test(markdown)) return 'math';
  return null;
}

function figureGrid(entries) {
  const grid = el('div', 'ks-viz-grid');
  let mathCard = null;
  for (const { segment, node } of entries) {
    const isMath = figureKind(segment) === 'math';
    // Consecutive formulas share a card.
    if (isMath && mathCard) {
      mathCard.lastChild.append(node);
      continue;
    }
    const card = figureCard(isMath ? 'Formula' : diagramName(segment.markdown), node);
    mathCard = isMath ? card : null;
    grid.append(card);
  }
  return grid;
}

function figureCard(caption, node) {
  const head = el('div', 'ks-card-head');
  head.append(el('span', '', caption));
  const body = el('div', 'ks-card-body');
  body.append(node);
  const card = el('section', 'ks-card');
  card.append(head, body);
  return card;
}

/** A figure's caption says what kind of diagram it is, read from the source. */
function diagramName(markdown) {
  const language = markdown.match(/^[`~]+(\S+)/)[1];
  if (language !== 'mermaid') return 'Graph';
  const isCode = (line) => line.trim() && !/^\s*(%%|---)/.test(line);
  const [, ...source] = markdown.split('\n');
  const type =
    source
      .find(isCode)
      ?.trim()
      .match(/^[\w-]+/)?.[0] || '';
  if (type.startsWith('stateDiagram')) return 'States';
  return MERMAID_NAMES[type] || 'Diagram';
}
