// Blind galleries show variants in a shuffled order as Option A, B, C. The shuffle is seeded by the canvas, revision
// and block, so a reload, or another browser, shows the same order.

import type { CanvasBoot } from '../../core/types.ts';
import type { GalleryBlock } from './schema.ts';

export async function blindOrder(boot: CanvasBoot, block: GalleryBlock): Promise<string[]> {
  const seed = `${boot.meta.id}:${boot.rev || boot.meta.currentRev}:${block.id}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  const random = seededRandom(new DataView(digest).getUint32(0));
  return shuffle(
    block.variants.map((variant) => variant.id),
    random,
  );
}

function shuffle(items: string[], random: () => number) {
  const order = [...items];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// Mulberry32. Changing it would reshuffle canvases people are part-way through.
function seededRandom(state: number) {
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
