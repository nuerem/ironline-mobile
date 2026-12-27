import { tr } from './i18n.js';
import { triggerHaptic } from '../core/Native.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const ICONS = {
  fire: '◎', aim: '⊕', reload: '↻', jump: '↑', crouch: '⌄', prone: '—',
  leanLeft: '‹', leanRight: '›', slot1: '1', slot2: '2', fireMode: '≡', melee: '✕',
  grenade: '●', inspect: '⌕', laser: '✦', zoom: '8×', breath: '≈',
};

/**
 * Touch input layer for phones and tablets. Left floating stick -> analog
 * move / auto-sprint / double-push tactical sprint. Right drag -> independent
 * look pointer. Action buttons drive semantic virtual actions on Input, so
 * desktop pointer lock and keyboard bindings stay intact.
 */
export class TouchControls {
  constructor(game, { onPause = null } = {}) {
    this.game = game;
    this.input = game.input;
    this.onPause = onPause;
    this.destroyed = false;
    this.enabled = true;
    this.root = null;
    this._abort = new AbortController();
    this._movePointer = null;
    this._lookId = null;
    this._lookLast = { x: 0, y: 0 };
    this._lookQueue = { x: 0, y: 0 };
    this._moveTarget = { x: 0, y: 0 };
    this._moveSmooth = { x: 0, y: 0 };
    this._moveVec = { dx: 0, dy: 0, mag: 0, forward: 0 };
    this._moveOrigin = { x: 0, y: 0 };
    this._stickR = 42;
    this._holders = new Map();
    this._pointerTokens = new WeakMap();
    this._sprintActive = false;
    this._tacticalSprint = false;
    this._fwdDown = false;
    this._lastFwdEndAt = -Infinity;
    this._gyroPrev = null;
    this._gyroEnabled = game.settings.touchGyro === true;
    this.aimOn = this.mapOn = this.scoreOn = false;
    this._wasActive = false;
    this._pressedButtons = new Set();
    this._lean = { leanLeft: false, leanRight: false };
    this._build();
    this.applySettings();
    this._bind();
    if (typeof window !== 'undefined' && window.addEventListener) {
      const reflow = () => this._updateClearance();
      window.addEventListener('resize', reflow, { signal: this._abort.signal });
      window.addEventListener('orientationchange', reflow, { signal: this._abort.signal });
    }
    this.input.setTouchMode(true);
    document.documentElement?.classList?.add('touch-mode');
  }

  _updateClearance() {
    const root = document.documentElement;
    if (!root?.style?.setProperty) return;
    const s = this.game.settings;
    const scale = clamp(Number(s.touchButtonScale) || 1, 0.7, 1.4);
    const vw = Number(globalThis.innerWidth) || 0, vh = Number(globalThis.innerHeight) || 0;
    const compact = typeof globalThis.matchMedia === 'function'
      ? !!globalThis.matchMedia('(orientation: landscape) and (max-height: 460px)').matches
      : vw > vh && vh > 0 && vh <= 460;
    const btn = compact ? Math.max(44, 44 * scale) : Math.max(44, 46 * scale);
    const gap = compact ? 3 : 4;
    const bottom = compact ? 6 : 8;
    // 17 buttons + double-width Fire span 3 rows of 6 columns; keep a small gap above the cluster.
    const clear = Math.ceil(3 * btn + 2 * gap + bottom + 8);
    root.style.setProperty('--tc-cluster-clear', `${clear}px`);
  }

  _build() {
    const b = (action, label, cls = '', extra = '') =>
      `<button type="button" class="tc-btn ${cls}" data-tc="${action}" ${extra} aria-label="${this._esc(tr(label))}" title="${this._esc(tr(label))}"><span class="tc-ico" aria-hidden="true">${ICONS[action] ?? ''}</span><span class="tc-label" data-i18n="${this._esc(label)}">${tr(label)}</span></button>`;
    const root = this.root = document.createElement('div');
    root.id = 'touchControls';
    root.className = 'tc';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="tc-zone tc-look" data-tc-zone="look" aria-hidden="true"></div>
      <div class="tc-zone tc-move" data-tc-zone="move" aria-label="${this._esc(tr('Move'))}">
        <div class="tc-stick"><i class="tc-ring"></i><i class="tc-knob"></i></div>
        <span class="tc-move-hint" data-i18n="Move">${tr('Move')}</span>
      </div>
      <div class="tc-topbar" role="toolbar" aria-label="${this._esc(tr('Touch menu'))}">
        <button type="button" class="tc-topbtn" data-tc="pause" aria-label="${this._esc(tr('Pause'))}"><span class="tc-ico" aria-hidden="true">Ⅱ</span><span data-i18n="Pause">${tr('Pause')}</span></button>
        <button type="button" class="tc-topbtn" data-tc="map" aria-label="${this._esc(tr('Map'))}"><span class="tc-ico" aria-hidden="true">▤</span><span data-i18n="Map">${tr('Map')}</span></button>
        <button type="button" class="tc-topbtn" data-tc="scoreboard" aria-label="${this._esc(tr('Scoreboard'))}"><span class="tc-ico" aria-hidden="true">☰</span><span data-i18n="Scoreboard">${tr('Scoreboard')}</span></button>
        <button type="button" class="tc-topbtn tc-range-btn" data-tc="interact" hidden aria-label="${this._esc(tr('Range Reset'))}"><span class="tc-ico" aria-hidden="true">↺</span><span data-i18n="Range Reset">${tr('Range Reset')}</span></button>
      </div>
      <button type="button" class="tc-btn tc-left-fire" data-tc="fire" data-tc-left aria-label="${this._esc(tr('Fire'))}"><span class="tc-ico" aria-hidden="true">${ICONS.fire}</span><span class="tc-label" data-i18n="Fire">${tr('Fire')}</span></button>
      <div class="tc-cluster" role="group" aria-label="${this._esc(tr('Touch controls'))}">
        ${b('zoom', '8×', 'tc-zoom', 'data-tc-variable="zoom"')}
        ${b('breath', 'Breath', 'tc-breath')}
        ${b('slot1', 'Primary', 'tc-slot1')}
        ${b('slot2', 'Secondary', 'tc-slot2')}
        ${b('jump', 'Jump', 'tc-jump')}
        ${b('leanLeft', 'Lean L', 'tc-lean-l')}
        ${b('leanRight', 'Lean R', 'tc-lean-r')}
        ${b('crouch', 'Crouch', 'tc-crouch')}
        ${b('prone', 'Prone', 'tc-prone')}
        ${b('reload', 'Reload', 'tc-reload')}
        ${b('inspect', 'Inspect', 'tc-inspect')}
        ${b('laser', 'Laser', 'tc-laser')}
        ${b('fireMode', 'Mode', 'tc-mode')}
        ${b('melee', 'Melee', 'tc-melee')}
        ${b('grenade', 'Frag', 'tc-frag')}
        ${b('aim', 'ADS', 'tc-aim')}
        ${b('fire', 'Fire', 'tc-fire')}
      </div>`;
    document.body.appendChild(root);
    const q = (sel) => root.querySelector(sel);
    this.lookZone = q('.tc-look');
    this.moveZone = q('.tc-move');
    this.stick = q('.tc-stick');
    this.knob = q('.tc-knob');
    this.cluster = q('.tc-cluster');
    this.btnZoom = q('[data-tc="zoom"]');
    this.btnBreath = q('[data-tc="breath"]');
    this.btnLaser = q('[data-tc="laser"]');
    this.btnRange = q('.tc-range-btn');
    this.btnAim = q('[data-tc="aim"]');
    this.btnMap = q('[data-tc="map"]');
    this.btnScore = q('[data-tc="scoreboard"]');
    this.btnSlot1 = q('[data-tc="slot1"]');
    this.btnSlot2 = q('[data-tc="slot2"]');
    this._buttons = [...root.querySelectorAll('[data-tc]')];
  }

  _esc(value) {
    return String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  _opt() {
    return { signal: this._abort.signal };
  }

  _bind() {
    const signal = this._abort.signal;
    this._buttons.forEach((el) => this._bindButton(el, signal));
    this._bindJoystick(signal);
    this._bindLook(signal);

    // Block pull-to-refresh, pinch zoom, double-tap zoom and text selection.
    const stopMulti = (e) => { if (e.touches?.length > 1) e.preventDefault(); };
    const prevent = (e) => e.preventDefault();
    document.addEventListener('touchstart', stopMulti, { passive: false, signal });
    document.addEventListener('touchmove', stopMulti, { passive: false, signal });
    document.addEventListener('gesturestart', prevent, { passive: false, signal });
    document.addEventListener('gesturechange', prevent, { passive: false, signal });
    document.addEventListener('gestureend', prevent, { passive: false, signal });
    document.addEventListener('dblclick', prevent, { passive: false, signal });
    document.addEventListener('contextmenu', prevent, { passive: false, signal });
    if (typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      this._gyroHandler = (e) => this._onGyro(e);
      window.addEventListener('deviceorientation', this._gyroHandler, { signal });
    }
  }

  _bindButton(el, signal) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      if (!this._isActive()) return;
      e.preventDefault();
      e.stopPropagation();
      try { el.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
      el.classList.add('pressed');
      this._pressedButtons.add(el);
      this._buttonDown(el, e);
    }, { passive: false, signal });
    const up = (e) => {
      e.preventDefault?.();
      e.stopPropagation?.();
      if (!this._pressedButtons.has(el)) return;
      el.classList.remove('pressed');
      this._pressedButtons.delete(el);
      this._buttonUp(el, e);
    };
    el.addEventListener('pointerup', up, { signal });
    el.addEventListener('pointercancel', up, { signal });
    el.addEventListener('lostpointercapture', up, { signal });
    el.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  }

  _buttonDown(el, e) {
    const action = el.dataset.tc;
    if (el.classList.contains('tc-unavailable')) return;
    if (action === 'pause') {
      this.pause();
      return;
    }
    if (action === 'aim') {
      this._toggleAim();
      return;
    }
    if (action === 'map') {
      this._toggleMap();
      return;
    }
    if (action === 'scoreboard') {
      this._toggleScore();
      return;
    }
    if (action === 'zoom') {
      // Sniper variable zoom is a tap toggle, not a held action.
      this._tap('zoom');
      return;
    }
    if (action === 'leanLeft' || action === 'leanRight') {
      this._toggleLean(action, el);
      return;
    }
    const token = `${action}:${el.hasAttribute('data-tc-left') ? 'left' : 'right'}:${e.pointerId}`;
    this._pointerTokens.set(el, token);
    this._pressHold(action, token);
  }

  _buttonUp(el, e) {
    const action = el.dataset.tc;
    if (action === 'pause' || action === 'aim' || action === 'map' || action === 'scoreboard' ||
        action === 'zoom' || action === 'leanLeft' || action === 'leanRight') return;
    const token = this._pointerTokens.get(el) ?? `${action}:${el.hasAttribute('data-tc-left') ? 'left' : 'right'}:${e?.pointerId}`;
    this._pointerTokens.delete(el);
    this._releaseHold(action, token);
  }

  _tap(action) {
    this.input.virtualPress(action);
    this.input.virtualRelease(action);
  }

  _setLean(action, on) {
    if (this._lean[action] === on) return;
    this._lean[action] = on;
    if (on) this.input.virtualPress(action);
    else this.input.virtualRelease(action);
    this.root?.querySelector(`[data-tc="${action}"]`)?.classList.toggle('on', on);
  }

  _toggleLean(action, el) {
    const next = !this._lean[action];
    if (next) this._setLean(action === 'leanLeft' ? 'leanRight' : 'leanLeft', false);
    this._setLean(action, next);
  }

  _clearLean() {
    for (const action of ['leanLeft', 'leanRight']) this._setLean(action, false);
  }

  _pressHold(action, token, opts = {}) {
    let set = this._holders.get(action);
    if (!set) this._holders.set(action, set = new Set());
    if (set.has(token)) return;
    set.add(token);
    if (set.size === 1) this.input.virtualPress(action, opts);
  }

  _releaseHold(action, token) {
    const set = this._holders.get(action);
    if (!set || !set.has(token)) return;
    set.delete(token);
    if (!set.size) {
      this._holders.delete(action);
      this.input.virtualRelease(action);
    }
  }

  _releaseAction(action) {
    const set = this._holders.get(action);
    if (!set) return;
    this._holders.delete(action);
    this.input.virtualRelease(action);
  }

  _bindJoystick(signal) {
    const zone = this.moveZone;
    zone.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      if (!this._isActive() || this._movePointer !== null) return;
      e.preventDefault();
      e.stopPropagation();
      try { zone.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
      const rect = zone.getBoundingClientRect();
      this._stickR = Math.max(34, (this.stick.offsetWidth || 112) * 0.34);
      this.moveZone.classList.add('active');
      this.stick.classList.add('active');
      this.stick.style.left = `${e.clientX - rect.left}px`;
      this.stick.style.top = `${e.clientY - rect.top}px`;
      this.knob.style.transform = 'translate(-50%, -50%)';
      this._movePointer = e.pointerId;
      this._moveOrigin = { x: e.clientX, y: e.clientY };
      this._updateMove(e);
    }, { passive: false, signal });
    const move = (e) => {
      if (e.pointerId !== this._movePointer) return;
      e.preventDefault();
      this._updateMove(e);
    };
    const end = (e) => {
      if (e.pointerId !== this._movePointer) return;
      e.preventDefault?.();
      this._endMove();
    };
    zone.addEventListener('pointermove', move, { passive: false, signal });
    zone.addEventListener('pointerup', end, { signal });
    zone.addEventListener('pointercancel', end, { signal });
    zone.addEventListener('lostpointercapture', end, { signal });
    zone.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  }

  _updateMove(e) {
    const dx = e.clientX - this._moveOrigin.x;
    const dy = e.clientY - this._moveOrigin.y;
    const R = this._stickR || 40;
    const nx = dx / R, ny = -dy / R; // screen-forward is positive
    const mag = Math.hypot(nx, ny);
    const forward = mag > 1e-4 ? ny / mag : 0;
    this._moveVec = { dx, dy, nx, ny, mag, forward };
    const travel = Math.min(R, Math.hypot(dx, dy));
    const a = Math.atan2(dy, dx);
    const kx = Math.cos(a) * travel, ky = Math.sin(a) * travel;
    this.knob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;

    // Double-push tactical sprint: center -> forward push twice within 320 ms.
    const now = performance.now();
    const engaged = forward > 0.6 && mag > 0.55;
    if (engaged && !this._fwdDown) {
      this._fwdDown = true;
      if (now - this._lastFwdEndAt <= 320) {
        this._tacticalSprint = true;
        this._setSprint(true, true);
      }
    } else if (!engaged && this._fwdDown) {
      this._fwdDown = false;
      this._lastFwdEndAt = now;
    }
    if (this._tacticalSprint && forward < 0.3 && mag < 0.45) this._tacticalSprint = false;
    // Drag past the outer ring while pushing forward engages auto-sprint.
    const pastEdge = forward > 0.55 && mag > 1.25;
    const want = forward > 0.35 && (pastEdge || this._tacticalSprint);
    this._setSprint(want, false);
  }

  _endMove() {
    this._movePointer = null;
    this._moveOrigin = { x: 0, y: 0 };
    this._moveVec = { dx: 0, dy: 0, nx: 0, ny: 0, mag: 0, forward: 0 };
    this._moveTarget.x = this._moveTarget.y = 0;
    this.moveZone.classList.remove('active');
    this.stick.classList.remove('active');
    this.knob.style.transform = 'translate(-50%, -50%)';
    this._tacticalSprint = false;
    this._fwdDown = false;
    this._lastFwdEndAt = -Infinity;
    this._setSprint(false);
  }

  _setSprint(on, doubleTap = false) {
    if (on) {
      if (!this._sprintActive) {
        this._sprintActive = true;
        this.input.virtualPress('sprint', { doubleTap });
      } else if (doubleTap) {
        this.input.virtualRelease('sprint');
        this.input.virtualPress('sprint', { doubleTap: true });
      }
    } else if (this._sprintActive) {
      this._sprintActive = false;
      this.input.virtualRelease('sprint');
    }
  }

  _bindLook(signal) {
    const zone = this.lookZone;
    zone.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      if (!this._isActive() || this._lookId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      try { zone.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
      this._lookId = e.pointerId;
      this._lookLast = { x: e.clientX, y: e.clientY };
      zone.classList.add('active');
    }, { passive: false, signal });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._lookId) return;
      e.preventDefault();
      let dx = 0, dy = 0;
      const last = this._lookLast;
      const samples = e.getCoalescedEvents?.();
      if (samples?.length > 1) {
        for (const s of samples) {
          dx += s.clientX - last.x;
          dy += s.clientY - last.y;
          last.x = s.clientX; last.y = s.clientY;
        }
      } else {
        dx = e.clientX - last.x;
        dy = e.clientY - last.y;
        last.x = e.clientX; last.y = e.clientY;
      }
      // Clamp pathological jumps from pointer coalescing / capture glitches.
      dx = clamp(dx, -240, 240);
      dy = clamp(dy, -240, 240);
      this._lookQueue.x += dx;
      this._lookQueue.y += dy;
    }, { passive: false, signal });
    const end = (e) => {
      if (e.pointerId !== this._lookId) return;
      e.preventDefault?.();
      this._endLook();
    };
    zone.addEventListener('pointerup', end, { signal });
    zone.addEventListener('pointercancel', end, { signal });
    zone.addEventListener('lostpointercapture', end, { signal });
    zone.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  }

  _endLook() {
    this._lookId = null;
    this._lookLast = { x: 0, y: 0 };
    this.lookZone.classList.remove('active');
  }

  _onGyro(e) {
    if (!this._gyroEnabled || !this._isActive() || e.beta == null || e.gamma == null) {
      this._gyroPrev = null;
      return;
    }
    const cur = { beta: e.beta, gamma: e.gamma };
    const prev = this._gyroPrev;
    this._gyroPrev = cur;
    if (!prev) return;
    let dx = cur.gamma - prev.gamma;
    let dy = cur.beta - prev.beta;
    if (Math.abs(dx) > 60 || Math.abs(dy) > 60) return;
    const rawAngle = ((globalThis.screen?.orientation?.angle ?? globalThis.window?.orientation ?? 0) | 0);
    const angle = ((Math.round(rawAngle / 90) * 90 % 360) + 360) % 360;
    // Device beta/gamma are in portrait axes; rotate deltas into the current screen axes.
    // (Right-hand rule: +beta tilts the top away, +gamma lowers the right edge.)
    if (angle === 0) { dx = -dx; dy = -dy; }
    else if (angle === 90) { const tx = dx; dx = -dy; dy = tx; }
    else if (angle === 180) { /* dx, dy as-is */ }
    else { const tx = dx; dx = dy; dy = -tx; }
    // Optional gyro look is intentionally gentle and additive to the right-stick drag.
    this._lookQueue.x += dx * 2.1;
    this._lookQueue.y += dy * 1.7;
  }

  async requestGyroPermission() {
    try {
      const DOE = globalThis.DeviceOrientationEvent;
      if (DOE && typeof DOE.requestPermission === 'function') {
        const state = await DOE.requestPermission();
        return state === 'granted';
      }
    } catch { return false; }
    return true;
  }

  async setGyro(on) {
    this._gyroEnabled = !!on;
    if (!on) { this._gyroPrev = null; return false; }
    const ok = await this.requestGyroPermission();
    if (!ok) this._gyroEnabled = false;
    return ok;
  }

  _isActive() {
    const g = this.game;
    return !!this.root && !this.destroyed && g.started && !g.paused && !g.menu?.isOpen && !g._benchRunning && !document.hidden;
  }

  _toggleAim(force) {
    const next = force == null ? !this.aimOn : !!force;
    if (this.aimOn === next) return;
    this.aimOn = next;
    this.input.setVirtual('aim', next);
    this.btnAim?.classList.toggle('on', next);
    if (next) triggerHaptic?.('selection', this.game.settings);
  }

  _toggleMap(force) {
    const next = force == null ? !this.mapOn : !!force;
    if (next && this.scoreOn) this._toggleScore(false);
    if (this.mapOn === next) return;
    this.mapOn = next;
    this.input.setVirtual('map', next);
    this.btnMap?.classList.toggle('on', next);
  }

  _toggleScore(force) {
    const next = force == null ? !this.scoreOn : !!force;
    if (next && this.mapOn) this._toggleMap(false);
    if (this.scoreOn === next) return;
    this.scoreOn = next;
    this.input.setVirtual('scoreboard', next);
    this.btnScore?.classList.toggle('on', next);
  }

  pause() {
    if (!this._isActive()) return;
    if (this.onPause) this.onPause();
    else {
      const g = this.game;
      g.paused = true;
      g.audio?.pausePendingActions?.();
      g.perf?.timing?.reset?.();
      g.input?.unlock?.();
      this.resetTransient();
      g.menu?.open?.(true);
    }
  }

  applySettings() {
    if (!this.root) return;
    const s = this.game.settings;
    const scale = clamp(Number(s.touchButtonScale) || 1, 0.7, 1.4);
    const opacity = clamp(Number.isFinite(Number(s.touchOpacity)) ? Number(s.touchOpacity) : 0.88, 0.25, 1);
    this.root.style.setProperty('--tc-scale', scale.toFixed(3));
    this.root.style.setProperty('--tc-opacity', opacity.toFixed(3));
    this.root.classList.toggle('left-fire', s.touchLeftFire === true);
    this._gyroEnabled = s.touchGyro === true;
    this._updateClearance();
  }

  refreshLanguage() {
    if (!this.root) return;
    const r = this.root;
    r.querySelector('[data-tc-zone="look"]')?.setAttribute('aria-label', tr('Look'));
    this.moveZone?.setAttribute('aria-label', tr('Move'));
    r.querySelector('.tc-move-hint')?.setAttribute('data-i18n', 'Move');
    r.querySelector('.tc-topbar')?.setAttribute('aria-label', tr('Touch menu'));
    this.cluster?.setAttribute('aria-label', tr('Touch controls'));
    for (const el of r.querySelectorAll('[data-i18n]')) {
      if (el.closest('[data-tc="zoom"]')) continue;
      const key = el.dataset.i18n;
      const text = tr(key);
      if (el.textContent !== text) el.textContent = text;
      const btn = el.closest('button[data-tc]');
      if (btn && btn !== this.btnZoom) {
        btn.setAttribute('aria-label', text);
        btn.setAttribute('title', text);
      }
    }
    if (this.btnZoom) {
      const text = tr('Toggle zoom');
      this.btnZoom.setAttribute('aria-label', text);
      this.btnZoom.setAttribute('title', text);
    }
  }

  resetTransient() {
    for (const [action, set] of [...this._holders]) {
      if (action === 'sprint') continue;
      for (const token of [...set]) this._releaseHold(action, token);
    }
    this._holders.clear();
    this._clearLean();
    if (this._sprintActive) {
      this._sprintActive = false;
      this.input.virtualRelease('sprint');
    }
    this._movePointer = null;
    this._lookId = null;
    this._moveVec = { dx: 0, dy: 0, nx: 0, ny: 0, mag: 0, forward: 0 };
    this._moveTarget.x = this._moveTarget.y = 0;
    this._moveSmooth.x = this._moveSmooth.y = 0;
    if (this.input?.setMoveAxes) this.input.setMoveAxes(0, 0);
    this._lookQueue.x = this._lookQueue.y = 0;
    this._tacticalSprint = false;
    this._fwdDown = false;
    this._lastFwdEndAt = -Infinity;
    this._toggleAim(false);
    this._toggleMap(false);
    this._toggleScore(false);
    this.moveZone?.classList.remove('active');
    this.stick?.classList.remove('active');
    this.lookZone?.classList.remove('active');
    this.knob?.style.setProperty('transform', 'translate(-50%, -50%)');
    if (this._pressedButtons) {
      for (const el of this._pressedButtons) el.classList.remove('pressed');
      this._pressedButtons.clear();
    }
  }

  /** Called once per rendered frame from the main loop. */
  update(dt = 0) {
    if (!this.root || this.destroyed) return;
    const g = this.game;
    const active = this._isActive();
    if (active !== this._wasActive) {
      this._wasActive = active;
      this.root.classList.toggle('on', active);
      this.root.setAttribute('aria-hidden', active ? 'false' : 'true');
      if (!active) {
        this.resetTransient();
        return;
      }
    }
    if (!active) return;
    this._updateJoystick(dt);
    this._drainLook(dt);
    this._updateConditional();
  }

  _updateJoystick(dt) {
    let tx = 0, ty = 0;
    if (this._movePointer !== null) {
      const { nx, ny, mag } = this._moveVec;
      const dead = 0.16;
      if (mag > dead) {
        const amount = Math.pow(Math.min(1, (mag - dead) / (1 - dead)), 1.12);
        tx = (nx / mag) * amount;
        ty = (ny / mag) * amount;
      }
    }
    const rate = dt > 0 ? 1 - Math.exp(-dt * 22) : 1;
    this._moveSmooth.x += (tx - this._moveSmooth.x) * rate;
    this._moveSmooth.y += (ty - this._moveSmooth.y) * rate;
    if (Math.abs(this._moveSmooth.x) < 0.001) this._moveSmooth.x = 0;
    if (Math.abs(this._moveSmooth.y) < 0.001) this._moveSmooth.y = 0;
    this._moveTarget.x = tx; this._moveTarget.y = ty;
    this.input.setMoveAxes(this._moveSmooth.x, this._moveSmooth.y);
  }

  _drainLook(dt) {
    const q = this._lookQueue;
    if (!q.x && !q.y) return;
    const rate = dt > 0 ? 1 - Math.exp(-dt * 70) : 1;
    const sx = q.x * rate, sy = q.y * rate;
    q.x -= sx; q.y -= sy;
    if (Math.abs(q.x) < 0.01) q.x = 0;
    if (Math.abs(q.y) < 0.01) q.y = 0;
    this.input.addLook(sx, sy);
  }

  _updateConditional() {
    const g = this.game, p = g.player, w = g.currentWeapon;
    if (p && !p.alive) {
      if (this.aimOn) this._toggleAim(false);
      this._clearLean();
    }
    const scope = !!w?.stats?.variable;
    if (this.btnZoom) {
      this.btnZoom.classList.toggle('tc-unavailable', !scope);
      if (scope) {
        const z = Math.round(w.zoom?.() ?? 8);
        const txt = `${z}×`;
        const label = this.btnZoom.querySelector('.tc-label');
        if (label && label.textContent !== txt) label.textContent = txt;
        const ico = this.btnZoom.querySelector('.tc-ico');
        if (ico && ico.textContent !== txt) ico.textContent = txt;
      }
    }
    const breathAvail = !!(w?.stats?.overlay && (w.adsT > 0.25 || this.aimOn));
    this.btnBreath?.classList.toggle('tc-unavailable', !breathAvail);
    if (!breathAvail) this._releaseAction('breath');
    const laserAvail = !!w?.stats?.beam;
    this.btnLaser?.classList.toggle('tc-unavailable', !laserAvail);
    if (!laserAvail) this._releaseAction('laser');
    if (this.btnRange) {
      const showRange = !!g.mode?.range;
      if (this.btnRange.hidden === showRange) this.btnRange.hidden = !showRange;
    }
    this.btnSlot1?.classList.toggle('on', g.slot === 0);
    this.btnSlot2?.classList.toggle('on', g.slot === 1);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.enabled = false;
    this.resetTransient();
    try { this._abort.abort(); } catch { /* ignore */ }
    this.root?.remove?.();
    this.root = null;
    try { this.input.setTouchMode(false); } catch { /* ignore */ }
    document.documentElement?.classList?.remove('touch-mode');
    document.documentElement?.style?.removeProperty?.('--tc-cluster-clear');
  }
}
