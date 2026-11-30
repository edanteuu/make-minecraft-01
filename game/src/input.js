// Keyboard and mouse. Pointer lock is the game's front door: click to play catches the pointer, Esc
// gives it back and pauses. Movement axes and look deltas live here; discrete actions are handed to
// the game through callbacks so this file never needs to know the rules. v2 rate-limits the wheel, so a
// trackpad's stream of tiny scrolls advances the hotbar one slot instead of eight. v3 adds no key: the
// storm clock is read-only and never takes input away from movement, mining or the flip.
export class Input {
  constructor(canvas, handlers = {}) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.keys = new Set();
    this.lookDx = 0;
    this.lookDy = 0;
    this.moveX = 0;
    this.moveZ = 0;
    this.jumpHeld = false;
    this.sprint = false;
    this.mouseLeft = false;
    this.mouseRight = false;
    this.locked = false;
    this.enabled = false;
    this.lastWheel = 0;

    this.bind();
  }

  bind() {
    const canv = this.canvas;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const code = e.code;
      this.keys.add(code);
      if (code === 'Space' || code === 'Tab') e.preventDefault();
      if (!this.enabled && !['Escape', 'KeyR', 'KeyP'].includes(code)) return;
      if (code === 'KeyG') this.handlers.onFlip?.();
      else if (code === 'Escape' || code === 'KeyP') this.handlers.onPause?.();
      else if (code === 'KeyR') this.handlers.onRestart?.();
      else if (code === 'Space') this.handlers.onJumpPress?.();
      else if (/^Digit[1-8]$/.test(code)) this.handlers.onHotbar?.(Number(code.slice(5)) - 1);
      else if (code === 'KeyQ') this.handlers.onHotbarCycle?.(-1);
      else if (code === 'KeyE') this.handlers.onHotbarCycle?.(1);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => this.keys.clear());

    canv.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      if (e.button === 0) {
        this.mouseLeft = true;
        this.handlers.onMine?.();
      } else if (e.button === 2) {
        this.mouseRight = true;
        this.handlers.onPlace?.();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseLeft = false;
      if (e.button === 2) this.mouseRight = false;
    });

    canv.addEventListener('contextmenu', (e) => e.preventDefault());

    canv.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      const now = performance.now();
      if (now - this.lastWheel < 90) return;
      this.lastWheel = now;
      this.handlers.onHotbarCycle?.(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.lookDx += e.movementX || 0;
      this.lookDy += e.movementY || 0;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canv;
      this.handlers.onLockChange?.(this.locked);
    });

    // a click anywhere on the page while locked must not open menus
    document.addEventListener('mousedown', (e) => {
      if (this.locked) e.preventDefault();
    });
  }

  requestLock() {
    const p = this.canvas.requestPointerLock?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // Called once a frame: fold held keys into movement axes.
  sample() {
    const k = this.keys;
    let x = 0;
    let z = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) z += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) z -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
    this.moveX = x;
    this.moveZ = z;
    this.jumpHeld = k.has('Space');
    this.sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    return this;
  }
}
