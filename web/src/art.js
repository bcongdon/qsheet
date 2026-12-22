import { assetURL } from './asset-url.js';
import { el } from './dom.js';

// The quail. build.mjs copies web/src/art/ to dist/art/, so changing a drawing is replacing a file, at twice
// the size it is shown; keep the size here in step so the page doesn't jump when the image arrives. All of it is decoration, so it has no alt text.
const ART = {
  icon: { file: 'icon-small.webp', width: 24, height: 24 },
  asleep: { file: 'quail-asleep.webp', width: 160, height: 122 },
  submitted: { file: 'quail-wing-up.webp', width: 52, height: 72 },
  sorry: { file: 'quail-sorry.webp', width: 120, height: 87 },
};

export function art(name) {
  const { file, width, height } = ART[name];
  const image = el('img', `art art-${name}`);
  image.alt = '';
  image.width = width;
  image.height = height;
  image.src = assetURL(`art/${file}`);
  return image;
}
