// A question answered by the author's own HTML. It runs in a sandboxed frame with no access to this page; the two
// talk only through messages. bridge.ts is the frame's side of that conversation, this file is the page's.
import { accentTokens } from '../../web/src/accent.ts';
import { el } from '../../web/src/dom.ts';
import { setAnswer } from '../../core/answers.ts';
import { blockSection, reviewHint } from '../../web/src/answer-ui.ts';
import type { JSONValue } from '../../core/types.ts';
import type { ViewContext } from '../../web/src/types.ts';
import { bridge } from './bridge.ts';
import type { HtmlAnswer, HtmlBlock } from './schema.ts';

interface ResizeMessage {
  kind: 'resize';
  height: number;
}

interface ValueMessage {
  kind: 'value';
  value: JSONValue;
  meta?: JSONValue;
}

/** The modifier keys held when the widget saw ⌘↵. */
interface SubmitMessage {
  kind: 'submit';
  meta?: boolean;
  ctrl?: boolean;
  shift?: boolean;
}

/** What the frame posts. The widget's own code can post anything, so every field is checked before it is used. */
type FrameMessage = { qsheet: string } & (ResizeMessage | ValueMessage | SubmitMessage);

const MAX_PAYLOAD_BYTES = 65536;
const MIN_HEIGHT = 80;
const MAX_HEIGHT = 4000;

export function mount(block: HtmlBlock, answer: HtmlAnswer, ctx: ViewContext): HTMLElement {
  const section = blockSection(block, 'html-block', { wide: true });
  if (block.label) section.append(el('h2', 'section-title', block.label));

  // The frame's origin is opaque, so messages can't be checked by origin. They carry this secret instead.
  const channel = crypto.randomUUID();
  const frame = el('iframe', 'html-widget-frame');
  frame.title = block.label || block.id;
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.width = '100%';
  const startHeight = block.height || 180;
  frame.style.height = startHeight + 'px';
  frame.srcdoc = frameSource(block, answer, ctx, { channel, startHeight });
  section.append(frame);

  let wasInPage = false;
  window.addEventListener('message', onMessage);
  const syncReview = reviewHint(section, answer);
  return section;

  function onMessage(event: MessageEvent) {
    // Views have no unmount, so the listener removes itself once the page has replaced this block. Messages from
    // other widgets can arrive before this block is first added, which isn't a reason to stop listening.
    if (!frame.isConnected) {
      if (wasInPage) window.removeEventListener('message', onMessage);
      return;
    }
    wasInPage = true;
    const message: FrameMessage | null = event.data;
    if (event.source !== frame.contentWindow || message?.qsheet !== channel) return;
    if (message.kind === 'resize' && Number.isFinite(message.height)) {
      frame.style.height = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, message.height)) + 'px';
      return;
    }
    if (ctx.readonly) return;
    if (message.kind === 'submit') forwardSubmit(message);
    if (message.kind === 'value') recordValue(message);
  }

  function recordValue({ value, meta }: ValueMessage) {
    try {
      // The bridge checks this too, but the widget can post messages without it.
      if (new TextEncoder().encode(JSON.stringify({ value, meta })).length > MAX_PAYLOAD_BYTES)
        throw new Error('qsheet payload exceeds 64 KB');
      setAnswer(answer, value, block.default);
      if (meta !== undefined) answer.meta = meta;
      answer.needs_review = false;
      syncReview();
      ctx.changed();
    } catch (error) {
      console.error(error);
    }
  }
}

/** Repeats the frame's ⌘↵ on the page, where the submit shortcut is handled. */
function forwardSubmit({ meta, ctrl, shift }: SubmitMessage) {
  window.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Enter',
      metaKey: !!meta,
      ctrlKey: !!ctrl,
      shiftKey: !!shift,
      bubbles: true,
      cancelable: true,
    }),
  );
}

/** The frame's whole document: base styles, the bridge, then the author's HTML. */
function frameSource(
  block: HtmlBlock,
  answer: HtmlAnswer,
  ctx: ViewContext,
  { channel, startHeight }: { channel: string; startHeight: number },
): string {
  const nonce = ctx.boot?.cspNonce;
  const nonceAttribute = nonce ? ` nonce="${nonce}"` : '';
  const accent = accentTokens(ctx.boot?.accent)?.light.accent || '#37706a';
  const styles =
    'body{margin:16px;font:14px/1.5 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;color:#17202a}' +
    `input{accent-color:${accent}}button,input,textarea,select{font:inherit}` +
    `:focus-visible{outline:2px solid ${accent};outline-offset:1px}`;
  // An answer may contain "</script>", which would end the script early.
  const initial = JSON.stringify(answer.value ?? block.default ?? null).replace(/</g, '\\u003c');
  const settings = [initial, JSON.stringify(channel), !!ctx.readonly, startHeight].join(',');
  const script = `(${bridge.toString()})(${settings})`;
  const body = (block.body || '').replace(/<script\b/gi, `<script${nonceAttribute}`);
  return (
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    `<style>${styles}</style><script${nonceAttribute}>${script}</script>${body}`
  );
}
