// The code that gives a widget `window.qsheet`. view.ts turns this function into text with toString() and runs it
// inside the sandboxed frame, so it must stay self-contained: use nothing from outside it, not even a constant in
// this file, because the build renames or moves those. Repeating the size limit here is deliberate.

import type { JSONValue } from '../../core/types.ts';

/** What the frame's own page gets. It exists only inside the frame, so it isn't declared on the page's `window`. */
interface FrameApi {
  initialValue: JSONValue;
  setValue(value: unknown, meta?: unknown): void;
  resize(height?: number): void;
}
type FrameWindow = Window & { qsheet?: FrameApi; galley?: FrameApi };

/** A style that depends on the viewport's height, kept so it can be put back. */
interface ViewportDeclaration {
  style: CSSStyleDeclaration;
  name: string;
  value: string;
  priority: string;
}

/** The parts of a CSS rule that the walk reads; which of them a rule has depends on its kind. */
interface RuleParts {
  style?: CSSStyleDeclaration;
  selectorText?: string;
  cssRules?: CSSRuleList;
}

/**
 * `initial` is the answer so far, `channel` the secret that marks this widget's messages, `startHeight` the height
 * the frame is given before it reports its own.
 */
export function bridge(initial: JSONValue, channel: string, readonly: boolean, startHeight: number) {
  const assertJson = (value: unknown): void => {
    if (value === null || ['string', 'boolean'].includes(typeof value)) return;
    if (typeof value === 'number' && Number.isFinite(value)) return;
    if (
      typeof value !== 'object' ||
      ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(value))
    )
      throw new TypeError('qsheet values must be JSON-serializable');
    for (const item of Object.values(value)) assertJson(item);
  };
  const send = (kind: string, data: Record<string, unknown>) =>
    parent.postMessage({ qsheet: channel, kind, ...data }, '*');
  // galley: this project's earlier name, still used by older widgets
  (window as FrameWindow).qsheet = (window as FrameWindow).galley = Object.freeze({
    initialValue: initial,
    setValue(value: unknown, meta?: unknown) {
      if (readonly) return;
      // JSON.stringify detects cycles. The walk rejects values JSON would silently discard.
      const json = JSON.stringify({ value, ...(meta === undefined ? {} : { meta }) });
      assertJson(value);
      if (meta !== undefined) assertJson(meta);
      if (new TextEncoder().encode(json).length > 65536) throw new RangeError('qsheet payload exceeds 64 KB');
      send('value', JSON.parse(json));
    },
    resize(height?: number) {
      if (height) send('resize', { height });
      else fit({ always: true });
    },
  });

  // The frame is as tall as its content: the page's margin box plus the frame's own 1px borders.
  const FRAME_BORDERS = 2;
  let lastFitted: number | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  function fit({ always = false }: { always?: boolean } = {}) {
    clearTimeout(retry);
    // The document can finish loading before the page has laid the frame out. For a moment it's 0px wide, and then
    // it has a width but no boxes; a height read in either state is wrong. Nothing announces the end of that when the
    // frame is off screen (resize events and observer calls are held back until it's scrolled to), so look again.
    if (!document.body || !document.documentElement.getBoundingClientRect().width) {
      retry = setTimeout(() => fit({ always }), 20);
      return;
    }
    const height = contentHeight();
    mutations.takeRecords(); // measuring may have touched inline styles; that isn't a change to react to
    if (height === lastFitted && !always) return;
    lastFitted = height;
    send('resize', { height });
  }

  // Content sized to the viewport (100vh) grows with the frame, so a frame that followed it would never stop.
  // Those sizes are therefore worked out for a viewport height chosen here, never read from the frame's current one.
  // The result depends only on the content, not on timing.
  function contentHeight() {
    const declarations = viewportDeclarations();
    if (!declarations.length) return Math.ceil(measure()) + FRAME_BORDERS;
    // Look for a height where everything fits, such as twice the rest of the content for a 50vh image.
    const start = startHeight - FRAME_BORDERS;
    let viewport = start;
    let lastChange = Infinity;
    for (let round = 0; round < 30; round++) {
      const needed = measureAt(viewport, declarations);
      const change = Math.abs(needed - viewport);
      if (change < 0.1) return Math.ceil(needed) + FRAME_BORDERS;
      // Not closing in, so there is none: 100vh plus margins always needs more than it's given.
      if (change >= lastChange) break;
      lastChange = change;
      viewport = needed;
    }
    return Math.ceil(measureAt(start, declarations)) + FRAME_BORDERS;
  }

  function measure() {
    const { body, documentElement: root } = document;
    const page = root.getBoundingClientRect();
    let height = page.height; // includes the body's margins, even where a child's margin collapses into them
    // Content that overflows the body, such as a fixed-height body or a float.
    if (body.scrollHeight > body.clientHeight) {
      const borders = body.offsetHeight - body.clientHeight;
      const top = body.getBoundingClientRect().top - page.top;
      const marginBottom = parseFloat(getComputedStyle(body).marginBottom);
      height = Math.max(height, top + borders + body.scrollHeight + marginBottom);
    }
    return height;
  }

  /** The content's height if the viewport were `viewport` pixels high. Puts the styles back before anything is drawn. */
  function measureAt(viewport: number, declarations: ViewportDeclaration[]) {
    for (const { style, name, value, priority } of declarations) {
      const fixed = value.replace(
        /(\d*\.?\d+)(?:[sld]?v[hb]\b|%)/gi,
        (_: string, amount: string) => `${(Number(amount) * viewport) / 100}px`,
      );
      style.setProperty(name, fixed, priority);
    }
    const height = measure();
    for (const { style, name, value, priority } of declarations) style.setProperty(name, value, priority);
    return height;
  }

  /** Every style that depends on the viewport's height: vh units anywhere, and percentage heights on <html>. */
  function viewportDeclarations() {
    const root = document.documentElement;
    const found: ViewportDeclaration[] = [];
    const collect = (style: CSSStyleDeclaration, isRoot: boolean) => {
      for (const name of style) {
        const value = style.getPropertyValue(name);
        const usesUnits = /\d[sld]?v[hb]\b/i.test(value);
        const isRootPercentage = isRoot && ['height', 'min-height'].includes(name) && value.endsWith('%');
        if (usesUnits || isRootPercentage)
          found.push({ style, name, value, priority: style.getPropertyPriority(name) });
      }
    };
    const visit = (rules: CSSRuleList) => {
      for (const rule of rules) {
        const { style, selectorText, cssRules } = rule as RuleParts;
        if (style) collect(style, !!selectorText && root.matches(selectorText));
        if (cssRules) visit(cssRules);
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        visit(sheet.cssRules);
      } catch {
        // A stylesheet from another site can't be read.
      }
    }
    collect(root.style, true);
    for (const node of document.querySelectorAll<HTMLElement>('body, body [style]'))
      collect(node.style, false);
    return found;
  }

  // Watches the content itself as well as the body's size: a 100vh body keeps its size when its content grows, and
  // the browser doesn't report sizes in an off-screen frame.
  const mutations = new MutationObserver(() => fit());

  // ⌘↵ inside the frame has to submit the page, which can't see the frame's key presses.
  addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      send('submit', { shift: event.shiftKey, meta: event.metaKey, ctrl: event.ctrlKey });
    }
  });
  addEventListener('DOMContentLoaded', () => {
    if (readonly) {
      for (const node of document.querySelectorAll<HTMLElement>(
        'input,textarea,select,button,[contenteditable]',
      )) {
        if ('disabled' in node) node.disabled = true;
        else node.contentEditable = 'false';
      }
    }
    mutations.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
    new ResizeObserver(() => fit()).observe(document.body);
    addEventListener('load', () => fit(), true); // capturing, to hear each image load too
    fit();
  });
}
