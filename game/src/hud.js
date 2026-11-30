// Everything the player reads: shard count, hearts, the gravity arrow, the hotbar, the compass to the
// nearest shard, the crosshair and the four screens (title, pause, win, lose). Built once in DOM, then
// only the values that change are touched each frame. v2 shows the saved best time on the title screen
// and reports a new record on the win screen. v3 adds the storm clock at top centre (red and pulsing
// under 1:00), cuts the title copy to one line per idea, and only shows BEST once a record exists.
import { BLOCK, HOTBAR } from './blocks.js';

// 3:42 from 222000 ms — the same shape the run timer uses, for the saved best on the title and win screens.
function formatBest(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class Hud {
  constructor(root, screen, actions = {}) {
    this.root = root;
    this.screen = screen;
    this.actions = actions;
    this.cache = {};
    this.toastTimer = 0;
    this.buildHud();
    this.buildHotbar();
  }

  buildHud() {
    this.root.innerHTML = `
      <div id="shardPanel" class="card">
        <div class="label">Sky-shards</div>
        <div id="shardCount">0 <span style="color:#7f8fb0">/ 6</span></div>
        <div id="pips"></div>
      </div>
      <div id="stormPanel" class="card">
        <div id="stormIcon"></div>
        <div>
          <div class="label">Storm</div>
          <div id="stormClock">5:00</div>
        </div>
      </div>
      <div id="livesPanel" class="card">
        <div class="label">Lives</div>
        <div id="hearts"></div>
        <div id="livesNote">stay off the void</div>
      </div>
      <div id="gravityPanel" class="card">
        <div id="gravArrow">▼</div>
        <div>
          <div class="label">Gravity</div>
          <div id="gravWord">DOWN</div>
        </div>
      </div>
      <div id="compass" class="card">
        <div id="compassArrow"></div>
        <div id="compassText">nearest shard <span>—</span></div>
      </div>
      <div id="hotbar"></div>
      <div id="hint">LMB mine · RMB place · G flip gravity · Esc pause</div>
      <div id="targetLabel"></div>
      <div id="crosshair"></div>
      <div id="toast"></div>
    `;
    this.el = {
      shardCount: this.root.querySelector('#shardCount'),
      pips: this.root.querySelector('#pips'),
      hearts: this.root.querySelector('#hearts'),
      gravPanel: this.root.querySelector('#gravityPanel'),
      gravArrow: this.root.querySelector('#gravArrow'),
      gravWord: this.root.querySelector('#gravWord'),
      compassArrow: this.root.querySelector('#compassArrow'),
      compassText: this.root.querySelector('#compassText'),
      stormPanel: this.root.querySelector('#stormPanel'),
      stormClock: this.root.querySelector('#stormClock'),
      hotbar: this.root.querySelector('#hotbar'),
      hint: this.root.querySelector('#hint'),
      target: this.root.querySelector('#targetLabel'),
      crosshair: this.root.querySelector('#crosshair'),
      toast: this.root.querySelector('#toast'),
    };

    let pips = '';
    for (let i = 0; i < 6; i++) pips += '<div class="pip"></div>';
    this.el.pips.innerHTML = pips;
    this.pipEls = [...this.el.pips.children];

    this.el.hearts.innerHTML = '<span class="heart">&#9829;</span>'.repeat(3);
    this.heartEls = [...this.el.hearts.children];

    // a style rule the target label needs but the page does not carry
    const style = document.createElement('style');
    style.textContent = `
      #targetLabel{position:absolute;left:50%;top:calc(50% + 20px);transform:translateX(-50%);
        font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:#ffe9b0;opacity:0;transition:opacity .12s;
        background:rgba(6,10,20,.72);border:1px solid rgba(255,233,176,.25);border-radius:6px;
        padding:3px 9px;white-space:nowrap}
      #targetLabel.on{opacity:1}
      #hint{transition:opacity .6s}
    `;
    document.head.appendChild(style);
  }

  buildHotbar() {
    this.el.hotbar.innerHTML = HOTBAR.map((id, i) => {
      const b = BLOCK(id);
      return `<div class="slot" data-slot="${i}">
        <div class="key">${i + 1}</div>
        <div class="swatch" style="background:linear-gradient(180deg,${b.topHex},${b.sideHex})"></div>
        <div class="nm">${b.name}</div>
        <div class="ct">0</div>
      </div>`;
    }).join('');
    this.slotEls = [...this.el.hotbar.children];
    this.slotCounts = this.slotEls.map((s) => s.querySelector('.ct'));
  }

  setVisible(on) {
    this.root.classList.toggle('hidden', !on);
  }

  setGravity(dir) {
    const up = dir > 0;
    if (this.cache.grav === up) return;
    this.cache.grav = up;
    this.el.gravArrow.textContent = up ? '▲' : '▼';
    this.el.gravWord.textContent = up ? 'UP' : 'DOWN';
    this.el.gravPanel.classList.toggle('up', up);
  }

  setShards(count, need) {
    if (this.cache.shards !== count) {
      this.cache.shards = count;
      this.el.shardCount.innerHTML = `${count} <span style="color:#7f8fb0">/ ${need}</span>`;
      this.pipEls.forEach((p, i) => p.classList.toggle('on', i < count));
    }
  }

  setLives(lives, max) {
    if (this.cache.lives === lives) return;
    this.cache.lives = lives;
    this.heartEls.forEach((h, i) => {
      h.classList.toggle('off', i >= lives);
    });
    this.el.hearts.style.display = 'block';
    this.el.hearts.dataset.max = String(max);
  }

  setSelected(sel) {
    if (this.cache.sel === sel) return;
    this.cache.sel = sel;
    this.slotEls.forEach((s, i) => s.classList.toggle('sel', i === sel));
  }

  setInventory(inv) {
    HOTBAR.forEach((id, i) => {
      const n = String(inv[id] | 0);
      if (this.cache['inv' + id] !== n) {
        this.cache['inv' + id] = n;
        this.slotCounts[i].textContent = n;
        this.slotCounts[i].style.color = n === '0' ? '#8d7f9a' : '#fff';
      }
    });
  }

  // The storm's clock. `seconds` counts down; once under 1:00 the panel turns red and pulses.
  setStorm(seconds, warn = false) {
    const s = Math.max(0, Math.ceil(seconds));
    if (this.cache.storm !== s) {
      this.cache.storm = s;
      this.el.stormClock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    if (this.cache.stormWarn !== warn) {
      this.cache.stormWarn = warn;
      this.el.stormPanel.classList.toggle('warn', warn);
    }
  }

  setCompass(text, angle) {
    const sig = text + '|' + Math.round(angle * 20);
    if (this.cache.compass === sig) return;
    this.cache.compass = sig;
    this.el.compassText.innerHTML = text;
    this.el.compassArrow.style.transform = `rotate(${angle}rad)`;
  }

  setTarget(name) {
    if (this.cache.target === name) return;
    this.cache.target = name;
    this.el.target.textContent = name;
    this.el.target.classList.toggle('on', !!name);
  }

  setCrosshairHot(on) {
    this.el.crosshair.classList.toggle('hot', on);
  }

  hideHint() {
    if (this.cache.hintGone) return;
    this.cache.hintGone = true;
    this.el.hint.style.opacity = '0';
  }

  clearToast() {
    clearTimeout(this.toastTimer);
    this.el.toast.classList.remove('on');
  }

  toast(text, ms = 1900) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('on'), ms);
  }

  flash() {
    const f = document.getElementById('flash');
    if (!f) return;
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 60);
  }

  // ---- screens -----------------------------------------------------------------------------------
  hideScreen() {
    this.screen.classList.add('hidden');
    this.screen.innerHTML = '';
  }

  showTitle(data = {}) {
    const best = data.best | 0;
    const bestText = best > 0 ? formatBest(best) : '';
    this.screen.classList.remove('hidden');
    this.screen.innerHTML = `
      <div class="screen-inner">
        <div class="kicker">Fall up · build the bridge home</div>
        <h1>UPFALL ISLES</h1>
        <p class="lede">Two islands face each other across a sky gap. The storm is coming. Six shards push it back.</p>
        ${bestText ? `<div class="best">BEST ${bestText} — beat it</div>` : ''}
        <div class="controls-line">
          <span><b>WASD</b> walk</span>
          <span><b>Mouse</b> look</span>
          <span><b>LMB</b> mine</span>
          <span><b>RMB</b> place</span>
          <span><b>G</b> flip</span>
        </div>
        <button class="cta" id="playBtn">CLICK TO PLAY</button>
        <div class="foot">6 shards · 5:00 on the clock · 3 lives</div>
      </div>`;
    this.screen.querySelector('#playBtn').addEventListener('click', () => this.actions.onPlay?.());
    this.screen.querySelector('#playBtn').addEventListener('mouseenter', () => this.actions.onHover?.());
  }

  showPause() {
    this.screen.classList.remove('hidden');
    this.screen.innerHTML = `
      <div class="screen-inner">
        <div class="kicker">Gravity waits for no one, but it will wait for you</div>
        <div class="pause-title">PAUSED</div>
        <p class="lede">The isles are holding still. Resume to take the pointer back, or start the run over.</p>
        <button class="cta" id="resumeBtn" style="margin-top:24px">RESUME</button>
        <div class="foot">Esc or P toggles pause · R restarts</div>
      </div>`;
    this.screen.querySelector('#resumeBtn').addEventListener('click', () => this.actions.onResume?.());
  }

  showWin(data) {
    this.screen.classList.remove('hidden');
    this.screen.innerHTML = `
      <div class="screen-inner">
        <div class="kicker">The beacon is lit</div>
        <div class="end-title win">UPFALL COMPLETE</div>
        <p class="lede">All six sky-shards are home. The two isles hold their places and the crew can climb down for good.</p>
        <div class="stats">
          <div>Sky-shards <b>${data.shards} / 6</b></div>
          <div>Lives left <b>${data.lives}</b></div>
          <div>Run time <b>${data.time}</b></div>
          <div>${data.isBest ? '<b>NEW BEST!</b>' : `Best <b>${data.best ? formatBest(data.best) : '—'}</b>`}</div>
        </div>
        <button class="cta" id="restartBtn" style="margin-top:26px">RESTART (R)</button>
        <div class="foot">Press R to run it again</div>
      </div>`;
    this.screen.querySelector('#restartBtn').addEventListener('click', () => this.actions.onRestart?.());
  }

  showLose(data) {
    this.screen.classList.remove('hidden');
    this.screen.innerHTML = `
      <div class="screen-inner">
        <div class="kicker">Out of lives</div>
        <div class="end-title lose">THE ISLES LET GO</div>
        <p class="lede">Three lives lost — to the void or to the storm — and the isles are done with you. The beacon stays dark, but the sky gap is patient.</p>
        <div class="stats">
          <div>Sky-shards <b>${data.shards} / 6</b></div>
          <div>Lives left <b>0</b></div>
          <div>Run time <b>${data.time}</b></div>
        </div>
        <button class="cta" id="restartBtn" style="margin-top:26px">RESTART (R)</button>
        <div class="foot">Press R to try the gap again</div>
      </div>`;
    this.screen.querySelector('#restartBtn').addEventListener('click', () => this.actions.onRestart?.());
  }
}
