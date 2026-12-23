// Local images in a canvas: finding them, copying them next to it, and pointing the document at the copies.
import fs from 'node:fs';
import path from 'node:path';
import { schemas } from '../blocks/schemas.ts';
import { errorField } from '../core/errors.ts';
import type { CanvasDocument, ProseSegment } from '../core/types.ts';
import { atomicWrite, jailedPath } from './files.ts';
import { hash } from './signature.ts';

const MARKDOWN_IMAGES = /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g;
const MARKDOWN_IMAGE_STARTS = /(!\[[^\]]*\]\(\s*)(?:<([^>]+)>|([^\s)]+))/g;

/** Where images come from and whether to copy them. `PublishOptions` in store.ts adds the rest. */
export interface ImageOptions {
  assetRoot?: string;
  sourcePath?: string;
  file?: string;
  copyAssets?: boolean;
  noCopyAssets?: boolean;
}

const isRemote = (src: string) => /^(?:https?:|data:|blob:)/i.test(src);
const blockImages = (document: CanvasDocument) =>
  document.blocks.flatMap((block) => schemas[block.type].imageRefs(block));

function localImages(document: CanvasDocument): string[] {
  const inProse = document.prose.flatMap((segment) =>
    [...segment.markdown.matchAll(MARKDOWN_IMAGES)].map((match) => match[1] || match[2]),
  );
  const inBlocks = blockImages(document).map((image) => image.get());
  return [...new Set([...inProse, ...inBlocks])].filter((src) => !isRemote(src));
}

/** Where relative image paths start from. */
function resolveAssetRoot({ assetRoot, sourcePath, file }: ImageOptions): string {
  const source = sourcePath || file || path.join(process.cwd(), 'input.md');
  return fs.realpathSync(path.resolve(assetRoot || path.dirname(source)));
}

/** The real file behind an image path. A 403 passes through, so an escape isn't reported as a missing file. */
function locateImage(root: string, src: string, copy: boolean): string {
  try {
    // A copied image may come from anywhere the author can read. One served in place has to stay in the root.
    const file = copy ? fs.realpathSync(path.resolve(root, decodeURIComponent(src))) : jailedPath(root, src);
    if (!fs.statSync(file).isFile()) throw new Error('not a file');
    return file;
  } catch (error) {
    if (errorField(error, 'statusCode') === 403) throw error;
    throw new Error(`Missing local image "${src}". Fix the path or provide --asset-root.`, { cause: error });
  }
}

function readImage(root: string, src: string, copy: boolean) {
  const file = locateImage(root, src, copy);
  return { src, file, bytes: fs.readFileSync(file) };
}

function copyImage(assetsDir: string, { file, bytes }: { file: string; bytes: Buffer }): string {
  const name = `${hash(bytes).slice(0, 12)}-${path.basename(file).replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
  const target = path.join(assetsDir, name);
  if (!fs.existsSync(target)) atomicWrite(target, bytes);
  return name;
}

/**
 * Make a document's local images servable. Returns `map`, from each path as written to its URL, with the
 * settings the canvas has to remember for its next revision.
 */
export function publishImages({
  id,
  canvasDir,
  document,
  options,
}: {
  id: string;
  canvasDir: string;
  document: CanvasDocument;
  options: ImageOptions;
}): { map: Record<string, string>; assetRoot: string; copyAssets: boolean } {
  const assetRoot = resolveAssetRoot(options);
  const copyAssets = options.copyAssets !== false && !options.noCopyAssets;
  // Validate every file before copying; a failed publish cannot create a partial revision.
  const images = localImages(document).map((src) => readImage(assetRoot, src, copyAssets));
  const map: Record<string, string> = {};
  for (const image of images) {
    map[image.src] = copyAssets
      ? `/c/${id}/assets/${copyImage(path.join(canvasDir, 'assets'), image)}`
      : `/c/${id}/files/${image.src.split('/').map(encodeURIComponent).join('/')}`;
  }
  return { map, assetRoot, copyAssets };
}

/** A copy of the document with its images pointing at the URLs in `map`. */
export function withImageURLs(document: CanvasDocument, map: Record<string, string>): CanvasDocument {
  const copy = structuredClone(document);
  copy.prose = copy.segments.filter((segment): segment is ProseSegment => segment.type === 'prose');
  for (const segment of copy.prose) {
    segment.markdown = segment.markdown.replace(
      MARKDOWN_IMAGE_STARTS,
      (whole: string, start: string, bracketed: string | undefined, bare: string) => {
        const url = map[bracketed || bare];
        return url ? `${start}<${url}>` : whole;
      },
    );
  }
  for (const image of blockImages(copy)) image.set(map[image.get()] || image.get());
  return copy;
}
