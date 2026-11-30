// The storm: Upfall Isles' one pressure system. A single 5:00 clock runs the whole run down and
// visibly darkens the sky as it goes, so shard one and shard six never feel the same. Collecting a
// sky-shard (or a glowfruit) buys time and re-brightens the sky; at zero the storm strikes, takes one
// life and resets to 2:00 — it can never end the run by itself and can never make the game unwinnable.
//
// stormTick advances the clock and reports the two moments worth staging: the 1:00 warning (a lightning
// flash and thunder) and the strike. pushStormBack buys time, capped at 5:00 so the storm is never
// fully defused. stormStrike spends the hit and restarts the clock. stormSkyFactor is the 0..1 the
// renderer lerps the sky, fog and lights with.
export const STORM_MAX = 300;
export const STORM_STRIKE_RESET = 120;
export const STORM_WARN_AT = 60;
export const SHARD_PUSH_SECONDS = 60;
export const FRUIT_PUSH_SECONDS = 20;

export class Storm {
  constructor() {
    this.max = STORM_MAX;
    this.reset();
  }

  reset() {
    this.time = STORM_MAX;
    this.warned = false;
    this.flash = 0;
    this.surge = 0;
    this.pushes = 0;
    this.strikes = 0;
  }

  // Advance the clock one frame. Returns { type: 'warning' } at 1:00, { type: 'strike' } at 0:00, else null.
  stormTick(dt) {
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.4);
    if (this.surge > 0) this.surge = Math.max(0, this.surge - dt * 1.6);
    if (this.time <= 0) return { type: 'strike' };
    this.time = Math.max(0, this.time - dt);
    if (this.time <= STORM_WARN_AT && !this.warned) {
      this.warned = true;
      return { type: 'warning', left: this.time };
    }
    if (this.time <= 0) return { type: 'strike' };
    return null;
  }

  // A shard (60 s) or a glowfruit (20 s) pushes the storm back. Never past 5:00, so pressure never leaves.
  pushStormBack(seconds) {
    const before = this.time;
    this.time = Math.min(this.max, this.time + seconds);
    this.surge = Math.min(1, this.surge + 0.6);
    this.pushes += 1;
    // once pushed clear of the warning line the warning re-arms for the next descent
    if (this.time > STORM_WARN_AT) this.warned = false;
    return this.time - before;
  }

  // The strike at 0:00: the clock restarts at 2:00, the sky partly clears, the flash fades. Costs a life
  // (the game's caller takes it); the storm itself only ever spends time and one heart.
  stormStrike() {
    const lost = this.time;
    this.time = STORM_STRIKE_RESET;
    this.warned = false;
    this.flash = 1;
    this.strikes += 1;
    return lost;
  }

  // 0 at 5:00 (bright daylight), 1 at 0:00 (darkest storm). Saved inside 5:00 after a hit partly clears.
  stormSkyFactor() {
    const t = 1 - Math.max(0, this.time) / this.max;
    return Math.min(1, Math.pow(t, 1.35));
  }

  get warn() {
    return this.time <= STORM_WARN_AT;
  }

  clock() {
    return formatClock(this.time);
  }
}

// 5:00 / 0:52 — the storm's own clock, shared with the HUD.
export function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
