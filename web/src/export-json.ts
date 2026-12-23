import type { CanvasResponse } from '../../core/types.ts';

const toText = (payload: CanvasResponse | null) => JSON.stringify(payload, null, 2);

export async function copyJSON(payload: CanvasResponse | null) {
  const text = toText(payload);
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  // The clipboard API needs HTTPS or localhost, so a plain-HTTP address gets the old way.
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  document.execCommand('copy');
  textarea.remove();
}

export function downloadJSON(payload: CanvasResponse) {
  const file = new Blob([`${toText(payload)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${payload.canvas_id}.response.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
