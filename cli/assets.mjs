// Local images in a canvas: finding them, copying them next to it, and pointing the document at the copies.
import fs from 'node:fs';
import path from 'node:path';
import { schemas } from '../blocks/schemas.mjs';
import { atomicWrite, jailedPath } from './files.mjs';
import { hash } from './signature.mjs';

const MARKDOWN_IMAGES = /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g;
const MARKDOWN_IMAGE_STARTS = /(!\[[^\]]*\]\(\s*)(?:<([^>]+)>|([^\s)]+))/g;

const isRemote = (src) => /^(?:https?:|data:|blob:)/i.test(src);
const blockImages = (document) => document.blocks.flatMap((block) => schemas[block.type].imageRefs(block));

function localImages(document) {
  const inProse = document.prose.flatMap((segment) =>
    [...segment.markdown.matchAll(MARKDOWN_IMAGES)].map((match) => match[1] || match[2]),
  );
  const inBlocks = blockImages(document).map((image) => image.get());
  return [...new Set([...inProse, ...inBlocks])].filter((src) => !isRemote(src));
}

/** Where relative image paths start from. */
function resolveAssetRoot({ assetRoot, sourcePath, file }) {
  const source = sourcePath || file || path.join(process.cwd(), 'input.md');
  return fs.realpathSync(path.resolve(assetRoot || path.dirname(source)));
}

/** The real file behind an image path. A 403 passes through, so an escape isn't reported as a missing file. */
function locateImage(root, src, copy) {
  try {
    // A copied image may come from anywhere the author can read. One served in place has to stay in the root.
    const file = copy ? fs.realpathSync(path.resolve(root, decodeURIComponent(src))) : jailedPath(root, src);
    if (!fs.statSync(file).isFile()) throw new Error('not a file');
    return file;
  } catch (error) {
    if (error.statusCode === 403) throw error;
    throw new Error(`Missing local image "${src}". Fix the path or provide --asset-root.`, { cause: error });
  }
}

function readImage(root, src, copy) {
  const file = locateImage(root, src, copy);
  return { src, file, bytes: fs.readFileSync(file) };
}

function copyImage(assetsDir, { file, bytes }) {
  const name = `${hash(bytes).slice(0, 12)}-${path.basename(file).replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
  const target = path.join(assetsDir, name);
  if (!fs.existsSync(target)) atomicWrite(target, bytes);
  return name;
}

/**
 * Make a document's local images servable. Returns `map`, from each path as written to its URL, with the
 * settings the canvas has to remember for its next revision.
 */
export function publishImages({ id, canvasDir, document, options }) {
  const assetRoot = resolveAssetRoot(options);
  const copyAssets = options.copyAssets !== false && !options.noCopyAssets;
  // Validate every file before copying; a failed publish cannot create a partial revision.
  const images = localImages(document).map((src) => readImage(assetRoot, src, copyAssets));
  const map = {};
  for (const image of images) {
    map[image.src] = copyAssets
      ? `/c/${id}/assets/${copyImage(path.join(canvasDir, 'assets'), image)}`
      : `/c/${id}/files/${image.src.split('/').map(encodeURIComponent).join('/')}`;
  }
  return { map, assetRoot, copyAssets };
}

/** A copy of the document with its images pointing at the URLs in `map`. */
export function withImageURLs(document, map) {
  const copy = structuredClone(document);
  copy.prose = copy.segments.filter((segment) => segment.type === 'prose');
  for (const segment of copy.prose) {
    segment.markdown = segment.markdown.replace(MARKDOWN_IMAGE_STARTS, (whole, start, bracketed, bare) => {
      const url = map[bracketed || bare];
      return url ? `${start}<${url}>` : whole;
    });
  }
  for (const image of blockImages(copy)) image.set(map[image.get()] || image.get());
  return copy;
}
