// Keyboard / mouse input with pointer lock, rebindable actions and per-frame edge detection.

const WHEEL = Symbol('wheel');

export const DEFAULT_BINDINGS = {
  forward: ['KeyW'],
  back: ['KeyS'],
  left: ['KeyA'],
  right: ['KeyD'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  crouch: ['KeyC', 'ControlLeft', 'ControlRight'],
  prone: ['KeyZ'],
  reload: ['KeyR'],
  interact: ['KeyF'],
  fireMode: ['KeyB'],
  melee: ['KeyV'],
  grenade: ['KeyG'],
  leanLeft: ['KeyQ'],
  leanRight: ['KeyE'],
  slot1: ['Digit1'],
  slot2: ['Digit2'],
  slot3: ['Digit3'],
  inspect: ['KeyI'],
  map: ['KeyM'],
  scoreboard: ['Tab'],
  gunsmith: ['KeyT'],
  laser: ['KeyL'],
  fire: ['Mouse0'],
  aim: ['Mouse2'],
};

export class Input {
  constructor(element) {
    this.element = element;
    this.bindings = structuredClone(DEFAULT_BINDINGS);
    this.down = new Set();
    this.pressed = new Set();
    this.pressTimes = new Map();
    this.tapDurations = new Map();
    this.released = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.resetSprintTaps();
    this.sprintTap = false;
    this.returnAction = null;
    this.drawReload = null;
    this.inspectWeapon = null;
    this.wasCleared = false;
    this.locked = false;
    this.freeLook = false;
    this.enabled = true;
    this.onLockChange = null;
    // Touch controls use semantic virtual actions and analog axes. Desktop
    // keyboard/mouse bindings stay untouched, and touch mode never needs pointer lock.
    this.touchMode = false;
    this.editing = false; // HUD layout edit mode: gameplay input is completely isolated.
    this.virtualDown = new Set();
    this.virtualPressed = new Set();
    this.virtualReleased = new Set();
    this._move = { x: 0, y: 0 };

    const active = () => this.enabled && !this.editing && this.hasControl && !document.hidden;
    addEventListener('keydown', (e) => {
      // Let the menu own keyboard focus and keep its shortcuts out of the next frame of play.
      if (!active()) return;
      if (this.freeLook && e.code === 'Escape') {
        this.unlock();
        return;
      }
      if (this.freeLook && e.code.startsWith('Arrow')) e.preventDefault();
      // Ctrl is also crouch and left Alt is walk. Keep a bound chord such as
      // Ctrl+S from opening a browser dialog while those controls are held.
      const modifier = (e.ctrlKey && (this.down.has('ControlLeft') || this.down.has('ControlRight')))
        || (e.altKey && this.down.has('AltLeft'));
      if (e.code === 'Tab' || e.code === 'Space' || e.code === 'AltLeft' ||
          (modifier && !e.metaKey && Object.values(this.bindings).some((codes) => codes.includes(e.code)))) {
        e.preventDefault();
      }
      if (!e.repeat) this._press(e.code, e.timeStamp);
    });
    addEventListener('keyup', (e) => this._release(e.code, e.timeStamp));
    element.addEventListener('mousedown', (e) => {
      if (!active()) return;
      this._press('Mouse' + e.button, e.timeStamp);
    });
    addEventListener('mouseup', (e) => this._release('Mouse' + e.button));
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => {
      if (!active()) return;
      if (e.ctrlKey) e.preventDefault(); // Keep Ctrl + wheel from resizing the game via browser zoom.
      if (!e.deltaY) return;
      this.wheel += Math.sign(e.deltaY);
      // Keep wheel and key taps in event order, even on a long frame.
      this.pressed.delete(WHEEL);
      if (this.wheel) this.pressed.add(WHEEL);
    }, { passive: false });
    // The browser sends both events for a mouse. Only PointerEvent exposes the
    // individual samples behind a large movement coalesced during a slow frame.
    const coalesced = typeof globalThis.PointerEvent?.prototype?.getCoalescedEvents === 'function';
    const addMotion = ({ movementX: x, movementY: y }) => {
      // One invalid axis can permanently contaminate the camera springs
      // and make the Web Audio listener reject every subsequent frame.
      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 600 || Math.abs(y) > 600) return false;
      this.mouseDX += x;
      this.mouseDY += y;
      return true;
    };
    addEventListener(coalesced ? 'pointermove' : 'mousemove', (e) => {
      if (!active() || (e.pointerType && e.pointerType !== 'mouse')) return;
      if (addMotion(e)) return;
      // Keep rejecting isolated lock spikes. Recover only valid constituent deltas.
      const samples = e.getCoalescedEvents?.();
      if (samples?.length > 1) for (const sample of samples) addMotion(sample);
    });
    document.addEventListener('pointerlockchange', () => {
      // Touch play never uses pointer lock; a stale native lock change must not pause it.
      if (this.touchMode) {
        if (this.freeLook) {
          this.freeLook = false;
          this.element.classList?.remove('free-look');
          if (document.pointerLockElement === element) document.exitPointerLock?.();
        }
        return;
      }
      // A browser can grant an old request after we have started without capture.
      if (this.freeLook) {
        if (document.pointerLockElement === element) document.exitPointerLock?.();
        return;
      }
      this.locked = document.pointerLockElement === element;
      // A cancelled prompt can still grant the lock after the menu is usable again.
      if (this.locked && this._discardLock) {
        this.locked = false;
        this.unlock();
        return;
      }
      if (!this.locked) this.clear();
      this.onLockChange?.(this.locked);
    });
    const loseFocus = () => this.freeLook ? this.unlock() : this.clear();
    addEventListener('blur', loseFocus);
    document.addEventListener('visibilitychange', () => { if (document.hidden) loseFocus(); });
  }

  get hasControl() {
    if (this.editing) return false;
    return this.touchMode || this.freeLook || document.pointerLockElement === this.element;
  }

  /**
   * Isolate gameplay input while the HUD layout editor is open. All held keys, virtual
   * actions and look deltas are released immediately; presses/look/move become no-ops.
   */
  setEditMode(on) {
    const next = !!on;
    if (this.editing === next) return next;
    this.editing = next;
    this.clear();
    return this.editing;
  }

  setTouchMode(on) {
    const next = !!on;
    if (this.touchMode === next) return;
    this.touchMode = next;
    if (next) {
      this.freeLook = false;
      this.element.classList?.remove?.('free-look');
      if (document.pointerLockElement === this.element) document.exitPointerLock?.();
      this.locked = false;
      this.mouseDX = this.mouseDY = 0;
    } else {
      this._clearVirtual();
      this.mouseDX = this.mouseDY = 0;
    }
  }

  async lock({ allowFreeLook = false } = {}) {
    if (this.editing) return false;
    if (this.touchMode) {
      this._discardLock = false;
      return !document.hidden;
    }
    if (document.hidden) return false;
    this._discardLock = false;
    if (this.element.requestPointerLock) {
      try {
        await this._requestLock({ unadjustedMovement: true }, allowFreeLook);
      } catch (error) {
        // Retry unsupported raw movement, but respect an explicit denial.
        if (error?.name !== 'NotAllowedError' && error?.name !== 'SecurityError') {
          try { await this._requestLock(undefined, allowFreeLook); } catch { /* Check actual state below. */ }
        }
      }
    }
    const locked = document.pointerLockElement === this.element;
    const cancelled = this._discardLock || document.hidden;
    this._discardLock = cancelled || !locked;
    if (cancelled) {
      if (locked) this.unlock();
      return false;
    }
    if (!locked && allowFreeLook && !document.pointerLockElement) {
      this.freeLook = true;
      this.element.classList?.add('free-look');
    }
    return this.hasControl;
  }

  _requestLock(options, allowFreeLook) {
    const request = this.element.requestPointerLock(options);
    if (!request && document.pointerLockElement === this.element) return;
    // A lost reply must not leave the menu inert or keep recovery suspended.
    return new Promise((resolve, reject) => {
      const controller = new AbortController(), { signal } = controller;
      const finish = (settle) => {
        if (signal.aborted) return;
        controller.abort();
        clearTimeout(timer);
        settle();
      };
      const cancel = () => finish(() => { this._discardLock = true; resolve(); });
      const timer = allowFreeLook ? setTimeout(() => finish(resolve), 1800) : setTimeout(cancel, 10000);
      addEventListener('keydown', e => { if (e.code === 'Escape' || e.key === 'Escape') cancel(); }, { signal });
      addEventListener('pagehide', cancel, { signal });
      document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, { signal });
      const done = () => finish(resolve), failed = () => finish(reject);
      // A raw-input error event can arrive during the ordinary retry. Only
      // event-only browsers need these listeners. Prefer the specific promise.
      if (request?.then) request.then(done, failed);
      else {
        document.addEventListener('pointerlockchange', () => {
          if (document.pointerLockElement === this.element) done();
        }, { signal });
        document.addEventListener('pointerlockerror', failed, { signal });
      }
    });
  }

  unlock() {
    if (this.touchMode) return;
    if (!this.freeLook) return document.exitPointerLock?.();
    this.freeLook = false;
    this.element.classList?.remove('free-look');
    this.clear();
    this.onLockChange?.(false);
  }

  resetSprintTaps() {
    this._lastSprintPress = -Infinity;
    this.sprintDoubleTap = false;
  }

  _press(code, timeStamp) {
    if (this.editing) return;
    if (this.down.has(code)) return;
    // Preserve the interval between distinct presses even if a slow frame
    // receives both, or the game clock advances less than wall time.
    if (this.bindings.sprint?.includes(code) && !this.is('sprint')) {
      const interval = timeStamp - this._lastSprintPress;
      this.sprintDoubleTap = interval >= 0 && interval < 300;
      this._lastSprintPress = timeStamp;
    }
    // A second tap within this frame must move the key to the end of the press order.
    this.pressed.delete(code);
    this.pressed.add(code);
    if (Number.isFinite(timeStamp)) this.pressTimes.set(code, timeStamp);
    this.down.add(code);
  }

  _release(code, timeStamp) {
    if (!this.down.has(code)) return;
    this.released.add(code);
    const start = this.pressTimes.get(code);
    if (start != null && timeStamp >= start) {
      const seconds = Math.max(0.001, (timeStamp - start) / 1000);
      this.tapDurations.set(code, (this.tapDurations.get(code) ?? 0) + seconds);
    }
    this.down.delete(code);
  }

  // A complete tap can fall between animation callbacks. Keep it separate
  // from held keys so toggles, sprint, and the following frame are unchanged.
  movementTaps() {
    if (this.editing || !this.tapDurations.size) return null;
    const duration = action => {
      let held = 0;
      for (const code of this.bindings[action] ?? []) held = Math.max(held, this.tapDurations.get(code) ?? 0);
      return held;
    };
    const x = this.is('right') || this.is('left') ? 0 : duration('right') - duration('left');
    const y = this.is('forward') || this.is('back') ? 0 : duration('forward') - duration('back');
    return x || y ? { x, y } : null;
  }

  _clearVirtual() {
    for (const a of this.virtualDown) this.virtualReleased.add(a);
    this.virtualDown.clear();
    this.virtualPressed.clear();
    this._move.x = this._move.y = 0;
  }

  /** Press a semantic touch action (same edge semantics as a key or mouse button). */
  virtualPress(action, opts = {}) {
    if (!action || this.editing) return;
    if (action === 'sprint' && opts.doubleTap) this.sprintDoubleTap = true;
    if (this.virtualDown.has(action)) return;
    this.virtualDown.add(action);
    this.virtualPressed.add(action);
    // Keep one chronological press list for lastPressedIndex across keys and touch.
    this.pressed.delete(action);
    this.pressed.add(action);
  }

  virtualRelease(action) {
    if (!action || !this.virtualDown.has(action)) return;
    this.virtualDown.delete(action);
    this.virtualReleased.add(action);
  }

  setVirtual(action, down, opts) {
    if (down) this.virtualPress(action, opts);
    else this.virtualRelease(action);
  }

  /** Analog movement from the floating stick, layered with keyboard axes if both exist. */
  setMoveAxes(x = 0, y = 0) {
    if (this.editing) { this._move.x = this._move.y = 0; return; }
    this._move.x = Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0;
    this._move.y = Number.isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0;
  }

  moveAxes() {
    let x = (this.is('right') ? 1 : 0) - (this.is('left') ? 1 : 0);
    let y = (this.is('forward') ? 1 : 0) - (this.is('back') ? 1 : 0);
    // Virtual movement axes are authoritative while the touch stick is displaced.
    if (this.touchMode && (Math.abs(this._move.x) > 0.001 || Math.abs(this._move.y) > 0.001)) {
      x = this._move.x;
      y = this._move.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  /** Add smoothed touch/gyro look deltas in mouse-count units (pixels). */
  addLook(dx, dy) {
    if (this.editing || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.mouseDX += dx;
    this.mouseDY += dy;
  }

  clear() {
    this.wasCleared = true;
    this.resetSprintTaps();
    this.sprintTap = false;
    this.returnAction = null;
    this.drawReload = null;
    this.inspectWeapon = null;
    for (const c of this.down) this.released.add(c);
    this.down.clear();
    this.pressed.clear();
    this._clearVirtual();
    if (this.pressTimes.size) this.pressTimes.clear();
    if (this.tapDurations.size) this.tapDurations.clear();
    this.mouseDX = this.mouseDY = this.wheel = 0;
  }

  is(action) {
    if (this.editing) return false;
    if (this.virtualDown.has(action)) return true;
    if (this.bindings[action]?.some((c) => this.down.has(c))) return true;
    if (this.touchMode) {
      const m = this._move;
      if (action === 'forward') return m.y > 0.25;
      if (action === 'back') return m.y < -0.25;
      if (action === 'right') return m.x > 0.25;
      if (action === 'left') return m.x < -0.25;
    }
    return false;
  }

  justPressed(action) {
    if (this.editing) return false;
    return this.virtualPressed.has(action) || this.pressed.has(action) || (this.bindings[action]?.some((c) => this.pressed.has(c)) ?? false);
  }

  justReleased(action) {
    if (this.editing) return false;
    return this.virtualReleased.has(action) || (this.bindings[action]?.some((c) => this.released.has(c)) ?? false);
  }

  lastPressedIndex(actions, wheelSlot = -1) {
    let last = wheelSlot;
    for (const code of this.pressed) {
      if (code === WHEEL) {
        if (wheelSlot !== -1) last = wheelSlot;
        continue;
      }
      const virtualSlot = actions.indexOf(code);
      if (virtualSlot !== -1) { last = virtualSlot; continue; }
      for (let i = 0; i < actions.length; i++) {
        if (this.bindings[actions[i]]?.includes(code)) last = i;
      }
    }
    return last;
  }

  consumeMouse(dt = 0) {
    if (this.editing) {
      this.mouseDX = this.mouseDY = this.wheel = 0;
      return { x: 0, y: 0, wheel: 0 };
    }
    const d = { x: this.mouseDX, y: this.mouseDY, wheel: this.wheel };
    // The pointer can reach a window edge when the host disallows capture.
    if (this.freeLook && this.enabled && !document.hidden) {
      const travel = 1600 * dt;
      d.x += travel * (this.down.has('ArrowRight') - this.down.has('ArrowLeft'));
      d.y += travel * (this.down.has('ArrowDown') - this.down.has('ArrowUp'));
    }
    this.mouseDX = this.mouseDY = this.wheel = 0;
    return d;
  }

  endFrame() {
    this.wasCleared = false;
    this.sprintDoubleTap = false;
    this.pressed.clear();
    this.virtualPressed.clear();
    this.virtualReleased.clear();
    if (this.pressTimes.size) this.pressTimes.clear();
    if (this.tapDurations.size) this.tapDurations.clear();
    this.released.clear();
  }
}
