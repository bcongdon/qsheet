// The code that gives a widget `window.qsheet`. view.js turns this function into text with toString() and runs it
// inside the sandboxed frame, so it must stay self-contained: use nothing from outside it, not even a constant in
// this file, because the build renames or moves those. Repeating the size limit here is deliberate.
/* global parent, window, document, innerWidth, innerHeight, getComputedStyle, ResizeObserver, TextEncoder, addEventListener */

/** `initial` is the answer so far, `channel` the secret that marks this widget's messages. */
export function bridge(initial, channel, readonly) {
  const assertJson = (value) => {
    if (value === null || ['string', 'boolean'].includes(typeof value)) return;
    if (typeof value === 'number' && Number.isFinite(value)) return;
    if (
      typeof value !== 'object' ||
      ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(value))
    )
      throw new TypeError('qsheet values must be JSON-serializable');
    for (const item of Object.values(value)) assertJson(item);
  };
  const send = (kind, data) => parent.postMessage({ qsheet: channel, kind, ...data }, '*');
  // galley: this project's earlier name, still used by older widgets
  window.qsheet = window.galley = Object.freeze({
    initialValue: initial,
    setValue(value, meta) {
      if (readonly) return;
      // JSON.stringify detects cycles. The walk rejects values JSON would silently discard.
      const json = JSON.stringify({ value, ...(meta === undefined ? {} : { meta }) });
      assertJson(value);
      if (meta !== undefined) assertJson(meta);
      if (new TextEncoder().encode(json).length > 65536) throw new RangeError('qsheet payload exceeds 64 KB');
      send('value', JSON.parse(json));
    },
    resize(height) {
      send('resize', { height: height || fitted() });
    },
  });
  // The frame has to hold the body, the body's margins and the frame's own 1px borders. A body sized to the
  // viewport (100vh) grows with the frame, so once that is seen its margins are left out and it settles.
  let last;
  let tracksViewport = false;
  function fitted() {
    const body = document.body;
    if (!body) return 160;
    const now = { body: body.scrollHeight, width: innerWidth, height: innerHeight };
    const onlyHeightChanged = last && now.width === last.width && now.height !== last.height;
    if (onlyHeightChanged && Math.abs(now.body - last.body - (now.height - last.height)) < 1)
      tracksViewport = true;
    last = now;
    const style = getComputedStyle(body);
    const margins = tracksViewport ? 0 : parseFloat(style.marginTop) + parseFloat(style.marginBottom);
    return now.body + 2 + margins;
  }
  // ⌘↵ inside the frame has to submit the page, which can't see the frame's key presses.
  addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      send('submit', { shift: event.shiftKey, meta: event.metaKey, ctrl: event.ctrlKey });
    }
  });
  addEventListener('DOMContentLoaded', () => {
    if (readonly) {
      for (const node of document.querySelectorAll('input,textarea,select,button,[contenteditable]')) {
        if ('disabled' in node) node.disabled = true;
        else node.contentEditable = 'false';
      }
    }
    new ResizeObserver(() => window.qsheet.resize()).observe(document.body);
    window.qsheet.resize();
  });
}
