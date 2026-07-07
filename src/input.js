// Keyboard + mouse state. Mouse-look deltas only accumulate while pointer lock
// is held; buttons and keys work either way so the game degrades gracefully
// when pointer lock is unavailable.

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.buttons = new Set();
    this._dx = 0;
    this._dy = 0;
    this._wheel = 0;
    // Set by main when pointer lock is unavailable: mouse-look uses raw
    // mousemove deltas instead of requiring the lock.
    this.freeLook = false;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.buttons.clear();
    });

    dom.addEventListener('mousedown', (e) => this.buttons.add(e.button));
    window.addEventListener('mouseup', (e) => this.buttons.delete(e.button));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === this.dom || this.freeLook) {
        this._dx += e.movementX;
        this._dy += e.movementY;
      }
    });
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this._wheel += e.deltaY;
    }, { passive: false });
  }

  isDown(code) {
    return this.keys.has(code);
  }

  isMouse(button) {
    return this.buttons.has(button);
  }

  consumeMouse() {
    const d = { dx: this._dx, dy: this._dy };
    this._dx = 0;
    this._dy = 0;
    return d;
  }

  consumeWheel() {
    const w = this._wheel;
    this._wheel = 0;
    return w;
  }
}
