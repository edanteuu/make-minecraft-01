// Every sound in Upfall Isles is made here with WebAudio: no audio files, no samples, just oscillators
// and shaped noise. Break and place give a soft wooden thock, shards chime, the flip whooshes, the void
// stings low, the beacon answers with a rising jingle and the last life gets a short, sour fall.
// v2 adds best(): a small four-note flourish for a run that beats the record in localStorage.
// v3 adds the storm's voice: thunder() for the 1:00 warning and the strike, and fruit() — a soft, lower
// chime than a shard, so the two kinds of storm fuel never sound alike.
export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  tone(opts) {
    if (!this.ctx || this.muted) return;
    const { freq = 440, dur = 0.2, type = 'sine', gain = 0.2, slide = 0, delay = 0, attack = 0.008 } = opts;
    const t0 = this.now + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(24, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  noise(opts) {
    if (!this.ctx || this.muted) return;
    const { dur = 0.2, gain = 0.2, freq = 1200, q = 1, type = 'bandpass', slide = 0, delay = 0 } = opts;
    const t0 = this.now + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 2.2);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t0);
    if (slide) filter.frequency.exponentialRampToValueAtTime(Math.max(60, freq + slide), t0 + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  breakBlock() {
    this.noise({ dur: 0.16, gain: 0.22, freq: 900, q: 1.2, slide: -500 });
    this.tone({ freq: 190, dur: 0.12, type: 'triangle', gain: 0.16, slide: -90 });
  }

  placeBlock() {
    this.noise({ dur: 0.09, gain: 0.16, freq: 1500, q: 1.4, slide: -700 });
    this.tone({ freq: 320, dur: 0.09, type: 'triangle', gain: 0.12, slide: -120 });
  }

  deny() {
    this.tone({ freq: 150, dur: 0.12, type: 'square', gain: 0.05, slide: -40 });
  }

  shard() {
    const notes = [784, 988, 1319, 1568];
    notes.forEach((f, i) => this.tone({ freq: f, dur: 0.5, type: 'sine', gain: 0.13, delay: i * 0.07 }));
    this.tone({ freq: 392, dur: 0.7, type: 'triangle', gain: 0.07, delay: 0.02 });
  }

  flip() {
    this.noise({ dur: 0.55, gain: 0.2, freq: 380, q: 0.9, slide: 1500 });
    this.tone({ freq: 120, dur: 0.5, type: 'sine', gain: 0.16, slide: 320 });
    this.tone({ freq: 640, dur: 0.35, type: 'sine', gain: 0.05, slide: -260, delay: 0.12 });
  }

  land() {
    this.noise({ dur: 0.1, gain: 0.1, freq: 260, q: 0.8 });
  }

  jump() {
    this.tone({ freq: 420, dur: 0.09, type: 'sine', gain: 0.05, slide: 120 });
  }

  fall() {
    this.tone({ freq: 300, dur: 0.9, type: 'sawtooth', gain: 0.13, slide: -260 });
    this.tone({ freq: 210, dur: 0.8, type: 'triangle', gain: 0.1, slide: -180, delay: 0.08 });
    this.noise({ dur: 0.7, gain: 0.14, freq: 700, q: 0.6, slide: -600 });
  }

  win() {
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((f, i) => this.tone({ freq: f, dur: 0.9, type: 'sine', gain: 0.13, delay: i * 0.11 }));
    notes.forEach((f, i) => this.tone({ freq: f * 2, dur: 0.6, type: 'triangle', gain: 0.04, delay: i * 0.11 }));
    this.tone({ freq: 262, dur: 1.8, type: 'triangle', gain: 0.08, delay: 0.1 });
  }

  // A record run: two bright rising pairs over the win chord, kept short so it never steps on win().
  best() {
    const notes = [1047, 1319, 1568, 2093];
    notes.forEach((f, i) => this.tone({ freq: f, dur: 0.42, type: 'triangle', gain: 0.1, delay: 0.18 + i * 0.09 }));
    this.tone({ freq: 523, dur: 0.9, type: 'sine', gain: 0.06, delay: 0.22 });
  }

  // Glowfruit: a soft amber two-note, lower than shard() so fuel and shard never sound alike.
  fruit() {
    this.tone({ freq: 523, dur: 0.28, type: 'sine', gain: 0.11 });
    this.tone({ freq: 659, dur: 0.34, type: 'sine', gain: 0.09, delay: 0.08 });
    this.tone({ freq: 330, dur: 0.4, type: 'triangle', gain: 0.05, delay: 0.04 });
  }

  // The storm: a crack, then a long low rumble. Used at the 1:00 warning and when the clock hits 0:00.
  thunder() {
    this.noise({ dur: 0.28, gain: 0.3, freq: 1500, q: 0.7, slide: -1100 });
    this.noise({ dur: 1.5, gain: 0.2, freq: 260, q: 0.5, slide: -160, delay: 0.05 });
    this.tone({ freq: 72, dur: 1.4, type: 'sine', gain: 0.16, slide: -30, delay: 0.04 });
  }

  lose() {
    this.tone({ freq: 196, dur: 1.2, type: 'sawtooth', gain: 0.1, slide: -120 });
    this.tone({ freq: 147, dur: 1.5, type: 'triangle', gain: 0.11, slide: -80, delay: 0.14 });
    this.noise({ dur: 1.1, gain: 0.08, freq: 500, q: 0.5, slide: -380 });
  }

  ui() {
    this.tone({ freq: 660, dur: 0.08, type: 'sine', gain: 0.06 });
  }
}
