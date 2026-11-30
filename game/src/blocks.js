// The block palette of Upfall Isles. Nothing here borrows a name, colour scheme or texture from any
// other game: every block is a flat colour with three face shades, lit by the isles' own two lights.
// v2 adds Canopyleaf, a green darker than the moss, for the tree crowns and the low bushes.
// v3 adds no block: glowfruit is a pickup on the existing trees, and the storm re-colours the sky, so
// the palette stays the same 12 kinds the world generator and the hotbar already share.
export const B = {
  AIR: 0,
  MOSS: 1,
  SOIL: 2,
  SLATE: 3,
  CHALK: 4,
  EMBER: 5,
  GLOW: 6,
  SKYGLASS: 7,
  PLANK: 8,
  PAD: 9,
  ASHBRICK: 10,
  ROOT: 11,
  LEAF: 12,
};

function shade(hex, mul) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * mul));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * mul));
  const b = Math.min(255, Math.round((n & 255) * mul));
  return [r / 255, g / 255, b / 255];
}

function make(id, key, name, top, side, bottom, extra = {}) {
  return {
    id, key, name,
    colors: {
      top: shade(top, 1),
      side: shade(side, 1),
      bottom: shade(bottom, 1),
    },
    topHex: top,
    sideHex: side,
    solid: extra.solid !== false,
    mineable: extra.mineable !== false,
    emissive: !!extra.emissive,
    light: extra.light ?? 0,
  };
}

export const BLOCKS = [
  null,
  make(B.MOSS, 'moss', 'Mossloam', '#5fa93a', '#477e2b', '#356022'),
  make(B.SOIL, 'soil', 'Peatsoil', '#8a6340', '#6d4d33', '#553c28'),
  make(B.SLATE, 'slate', 'Blueslate', '#5f769e', '#4a6088', '#3c5175'),
  make(B.CHALK, 'chalk', 'Palewater', '#dfe6ee', '#c2ccd8', '#a3aebc'),
  make(B.EMBER, 'ember', 'Emberore', '#ffa24d', '#f07a35', '#c95a26', { emissive: true, light: 2 }),
  make(B.GLOW, 'glow', 'Glowmoss', '#e4ff8a', '#b9e258', '#8db93f', { emissive: true, light: 3 }),
  make(B.SKYGLASS, 'skyglass', 'Skyglass', '#a8fff2', '#6ff2dc', '#46cbb9', { emissive: true, solid: false, mineable: false, light: 4 }),
  make(B.PLANK, 'plank', 'Driftplank', '#c99a67', '#a97c4e', '#856039'),
  make(B.PAD, 'pad', 'Turnpad', '#c9a6ff', '#a07ae8', '#7d59c4', { emissive: true, light: 1, mineable: false }),
  make(B.ASHBRICK, 'ashbrick', 'Ashbrick', '#9ea3b4', '#82879a', '#686d80'),
  make(B.ROOT, 'root', 'Hangroot', '#6d5238', '#55402b', '#41301f', { mineable: false }),
  make(B.LEAF, 'leaf', 'Canopyleaf', '#3d8a32', '#2f7028', '#22541d'),
];

const byId = new Map();
for (const b of BLOCKS) if (b) byId.set(b.id, b);

export const BLOCK = (id) => byId.get(id) || null;
export const isSolid = (id) => {
  const b = byId.get(id);
  return !!b && b.solid;
};
export const isEmissive = (id) => {
  const b = byId.get(id);
  return !!b && b.emissive;
};
export const isMineable = (id) => {
  const b = byId.get(id);
  return !!b && b.mineable;
};
export const blockName = (id) => byId.get(id)?.name ?? 'nothing';

// The eight blocks a hand can carry. Mined blocks of these kinds stack up in the hotbar.
export const HOTBAR = [B.MOSS, B.SOIL, B.SLATE, B.CHALK, B.PLANK, B.ASHBRICK, B.GLOW, B.EMBER];

// What the camp hands a fresh run: enough to raise a hut and patch a fall.
export const STARTING_KIT = {
  [B.MOSS]: 0,
  [B.SOIL]: 0,
  [B.SLATE]: 0,
  [B.CHALK]: 0,
  [B.PLANK]: 14,
  [B.ASHBRICK]: 10,
  [B.GLOW]: 3,
  [B.EMBER]: 0,
};
