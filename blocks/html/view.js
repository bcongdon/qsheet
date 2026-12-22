import { accentTokens } from '../../web/src/accent.js';
import { el } from '../../web/src/dom.js';
import { setAnswer } from '../../core/answers.mjs';
import { reviewHint } from '../../web/src/answer-ui.js';
// Runs inside the opaque sandbox origin; kept self-contained for srcdoc.
function bridge(initial, channel, readonly) {
  const valid = (value) => {
    if (value === null || ['string', 'boolean'].includes(typeof value)) return;
    if (typeof value === 'number' && Number.isFinite(value)) return;
    if (
      typeof value !== 'object' ||
      ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(value))
    )
      throw new TypeError('qsheet values must be JSON-serializable');
    for (const v of Object.values(value)) valid(v);
  };
  const send = (kind, data) => parent.postMessage({ qsheet: channel, kind, ...data }, '*');
  window.qsheet = window.galley = Object.freeze({
    // galley: this project's earlier name, still used by older widgets
    initialValue: initial,
    setValue(value, meta) {
      if (readonly) return;
      // JSON.stringify detects cycles. The walk rejects values JSON would silently discard.
      const json = JSON.stringify({ value, ...(meta === undefined ? {} : { meta }) });
      valid(value);
      if (meta !== undefined) valid(meta);
      if (new TextEncoder().encode(json).length > 65536) throw new RangeError('qsheet payload exceeds 64 KB');
      send('value', JSON.parse(json));
    },
    resize(height) {
      send('resize', { height: height || fitted() });
    },
  });
  // The frame has to hold the body, the body's margins and the frame's own 1px borders. A body sized to the
  // viewport (100vh) grows with the frame, so once that is seen its margins are left out and it settles.
  let last,
    tracksViewport = false;
  function fitted() {
    const body = document.body;
    if (!body) return 160;
    const style = getComputedStyle(body),
      now = { body: body.scrollHeight, width: innerWidth, height: innerHeight };
    if (
      last &&
      now.width === last.width &&
      now.height !== last.height &&
      Math.abs(now.body - last.body - (now.height - last.height)) < 1
    )
      tracksViewport = true;
    last = now;
    return now.body + 2 + (tracksViewport ? 0 : parseFloat(style.marginTop) + parseFloat(style.marginBottom));
  }
  addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      send('submit', { shift: event.shiftKey, meta: event.metaKey, ctrl: event.ctrlKey });
    }
  });
  addEventListener('DOMContentLoaded', () => {
    if (readonly)
      document.querySelectorAll('input,textarea,select,button,[contenteditable]').forEach((n) => {
        if ('disabled' in n) n.disabled = true;
        else n.contentEditable = 'false';
      });
    new ResizeObserver(() => window.qsheet.resize()).observe(document.body);
    window.qsheet.resize();
  });
}
export function mount(block, answer, ctx) {
  const section = el('section', 'section html-block');
  section.dataset.blockId = block.id;
  if (block.label) section.append(el('h2', 'section-title', block.label));
  const frame = el('iframe', 'html-widget-frame');
  frame.title = block.label || block.id;
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.width = '100%';
  frame.style.height = (block.height || 180) + 'px';
  const channel = crypto.randomUUID(),
    nonce = ctx.boot?.cspNonce,
    initial = JSON.stringify(answer.value ?? block.default ?? null).replace(/</g, '\\u003c');
  const nonceAttr = nonce ? ` nonce="${nonce}"` : '';
  const source = (block.body || '').replace(/<script\b/gi, nonce ? `<script nonce="${nonce}"` : '<script');
  const accent = accentTokens(ctx.boot?.accent)?.light.accent || '#0f766e';
  frame.srcdoc =
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:16px;font:14px/1.5 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;color:#17202a}input{accent-color:${accent}}button,input,textarea,select{font:inherit}:focus-visible{outline:2px solid ${accent};outline-offset:1px}</style><script${nonceAttr}>(${bridge.toString()})(${initial},${JSON.stringify(channel)},${!!ctx.readonly})<` +
    `/script>${source}`;
  const onMessage = (event) => {
    if (!frame.isConnected) {
      window.removeEventListener('message', onMessage);
      return;
    }
    if (event.source !== frame.contentWindow || event.data?.qsheet !== channel) return;
    if (event.data.kind === 'submit' && !ctx.readonly) {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          metaKey: !!event.data.meta,
          ctrlKey: !!event.data.ctrl,
          shiftKey: !!event.data.shift,
          bubbles: true,
          cancelable: true,
        }),
      );
      return;
    }
    if (event.data.kind === 'resize' && Number.isFinite(event.data.height))
      frame.style.height = Math.max(80, Math.min(4000, event.data.height)) + 'px';
    else if (event.data.kind === 'value' && !ctx.readonly) {
      const data = event.data;
      try {
        if (new TextEncoder().encode(JSON.stringify({ value: data.value, meta: data.meta })).length > 65536)
          throw new Error('qsheet payload exceeds 64 KB');
        setAnswer(answer, data.value, block.default);
        if (data.meta !== undefined) answer.meta = data.meta;
        ctx.changed();
      } catch (error) {
        console.error(error);
      }
    }
  };
  window.addEventListener('message', onMessage);
  section.append(frame);
  reviewHint(section, answer);
  return section;
}
