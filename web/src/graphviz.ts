import type { Viz } from '@viz-js/viz';
import type { Boot } from '../../core/types.ts';
import { loadEngine } from './engines.ts';

const DEFAULTS = {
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

let renderer: Promise<Viz> | undefined;

export async function drawGraphviz(panel: HTMLElement, source: string, boot: Partial<Boot>) {
  const viz = await loadEngine('viz', boot);
  renderer ||= viz.instance();
  const svg = (await renderer).renderSVGElement(source, DEFAULTS);
  // 1pt drawn as 1px, so labels keep their size.
  svg.setAttribute('width', String(Math.ceil(svg.viewBox.baseVal.width)));
  svg.setAttribute('height', String(Math.ceil(svg.viewBox.baseVal.height)));
  usePageColors(svg);
  panel.append(svg);
}

/** Colors the author set are kept; everything Graphviz drew in its default black takes the page's colors. */
function usePageColors(svg: SVGSVGElement) {
  for (const shape of svg.querySelectorAll('path,polygon,ellipse,polyline')) {
    const fill = shape.getAttribute('fill');
    if (shape.getAttribute('stroke') === 'black') shape.classList.add('gv-line');
    if (fill === 'black') shape.classList.add('gv-solid');
    else if (fill === 'none' && shape.closest('.node')) shape.classList.add('gv-node');
  }
  for (const text of svg.querySelectorAll('text')) {
    if (text.hasAttribute('fill')) continue;
    const fill = text.closest('.node')?.querySelector('path,polygon,ellipse')?.getAttribute('fill');
    if (!fill || ['none', 'transparent'].includes(fill)) text.classList.add('gv-text');
    else text.setAttribute('fill', readableOn(fill));
  }
}

/** Near-black or white, whichever reads against `color`. A canvas works it out because authors can use any CSS name. */
function readableOn(color: string) {
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) throw new Error('No canvas');
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  const brightness = r * 0.299 + g * 0.587 + b * 0.114;
  return brightness > 140 ? '#15191f' : '#ffffff';
}
