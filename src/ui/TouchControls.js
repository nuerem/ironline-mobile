import { tr } from './i18n.js';
import { triggerHaptic } from '../core/Native.js';
import {
  TOUCH_BASE_SIZES, TOUCH_LAYOUT_IDS, TOUCH_LAYOUT_MAPS, TOUCH_LAYOUT_BOUNDS,
  clampTouchLayoutPosition, cloneTouchLayout, resolveTouchLayout, touchLayoutScale,
} from './touchLayout.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const svg = (body, filled = false) =>
  `<svg class="tc-svg${filled ? ' fill' : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

// Round glyphs echo the purple circular controls: a bullet for Fire, a reticle
// for ADS, arrows for movement, a magazine for Reload and so on.
const ICONS = {
  fire: svg('<path d="M12 1.6c3.4 3.5 4.9 7 4.9 10.5 0 3.6-2 5.9-4.9 7.2-2.9-1.3-4.9-3.6-4.9-7.2 0-3.5 1.5-7 4.9-10.5Z"/><path d="M9.8 19.5h4.4v2.1H9.8z" opacity=".6"/>', true),
  aim: svg('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  reload: svg('<path d="M20 12a8 8 0 1 1-2.7-6"/><path d="M20 3v5h-5"/>'),
  jump: svg('<path d="M12 19V5M6 11l6-6 6 6M5 21h14"/>'),
  crouch: svg('<path d="M5 7l7 7 7-7M5 19h14"/>'),
  prone: svg('<circle cx="5.5" cy="10.5" r="1.9"/><path d="M3 19h18M8 15h6l4 4"/>'),
  leanLeft: svg('<path d="M15 5l-7 7 7 7M19 5v14"/>'),
  leanRight: svg('<path d="M9 5l7 7-7 7M5 5v14"/>'),
  slot1: '<b class="tc-glyph" aria-hidden="true">1</b>',
  slot2: '<b class="tc-glyph" aria-hidden="true">2</b>',
  fireMode: svg('<path d="M4 7h16M4 12h16M4 17h10"/>'),
  melee: svg('<path d="M4 20l9-9M11 9l4-5 5 5-5 4M4 20l-1 1"/>'),
  grenade: svg('<circle cx="12" cy="14" r="6"/><path d="M9 6h6v3H9zM12 3v3M16 6l2-2"/>'),
  inspect: svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>'),
  laser: svg('<circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>'),
  breath: svg('<path d="M3 8c3-3 6 3 9 0s6 3 9 0M3 13c3-3 6 3 9 0s6 3 9 0M3 18c3-3 6 3 9 0s6 3 9 0"/>'),
  zoom: '8×',
  pause: '<b class="tc-glyph" aria-hidden="true">Ⅱ</b>',
  map: svg('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>'),
  scoreboard: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  interact: svg('<path d="M20 12a8 8 0 1 1-2.7-6"/><path d="M20 3v5h-5"/>'),
};

/**
 * Touch input layer for phones and tablets. The left floating stick handles
 * analog move / auto-sprint / double-push tactical sprint and the right drag
 * looks around. Circular action buttons drive semantic virtual actions on
 * Input, so desktop pointer lock and keyboard bindings stay intact.
 * Settings can pick a layout preset or enter Edit layout to drag/resize every
 * control; the custom layout is clamped and saved with the settings.
 */
export class TouchControls {
  constructor(game, { onPause = null, onSave = null } = {}) {
    this.game = game;
    this.input = game.input;
    this.onPause = onPause;
    this.onSave = onSave;
    this.destroyed = false;
    this.enabled = true;
    this.root = null;
    this._items = new Map();
    this._layout = null;
    this._editing = false;
    this._editSnapshot = null;
    this._editDrag = null;
    this._editSelected = null;
    this._editOpacity = {};
    this._editWasPaused = false;
    this._editWasOpen = false;
    this._editWasMenuPaused = false;
    this._editWasStarted = false;
    this._moveMode = 'Move';
    this._vitalCache = {};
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
    this._adsToggleMode = game.settings.toggleAds === true;
    this.aimOn = this.mapOn = this.scoreOn = false;
    this._wasActive = false;
    this._pressedButtons = new Set();
    this._lean = { leanLeft: false, leanRight: false };
    this._build();
    this.applySettings();
    this._bind();
    if (typeof window !== 'undefined' && window.addEventListener) {
      const reflow = () => this._reflow();
      window.addEventListener('resize', reflow, { signal: this._abort.signal });
      window.addEventListener('orientationchange', reflow, { signal: this._abort.signal });
    }
    this.input.setTouchMode(true);
    document.documentElement?.classList?.add('touch-mode');
  }

  _fit() {
    const vw = Number(globalThis.innerWidth) || 0, vh = Number(globalThis.innerHeight) || 0;
    if (!vw || !vh) return 1;
    return clamp(Math.min(vh / 350, vw / 380), 0.72, 1);
  }

  _itemSize(id, scale, itemS, fit = this._fit()) {
    const base = TOUCH_BASE_SIZES[id] || 44;
    return base * scale * touchLayoutScale(itemS) * fit;
  }

  _updateClearance(layout = this._layout) {
    const root = document.documentElement;
    if (!root?.style?.setProperty) return;
    const s = this.game.settings;
    const scale = clamp(Number(s.touchButtonScale) || 1, 0.7, 1.4);
    const fit = this._fit();
    const vw = Number(globalThis.innerWidth) || 0, vh = Number(globalThis.innerHeight) || 0;
    const items = layout || resolveTouchLayout(s);
    let clear = 168;
    if (vw > 0 && vh > 0) {
      // Keep the reserved HUD band above the bottom-right action cluster.
      let top = vh;
      for (const id of TOUCH_LAYOUT_IDS) {
        if (id === 'stick') continue;
        const item = items[id];
        if (!item || item.x < 0.55 || item.y < 0.55) continue;
        top = Math.min(top, item.y * vh - this._itemSize(id, scale, item.s, fit) / 2);
      }
      clear = Math.max(48, Math.min(vh, Math.ceil(vh - Math.min(vh, top) + 8)));
    }
    root.style.setProperty('--tc-cluster-clear', `${clear}px`);
  }

  _reflow() {
    if (!this.root) return;
    this.root.style.setProperty('--tc-fit', this._fit().toFixed(3));
    this._updateClearance();
  }

  _styleItem(el, id, item) {
    if (!el || !item) return;
    el.style.setProperty('--tc-x', item.x.toFixed(4));
    el.style.setProperty('--tc-y', item.y.toFixed(4));
    el.style.setProperty('--tc-s', item.s.toFixed(3));
    const opacity = this._itemOpacity(id);
    el.style.setProperty('--tc-item-opacity', opacity.toFixed(3));
  }

  _itemOpacity(id) {
    const raw = this._editing ? this._editOpacity?.[id] : this.game.settings.touchItemOpacity?.[id];
    const value = Number(raw);
    return Number.isFinite(value) ? clamp(value, 0.25, 1) : 1;
  }

  _applyLayout(layout = resolveTouchLayout(this.game.settings)) {
    if (!this.root) return;
    this._layout = cloneTouchLayout(layout);
    this.root.style.setProperty('--tc-fit', this._fit().toFixed(3));
    for (const [id, el] of this._items) {
      this._styleItem(el, id, this._layout[id]);
    }
  }

  _build() {
    const b = (action, label, cls = '', extra = '') =>
      `<button type="button" class="tc-btn tc-kind-${action} ${cls}" data-tc="${action}" ${extra} aria-label="${this._esc(tr(label))}" title="${this._esc(tr(label))}"><span class="tc-ico" aria-hidden="true">${ICONS[action] ?? ''}</span><span class="tc-label" data-i18n="${this._esc(label)}">${tr(label)}</span><i class="tc-resize" data-tc-resize aria-hidden="true"></i></button>`;
    const root = this.root = document.createElement('div');
    root.id = 'touchControls';
    root.className = 'tc';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="tc-zone tc-look" data-tc-zone="look" aria-hidden="true"></div>
      <div class="tc-zone tc-move" data-tc-zone="move" aria-label="${this._esc(tr('Move'))}"></div>
      <div class="tc-stick" data-tc-id="stick" aria-label="${this._esc(tr('Move'))}"><i class="tc-ring"></i><i class="tc-knob"></i><i class="tc-resize" data-tc-resize aria-hidden="true"></i></div>
      <div class="tc-move-status" aria-hidden="true"><span class="tc-move-hint" data-tc-move-mode data-i18n="Move">${tr('Move')}</span><i class="tc-sprint-bar"><b></b></i></div>
      <div class="tc-topbar" role="toolbar" aria-label="${this._esc(tr('Touch menu'))}">
        <button type="button" class="tc-topbtn tc-topbtn-pause" data-tc="pause" aria-label="${this._esc(tr('Pause'))}"><span class="tc-ico" aria-hidden="true">Ⅱ</span><span data-i18n="Pause">${tr('Pause')}</span></button>
        <button type="button" class="tc-topbtn" data-tc="map" aria-label="${this._esc(tr('Map'))}"><span class="tc-ico" aria-hidden="true">▤</span><span data-i18n="Map">${tr('Map')}</span></button>
        <button type="button" class="tc-topbtn" data-tc="scoreboard" aria-label="${this._esc(tr('Scoreboard'))}"><span class="tc-ico" aria-hidden="true">☰</span><span data-i18n="Scoreboard">${tr('Scoreboard')}</span></button>
        <button type="button" class="tc-topbtn tc-range-btn" data-tc="interact" hidden aria-label="${this._esc(tr('Range Reset'))}"><span class="tc-ico" aria-hidden="true">↺</span><span data-i18n="Range Reset">${tr('Range Reset')}</span></button>
      </div>
      <div class="tc-vitals" aria-hidden="true">
        <div class="tc-vital tc-vital-health">
          <span class="tc-vital-lbl">${tr('HP')}</span><b data-tc-hp>100</b>
          <i class="tc-hpbar"><em data-tc-hpbar></em></i>
        </div>
        <div class="tc-vital tc-vital-weapon">
          <span class="tc-vital-wpn" data-tc-weapon></span>
          <span class="tc-vital-ammo"><b data-tc-ammo>30</b><small data-tc-reserve>/ 120</small></span>
        </div>
      </div>
      <button type="button" class="tc-btn tc-left-fire tc-kind-fire" data-tc="fire" data-tc-left aria-label="${this._esc(tr('Fire'))}" title="${this._esc(tr('Fire'))}"><span class="tc-ico" aria-hidden="true">${ICONS.fire}</span><span class="tc-label" data-i18n="Fire">${tr('Fire')}</span><i class="tc-resize" data-tc-resize aria-hidden="true"></i></button>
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
      </div>
      <div class="tc-editbar" hidden role="group" aria-label="${this._esc(tr('Edit layout'))}">
        <div class="tc-editinfo"><b>${tr('EDIT LAYOUT')}</b><span>${tr('Drag to move · corner handle to resize')}</span></div>
        <label class="tc-editctl"><span>${tr('Scale')}</span><input type="range" data-tc-edit-scale min="0.65" max="1.5" step="0.05" value="1" disabled aria-label="${this._esc(tr('Selected button scale'))}"><b data-tc-edit-scale-val>100%</b></label>
        <label class="tc-editctl"><span>${tr('Opacity')}</span><input type="range" data-tc-edit-opacity min="0.25" max="1" step="0.05" value="1" disabled aria-label="${this._esc(tr('Selected button opacity'))}"><b data-tc-edit-opacity-val>100%</b></label>
        <span class="tc-drag-indicator" data-tc-drag-indicator hidden></span>
        <div class="tc-editbtns">
          <button type="button" class="tc-editbtn" data-tc-edit="reset">${tr('RESET DEFAULTS')}</button>
          <button type="button" class="tc-editbtn" data-tc-edit="cancel">${tr('CANCEL')}</button>
          <button type="button" class="tc-editbtn primary" data-tc-edit="save">${tr('SAVE')}</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    const q = (sel) => root.querySelector(sel);
    this.lookZone = q('.tc-look');
    this.moveZone = q('.tc-move');
    this.stick = q('.tc-stick');
    this.knob = q('.tc-knob');
    this.cluster = q('.tc-cluster');
    this.editbar = q('.tc-editbar');
    this.editScale = q('[data-tc-edit-scale]');
    this.editScaleVal = q('[data-tc-edit-scale-val]');
    this.editOpacity = q('[data-tc-edit-opacity]');
    this.editOpacityVal = q('[data-tc-edit-opacity-val]');
    this.dragIndicator = q('[data-tc-drag-indicator]');
    this.moveHint = q('[data-tc-move-mode]');
    this.moveStatus = q('.tc-move-status');
    this.vitals = q('.tc-vitals');
    this.vitalHp = q('[data-tc-hp]');
    this.vitalHpBar = q('[data-tc-hpbar]');
    this.vitalHealth = q('.tc-vital-health');
    this.vitalWeapon = q('[data-tc-weapon]');
    this.vitalAmmo = q('[data-tc-ammo]');
    this.vitalReserve = q('[data-tc-reserve]');
    this.btnZoom = q('[data-tc="zoom"]');
    this.btnBreath = q('[data-tc="breath"]');
    this.btnLaser = q('[data-tc="laser"]');
    this.btnRange = q('.tc-range-btn');
    this.btnAim = q('[data-tc="aim"]');
    this.btnMap = q('[data-tc="map"]');
    this.btnScore = q('[data-tc="scoreboard"]');
    this.btnSlot1 = q('[data-tc="slot1"]');
    this.btnSlot2 = q('[data-tc="slot2"]');
    this.btnPause = q('[data-tc="pause"]');
    this._buttons = [...root.querySelectorAll('[data-tc]')];
    for (const el of this._buttons) {
      const id = el.hasAttribute('data-tc-left') ? 'fireLeft' : el.dataset.tc;
      if (TOUCH_LAYOUT_IDS.includes(id) && !this._items.has(id)) {
        el.dataset.tcId = id;
        this._items.set(id, el);
      }
    }
    this.stick.dataset.tcId = 'stick';
    this._items.set('stick', this.stick);
    // Small selection grip shown only while the layout editor is open.
    for (const el of this._items.values()) {
      if (el.querySelector?.('.tc-grip')) continue;
      const grip = document.createElement('i');
      grip.className = 'tc-grip';
      grip.setAttribute('aria-hidden', 'true');
      el.appendChild(grip);
    }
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
    this._bindEdit(signal);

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

  _containerRect() {
    const r = this.root?.getBoundingClientRect?.();
    if (r && r.width > 8 && r.height > 8) return { left: r.left, top: r.top, width: r.width, height: r.height };
    return {
      left: 0, top: 0,
      width: Math.max(1, Number(globalThis.innerWidth) || 1),
      height: Math.max(1, Number(globalThis.innerHeight) || 1),
    };
  }

  _clampEditPosition(id, x, y, el, rect) {
    let [nx, ny] = clampTouchLayoutPosition(id, x, y);
    const bounds = id === 'stick' ? TOUCH_LAYOUT_BOUNDS.stick : TOUCH_LAYOUT_BOUNDS.button;
    // Keep the whole control inside the visible editor canvas, even after scaling/rotating or with safe-area insets.
    const pad = 6;
    const w = Number(el?.offsetWidth) || 0, h = Number(el?.offsetHeight) || 0;
    const hw = w > 0 ? Math.min(0.45, (w / 2 + pad) / rect.width) : 0;
    const hh = h > 0 ? Math.min(0.45, (h / 2 + pad) / rect.height) : 0;
    const lx = Math.max(bounds.x[0], hw), hx = Math.min(bounds.x[1], 1 - hw);
    const ly = Math.max(bounds.y[0], hh), hy = Math.min(bounds.y[1], 1 - hh);
    nx = lx <= hx ? clamp(nx, lx, hx) : 0.5;
    ny = ly <= hy ? clamp(ny, ly, hy) : clamp(ny, hh, 1 - hh);
    return [nx, ny];
  }

  _editLabel(id, el) {
    const text = el?.querySelector?.('.tc-label')?.textContent?.trim();
    if (text) return text;
    return el?.getAttribute?.('aria-label') || id;
  }

  _selectEditItem(el, id) {
    if (this._editSelected && this._editSelected !== el) this._editSelected.classList?.remove('selected');
    this._editSelected = el || null;
    el?.classList?.add('selected');
    const item = id && this._editSnapshot?.[id];
    const opacity = id ? this._itemOpacity(id) : 1;
    if (this.editScale) {
      this.editScale.disabled = !item;
      if (item) this.editScale.value = String(touchLayoutScale(item.s).toFixed(2));
    }
    if (this.editOpacity) {
      this.editOpacity.disabled = !id;
      if (id) this.editOpacity.value = String(clamp(opacity, 0.25, 1).toFixed(2));
    }
    this._syncEditReadouts(item?.s ?? 1, opacity);
  }

  _syncEditReadouts(scale, opacity) {
    if (this.editScaleVal) this.editScaleVal.textContent = `${Math.round(scale * 100)}%`;
    if (this.editOpacityVal) this.editOpacityVal.textContent = `${Math.round(opacity * 100)}%`;
  }

  _setDragIndicator(d, item) {
    if (!this.dragIndicator) return;
    if (!d || !item) { this.dragIndicator.hidden = true; return; }
    const label = this._editLabel(d.id, d.el);
    this.dragIndicator.hidden = false;
    this.dragIndicator.textContent = d.resizing
      ? `${tr('RESIZE')} · ${label} · ${Math.round(item.s * 100)}%`
      : `${tr('DRAG')} · ${label} · ${Math.round(item.x * 100)}% / ${Math.round(item.y * 100)}%`;
  }

  _cancelEditDrag() {
    const d = this._editDrag;
    if (!d) return;
    d.el?.classList?.remove?.('dragging');
    try { d.el?.releasePointerCapture?.(d.pointerId); } catch { /* capture already lost */ }
    this._editDrag = null;
    this._setDragIndicator(null);
  }

  _bindEdit(signal) {
    if (!this.root) return;
    this.root.addEventListener('pointerdown', (e) => {
      if (!this._editing || this._editDrag || (e.button != null && e.button !== 0)) return;
      const el = e.target?.closest?.('[data-tc-id]');
      if (!el || !this.root.contains?.(el)) return;
      const id = el.dataset.tcId;
      const item = this._editSnapshot?.[id];
      if (!item) return;
      const resizing = !!e.target.closest?.('[data-tc-resize]');
      const rect = this._containerRect();
      const cx = rect.left + item.x * rect.width, cy = rect.top + item.y * rect.height;
      const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
      this._selectEditItem(el, id);
      this._editDrag = {
        id, el, resizing, pointerId: e.pointerId, rect,
        px: e.clientX, py: e.clientY,
        x: item.x, y: item.y, s: item.s,
        dist: Math.max(14, dist),
      };
      el.classList?.add('dragging');
      this._setDragIndicator(this._editDrag, item);
      e.preventDefault?.();
      e.stopPropagation?.();
      try { el.setPointerCapture?.(e.pointerId); } catch { /* window listeners still track the pointer */ }
    }, { passive: false, signal });

    // Window-level tracking: works even when pointer capture is unavailable or dropped by the WebView.
    const move = (e) => {
      const d = this._editDrag;
      if (!d || e.pointerId !== d.pointerId || !this._editSnapshot) return;
      if (!this._editing) { this._cancelEditDrag(); return; }
      e.preventDefault?.();
      e.stopPropagation?.();
      const item = this._editSnapshot[d.id];
      if (!item) return;
      if (d.resizing) {
        const rect = this._containerRect();
        const cx = rect.left + item.x * rect.width, cy = rect.top + item.y * rect.height;
        const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
        // Use the drag's starting container scale (handles browser zoom / CSS transforms consistently).
        const distStart = Math.max(14, Math.hypot(d.px - (d.rect.left + d.x * d.rect.width), d.py - (d.rect.top + d.y * d.rect.height)));
        item.s = touchLayoutScale(d.s * Math.max(0.2, dist / distStart));
        if (this.editScale) this.editScale.value = String(touchLayoutScale(item.s).toFixed(2));
        this._syncEditReadouts(item.s, this._itemOpacity(d.id));
      } else {
        const [x, y] = this._clampEditPosition(
          d.id, d.x + (e.clientX - d.px) / d.rect.width, d.y + (e.clientY - d.py) / d.rect.height, d.el, d.rect);
        item.x = x; item.y = y;
      }
      this._styleItem(d.el, d.id, item);
      this._updateClearance(this._editSnapshot);
      this._setDragIndicator(d, item);
    };
    const end = (e) => {
      const d = this._editDrag;
      if (!d) return;
      if (e?.pointerId != null && e.pointerId !== d.pointerId) return;
      if (e?.type === 'pointerup' || e?.type === 'pointercancel') {
        e.preventDefault?.();
        e.stopPropagation?.();
      }
      d.el?.classList?.remove?.('dragging');
      this._editDrag = null;
      this._setDragIndicator(null);
      try { d.el?.releasePointerCapture?.(d.pointerId); } catch { /* capture already lost */ }
    };
    window.addEventListener('pointermove', move, { passive: false, signal });
    window.addEventListener('pointerup', end, { signal });
    window.addEventListener('pointercancel', end, { signal });
    window.addEventListener('lostpointercapture', end, { signal, capture: true });
    window.addEventListener('blur', () => this._cancelEditDrag(), { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this._cancelEditDrag(); }, { signal });
    this.root.addEventListener('lostpointercapture', end, { signal });

    const onSlider = (input, fn) => {
      if (!input) return;
      input.addEventListener('input', () => {
        if (!this._editing || !this._editSelected || !this._editSnapshot) return;
        const id = this._editSelected.dataset.tcId;
        const item = this._editSnapshot[id];
        if (!item) return;
        fn(id, item, input);
      }, { signal });
    };
    onSlider(this.editScale, (id, item, input) => {
      const v = touchLayoutScale(parseFloat(input.value));
      item.s = v;
      this._styleItem(this._editSelected, id, item);
      this._updateClearance(this._editSnapshot);
      this._syncEditReadouts(v, this._itemOpacity(id));
    });
    onSlider(this.editOpacity, (id, item, input) => {
      const v = clamp(parseFloat(input.value), 0.25, 1);
      this._editOpacity = { ...(this._editOpacity || {}), [id]: v };
      this._styleItem(this._editSelected, id, item);
      this._syncEditReadouts(item.s, v);
    });

    this.editbar?.addEventListener('click', (e) => {
      const b = e.target?.closest?.('[data-tc-edit]');
      if (!b || !this._editing) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      const act = b.dataset.tcEdit;
      if (act === 'reset') {
        this._cancelEditDrag();
        this._editSnapshot = cloneTouchLayout(TOUCH_LAYOUT_MAPS.default);
        this._editOpacity = {};
        this._applyEditLayout();
        // Keep the selected control active so the sliders can fine-tune it right away.
        const sel = this._editSelected;
        if (sel?.dataset?.tcId) this._selectEditItem(sel, sel.dataset.tcId);
      } else if (act === 'cancel') {
        this._cancelEditDrag();
        this._finishEdit(false);
      } else if (act === 'save') {
        this._cancelEditDrag();
        this._finishEdit(true);
      }
    }, { signal });
    this.editbar?.addEventListener('pointerdown', (e) => { if (this._editing) e.stopPropagation?.(); }, { signal });
  }

  _applyEditLayout() {
    if (!this.root || !this._editSnapshot) return;
    for (const [id, el] of this._items) this._styleItem(el, id, this._editSnapshot[id]);
    this._updateClearance(this._editSnapshot);
  }

  _buttonDown(el, e) {
    const action = el.dataset.tc;
    if (el.classList.contains('tc-unavailable')) return;
    if (action === 'pause') {
      this.pause();
      return;
    }
    if (action === 'aim') {
      // Toggle ADS: tap on/tap off. Hold ADS: aim only while the button is held.
      if (this._adsToggleMode) { this._toggleAim(); return; }
      const token = `aim:${e.pointerId}`;
      this._pointerTokens.set(el, token);
      this._pressHold('aim', token);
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
    if (action === 'aim') {
      if (this._adsToggleMode) return;
      const token = this._pointerTokens.get(el) ?? `aim:${e?.pointerId}`;
      this._pointerTokens.delete(el);
      this._releaseHold('aim', token);
      return;
    }
    if (action === 'pause' || action === 'map' || action === 'scoreboard' ||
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
    const start = (e) => {
      if (e.button != null && e.button !== 0) return;
      if (!this._isActive() || this._movePointer !== null) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      try { this.root?.setPointerCapture?.(e.pointerId); } catch { /* not capturable */ }
      this._stickR = Math.max(34, (this.stick.offsetWidth || 116) * 0.34);
      this.moveZone.classList.add('active');
      this.stick.classList.add('active');
      // The joystick floats to the touch point, then returns to its layout slot on release.
      this.stick.style.left = `${e.clientX}px`;
      this.stick.style.top = `${e.clientY}px`;
      this.knob.style.transform = 'translate(-50%, -50%)';
      this._movePointer = e.pointerId;
      this._moveOrigin = { x: e.clientX, y: e.clientY };
      this._updateMove(e);
    };
    this.moveZone.addEventListener('pointerdown', start, { passive: false, signal });
    // The floating stick itself stays touchable wherever a custom layout places it.
    this.stick.addEventListener('pointerdown', start, { passive: false, signal });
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
    // Capture lives on the root so the drag survives leaving the move zone.
    this.root.addEventListener('pointermove', move, { passive: false, signal });
    this.root.addEventListener('pointerup', end, { signal });
    this.root.addEventListener('pointercancel', end, { signal });
    this.root.addEventListener('lostpointercapture', end, { signal });
    for (const zone of [this.moveZone, this.stick]) zone.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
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
    if (this.moveStatus?.style?.setProperty) {
      this.moveStatus.style.setProperty('--sprint', clamp((mag - 0.16) / 1.1, 0, 1).toFixed(3));
    }
    this._updateMoveIndicator();
  }

  _endMove() {
    this._movePointer = null;
    this._moveOrigin = { x: 0, y: 0 };
    this._moveVec = { dx: 0, dy: 0, nx: 0, ny: 0, mag: 0, forward: 0 };
    this._moveTarget.x = this._moveTarget.y = 0;
    this.moveZone.classList.remove('active');
    this.stick.classList.remove('active');
    if (this.stick.style) {
      this.stick.style.left = '';
      this.stick.style.top = '';
    }
    this.knob.style.transform = 'translate(-50%, -50%)';
    this._tacticalSprint = false;
    this._fwdDown = false;
    this._lastFwdEndAt = -Infinity;
    this._setSprint(false);
    if (this.moveStatus?.style?.setProperty) this.moveStatus.style.setProperty('--sprint', '0');
    this._updateMoveIndicator();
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
    this._updateMoveIndicator();
  }

  _updateMoveIndicator() {
    const label = this._sprintActive ? 'Sprint' : 'Move';
    if (this._moveMode !== label) this._moveMode = label;
    if (this.moveHint) {
      const text = tr(label);
      if (this.moveHint.textContent !== text) this.moveHint.textContent = text;
      if (this.moveHint.dataset && this.moveHint.dataset.i18n !== label) this.moveHint.dataset.i18n = label;
    }
    this.moveStatus?.classList?.toggle('sprinting', this._sprintActive);
    this.moveStatus?.classList?.toggle('active', this._movePointer !== null);
    this.moveZone?.classList?.toggle('sprinting', this._sprintActive);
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

  get editing() { return this._editing; }

  _isActive() {
    const g = this.game;
    return !!this.root && !this.destroyed && !this._editing && g.started && !g.paused && !g.menu?.isOpen && !g._benchRunning && !document.hidden;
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

  _syncVisible(active = this._isActive()) {
    if (!this.root) return;
    this._wasActive = active;
    const show = active || this._editing;
    this.root.classList.toggle('on', show);
    this.root.setAttribute('aria-hidden', show ? 'false' : 'true');
  }

  /** Enter layout editing: pause a live match, hide the menu and expose all controls. */
  beginEdit() {
    const g = this.game, s = g.settings;
    if (!this.root || this.destroyed) return false;
    if (this._editing) return true;
    this.resetTransient();
    this._editWasOpen = !!g.menu?.isOpen;
    this._editWasPaused = !!g.paused;
    this._editWasMenuPaused = !!g.menu?.paused;
    this._editWasStarted = !!g.started;
    this._editSnapshot = cloneTouchLayout(resolveTouchLayout(s));
    this._editOpacity = { ...(s.touchItemOpacity || {}) };
    this._editing = true;
    this._editDrag = null;
    this._editSelected = null;
    // Hard input isolation: release held gameplay actions and ignore gameplay presses until the editor closes.
    this.input?.setEditMode?.(true);
    if (this.editScale) { this.editScale.disabled = true; this.editScale.value = '1'; }
    if (this.editOpacity) { this.editOpacity.disabled = true; this.editOpacity.value = '1'; }
    this._syncEditReadouts(1, 1);
    if (this.dragIndicator) this.dragIndicator.hidden = true;
    if (g.started) {
      g.paused = true;
      g.audio?.pausePendingActions?.();
      g.perf?.timing?.reset?.();
      if (!g.input?.touchMode) g.input?.unlock?.();
    }
    g.menu?.close?.();
    this.root.classList.add('editing', 'on');
    this.root.setAttribute('aria-hidden', 'false');
    if (this.editbar) this.editbar.hidden = false;
    for (const el of this._items.values()) el.classList?.remove('selected');
    this._wasActive = false;
    this._applyEditLayout();
    this._updateConditional();
    this._updateMoveIndicator();
    return true;
  }

  _finishEdit(save) {
    if (!this._editing) return false;
    const g = this.game, s = g.settings;
    this._cancelEditDrag();
    this._editing = false;
    this._editSelected?.classList?.remove('selected');
    this._editSelected = null;
    this.root?.querySelectorAll?.('.dragging, .selected').forEach?.((el) => el.classList.remove('dragging', 'selected'));
    this.root?.classList?.remove('editing');
    if (this.editbar) this.editbar.hidden = true;
    if (this.dragIndicator) this.dragIndicator.hidden = true;
    if (save && this._editSnapshot) {
      const custom = cloneTouchLayout(this._editSnapshot);
      const base = TOUCH_LAYOUT_MAPS.default;
      const unchanged = TOUCH_LAYOUT_IDS.every((id) =>
        Math.abs(custom[id].x - base[id].x) < 1e-4 &&
        Math.abs(custom[id].y - base[id].y) < 1e-4 &&
        Math.abs(custom[id].s - base[id].s) < 1e-4);
      if (unchanged) {
        s.touchLayout = 'default';
        s.touchLayoutCustom = null;
      } else {
        s.touchLayout = 'custom';
        s.touchLayoutCustom = custom;
      }
      // Per-button opacity overrides persist alongside the normalized layout coordinates.
      const opacity = {};
      for (const [id, raw] of Object.entries(this._editOpacity || {})) {
        if (!TOUCH_LAYOUT_IDS.includes(id)) continue;
        const v = clamp(Number(raw), 0.25, 1);
        if (Number.isFinite(v) && Math.abs(v - 1) > 1e-4) opacity[id] = +v.toFixed(2);
      }
      s.touchItemOpacity = opacity;
      try { this.onSave?.(); } catch (error) { console.warn('Touch layout save failed', error); }
    }
    const wasOpen = this._editWasOpen, wasMenuPaused = this._editWasMenuPaused;
    const wasStarted = this._editWasStarted, wasPaused = this._editWasPaused;
    this._editWasOpen = this._editWasPaused = this._editWasMenuPaused = false;
    this._editWasStarted = false;
    this._editSnapshot = null;
    this._editOpacity = null;
    // Restore persisted layout/opacity (CANCEL discards unsaved moves) and release input isolation.
    this.applySettings();
    this.input?.setEditMode?.(false);
    if (wasStarted && !wasOpen) g.paused = wasPaused;
    if (wasOpen && g.menu?.open) {
      g.menu.open(wasStarted ? true : wasMenuPaused, 'settings');
      if (wasStarted) g.paused = true;
    }
    this._syncVisible();
    return true;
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
    const leanOn = s.touchLeanButtons !== false;
    this.root.classList.toggle('lean-off', !leanOn);
    if (!leanOn) this._clearLean();
    this._gyroEnabled = s.touchGyro === true;
    const toggleMode = s.toggleAds === true;
    if (toggleMode !== this._adsToggleMode) {
      this._adsToggleMode = toggleMode;
      // Switching ADS mode live: drop any latched/holding aim so the new mode starts clean.
      if (toggleMode) {
        for (const token of [...(this._holders.get('aim') || [])]) this._releaseHold('aim', token);
        if (this.aimOn) this._toggleAim(false);
      } else {
        for (const token of [...(this._holders.get('aim') || [])]) this._releaseHold('aim', token);
        if (this.aimOn) this._toggleAim(false);
      }
    }
    this._layout = resolveTouchLayout(s);
    this._applyLayout(this._layout);
    this._updateClearance(this._layout);
    this._updateMoveIndicator();
  }

  refreshLanguage() {
    if (!this.root) return;
    const r = this.root;
    r.querySelector('[data-tc-zone="look"]')?.setAttribute('aria-label', tr('Look'));
    this.moveZone?.setAttribute('aria-label', tr('Move'));
    this.stick?.setAttribute('aria-label', tr('Move'));
    r.querySelector('.tc-topbar')?.setAttribute('aria-label', tr('Touch menu'));
    r.querySelector('.tc-editbar')?.setAttribute('aria-label', tr('Edit layout'));
    this.cluster?.setAttribute('aria-label', tr('Touch controls'));
    for (const el of r.querySelectorAll('[data-i18n]')) {
      if (el.closest('[data-tc="zoom"]')) continue;
      if (el.hasAttribute('data-tc-move-mode')) continue;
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
    this._updateMoveIndicator();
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
    if (this.stick?.style) {
      this.stick.style.left = '';
      this.stick.style.top = '';
    }
    this.knob?.style.setProperty('transform', 'translate(-50%, -50%)');
    if (this.moveStatus?.style?.setProperty) this.moveStatus.style.setProperty('--sprint', '0');
    this._updateMoveIndicator();
    if (this._pressedButtons) {
      for (const el of this._pressedButtons) el.classList.remove('pressed');
      this._pressedButtons.clear();
    }
  }

  /** Called once per rendered frame from the main loop. */
  update(dt = 0) {
    if (!this.root || this.destroyed) return;
    if (this._editing) {
      if (!this.root.classList.contains('on')) this.root.classList.add('on');
      this.root.setAttribute('aria-hidden', 'false');
      this._updateConditional();
      return;
    }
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

  _updateVitals() {
    const g = this.game, p = g.player, w = g.currentWeapon;
    if (this.vitalHealth) {
      const hp = p && Number.isFinite(Number(p.health)) ? Math.max(0, Math.min(100, Number(p.health))) : 100;
      const hpTxt = String(Math.round(hp));
      if (this._vitalCache.hp !== hpTxt) {
        this._vitalCache.hp = hpTxt;
        if (this.vitalHp) this.vitalHp.textContent = hpTxt;
        this.vitalHpBar?.style?.setProperty('transform', `scaleX(${(hp / 100).toFixed(3)})`);
        this.vitalHealth.classList?.toggle('low', hp < 60 && hp >= 35);
        this.vitalHealth.classList?.toggle('crit', hp < 35);
      }
    }
    if (this.vitalWeapon) {
      const name = w?.stats?.name ?? w?.name ?? '';
      if (this._vitalCache.wn !== name) {
        this._vitalCache.wn = name;
        this.vitalWeapon.textContent = name;
      }
    }
    if (this.vitalAmmo) {
      const range = !!g.mode?.range;
      const ammo = range ? '∞' : w && Number.isFinite(Number(w.ammo)) ? String(w.ammo) : '–';
      if (this._vitalCache.ammo !== ammo) {
        this._vitalCache.ammo = ammo;
        this.vitalAmmo.textContent = ammo;
      }
      const cap = Number(w?.stats?.mag) || 0;
      const low = !range && w && cap > 0 && ammo !== '–' && Number(ammo) <= Math.max(1, Math.floor(cap * 0.25));
      if (this._vitalCache.low !== low) {
        this._vitalCache.low = low;
        this.vitalAmmo.classList?.toggle('low', !!low);
        this.vitalAmmo.classList?.toggle('empty', ammo === '0');
      }
      if (this.vitalReserve) {
        const reserve = range ? '' : w && w.reserve != null ? `/ ${w.reserve}` : '';
        if (this._vitalCache.reserve !== reserve) {
          this._vitalCache.reserve = reserve;
          this.vitalReserve.textContent = reserve;
        }
      }
    }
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
    this._updateVitals();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.enabled = false;
    this._editing = false;
    this._editDrag = null;
    this._editSnapshot = null;
    this.resetTransient();
    try { this.input?.setEditMode?.(false); } catch { /* ignore */ }
    try { this._abort.abort(); } catch { /* ignore */ }
    this.root?.remove?.();
    this.root = null;
    this._items.clear();
    try { this.input.setTouchMode(false); } catch { /* ignore */ }
    document.documentElement?.classList?.remove('touch-mode');
    document.documentElement?.style?.removeProperty?.('--tc-cluster-clear');
  }
}
