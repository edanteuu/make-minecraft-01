// Tuning for Upfall Isles. One place for the numbers the rest of the game reads, so the world size,
// the scale of gravity and the shape of a run can be changed here alone.
// v3 opens the base sky from v2's dark navy to a bright daylight gradient; the storm in storm.js darkens
// it as the 5:00 clock runs down, so the same sky carries both moods without a second time-of-day system.
export const CONFIG = {
  seed: 20261128,

  world: { x: 80, y: 64, z: 80 },
  chunk: 16,

  // how hard the isles pull, and how high a jump is against that pull
  gravity: 26,
  jump: 8.6,
  terminal: 19,

  walkSpeed: 5.2,
  sprintSpeed: 7.4,
  groundAccel: 46,
  airAccel: 15,
  friction: 14,

  eyeHeight: 1.56,
  bodyHeight: 1.74,
  bodyRadius: 0.34,
  stepHeight: 1.02,

  reach: 6.4,
  mineCooldown: 0.16,
  placeCooldown: 0.18,

  lives: 3,
  shardsNeeded: 6,
  pickupRange: 2.1,

  voidLow: -10,
  voidHigh: 76,

  flipCooldown: 0.55,
  cameraFov: 74,

  // island shapes: the green "over" isle above, the inverted "under" isle below. v2 raises the hills
  // to roughly twice the v1 swing and adds trees, so the green isle reads as country, not a plain.
  lowerRadius: 27.5,
  lowerSurfaceY: 18,
  hillAmp: 9.4,
  hillLift: 1.8,
  treeCount: 13,
  lowerDepth: 21,
  upperRadius: 25.5,
  upperUndersideY: 30,
  upperThickness: 13,

  colors: {
    sky: '#8ec6ff',
    fog: '#c6def2',
    horizon: '#ffd6a3',
    mid: '#c4e2ff',
    star: '#f4fbff',
    stormSky: '#3a2c5c',
    stormFog: '#2a2145',
  },

  // the storm clock: 5:00 at the start, 2:00 after a strike, and the two rewards that buy time
  storm: { seconds: 300, strikeReset: 120, warnAt: 60, shardPush: 60, fruitPush: 20 },
};
