// The width and height of an image, read from the start of its file. The page reserves the space with them, so
// that text doesn't move when an image arrives.
import fs from 'node:fs';
import path from 'node:path';
import type { CanvasMeta, ImageSize } from '../core/types.ts';
import type { Store } from './store.ts';

const HEADER_BYTES = 64 * 1024;
const known = new Map<string, { mtimeMs: number; size: number; dimensions: ImageSize | null }>();

/** `[width, height]` in pixels, or null when the file doesn't say or can't be read. */
export function imageSize(file: string): ImageSize | null {
  try {
    const { mtimeMs, size } = fs.statSync(file);
    const cached = known.get(file);
    if (cached?.mtimeMs === mtimeMs && cached.size === size) return cached.dimensions;
    const dimensions = measure(readStart(file));
    known.set(file, { mtimeMs, size, dimensions });
    return dimensions;
  } catch {
    return null; // only a hint: the page works without it
  }
}

/** Sizes for the images of one canvas, by the URL the page uses. */
export function imageSizes(
  store: Store,
  { meta, rev }: { meta: CanvasMeta; rev: number },
): Record<string, ImageSize> {
  const sizes: Record<string, ImageSize> = {};
  for (const [source, url] of Object.entries(store.imageURLs(meta.id, rev))) {
    const isCopy = url.startsWith(`/c/${meta.id}/assets/`);
    const file = isCopy
      ? path.join(store.dir(meta.id), 'assets', path.basename(url))
      : path.join(meta.assetRoot, source);
    const dimensions = imageSize(file);
    if (dimensions) sizes[url] = dimensions;
  }
  return sizes;
}

function readStart(file: string): Buffer {
  const handle = fs.openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(HEADER_BYTES);
    return bytes.subarray(0, fs.readSync(handle, bytes, 0, HEADER_BYTES, 0));
  } finally {
    fs.closeSync(handle);
  }
}

function measure(bytes: Buffer): ImageSize | null {
  const text = (start: number, end: number) => bytes.toString('latin1', start, end);
  if (text(1, 4) === 'PNG') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (text(0, 3) === 'GIF') return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)];
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return measureWebP(bytes, text(12, 16));
  if (bytes.readUInt16BE(0) === 0xffd8) return measureJPEG(bytes);
  return null;
}

function measureWebP(bytes: Buffer, format: string): ImageSize | null {
  if (format === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (format === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  if (format !== 'VP8L') return null;
  const bits = bytes.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
}

function measureJPEG(bytes: Buffer): ImageSize | null {
  let offset = 2;
  while (offset < bytes.length) {
    const marker = bytes.readUInt16BE(offset);
    // Exif can say the photo is turned on its side, which would swap the two. Rather no hint than a wrong one.
    if (marker === 0xffe1) return null;
    // The frame headers, without the three markers in that range that are something else.
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker))
      return [bytes.readUInt16BE(offset + 7), bytes.readUInt16BE(offset + 5)];
    offset += 2 + bytes.readUInt16BE(offset + 2);
  }
  return null;
}
