import * as THREE from 'three';
import { WEAPONS } from '../game/weapons/WeaponDefs.js';
import { operatorById, operatorForBot } from '../game/operators/OperatorDefs.js';
import { skinById, reactiveStage } from '../game/weapons/SkinDefs.js';
import { makeSkinMaterial, updateSkinUniforms } from '../game/weapons/SkinMaterial.js';
import { disposeCharacterModel } from '../game/bots/CharacterResources.js';

/**
 * Call of Forces v2 3D stage: live rotating operator + skinned weapon showcase rendered on its
 * own small WebGL canvas so the main tactical backdrop stays untouched (and reusable under the
 * static-page render budget). Variants:
 *   lobby   – hero operator + floating skinned service weapon, slow turntable sway
 *   room    – operator centre with flanking squad / enemy silhouettes
 *   loadout – drag-to-rotate weapon preview with live finish
 *   end     – MVP podium operator + spinning weapon
 *
 * The stage owns everything it appends, so page transitions can call hide()/show() cheaply and
 * dispose() releases the GL context, listeners and ResizeObserver.
 */
export class LobbyStage {
  constructor(game) {
    this.game = game;
    this.variant = 'lobby';
    this.operatorId = null;
    this.weaponId = null;
    this.secondaryId = null;
    this.skinId = 'factory';
    this.active = false;
    this._raf = 0;
    this._last = 0;
    this._time = 0;
    this._drag = null;
    this._spin = 0.35;
    this._tilt = 0.08;
    this._rotateY = 0;
    this._modelKey = '';
    this._ownedMats = [];
    this._stageMats = [];
    this._spinVel = 0.35;
    this._mixers = [];
    this._characters = [];
    this._stage = null;
    this._weaponMats = [];
    this._listeners = [];
    this._destroyed = false;
  }

  /** Find the current page's stage host; pages are rebuilt so this is resolved on every show(). */
  _host() {
    return this.game?.menu?.el?.querySelector?.('.stage-slot') || this.host || null;
  }

  /** Lazily create renderer + scene. Returns false when WebGL is unavailable. */
  _ensure() {
    if (this._destroyed) return false;
    if (this.renderer) return true;
    const host = this._host();
    if (!host || typeof host.appendChild !== 'function' || typeof document === 'undefined') return false;
    if (typeof requestAnimationFrame !== 'function') return false;
    try {
      const canvas = document.createElement('canvas');
      if (typeof canvas.getContext !== 'function') return false;
      canvas.className = 'stage-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      host.appendChild(canvas);
      this.host = host;
      this.canvas = canvas;
      this.renderer = new THREE.WebGLRenderer({
        canvas, alpha: true, antialias: (this.game.settings?.quality ?? 2) > 0, powerPreference: 'default',
      });
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 1.5));
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(30, 1.6, 0.05, 30);
      const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x1a1410, 1.15);
      this.scene.add(hemi);
      const key = new THREE.DirectionalLight(0xffe2b8, 2.6); key.position.set(2.2, 3.4, 3.0); this.scene.add(key);
      const rim = new THREE.DirectionalLight(0x58c8ff, 1.8); rim.position.set(-2.8, 2.2, -2.4); this.scene.add(rim);
      const amber = new THREE.PointLight(0xffb347, 9, 9, 2); amber.position.set(-1.2, 1.4, 1.6); this.scene.add(amber);
      // Turntable pedestal + glowing rings.
      this.turntable = new THREE.Group(); this.scene.add(this.turntable);
      const discMat = new THREE.MeshStandardMaterial({ color: 0x151a22, metalness: 0.75, roughness: 0.35 });
      this._stageMats.push(discMat);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.4, 0.08, 56), discMat);
      disc.position.y = -0.04; disc.scale.z = 0.72; this.turntable.add(disc);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.014, 8, 72), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; ring.scale.y = 0.72; this.turntable.add(ring);
      const ring2Mat = new THREE.MeshBasicMaterial({ color: 0x4fd8ff, transparent: true, opacity: 0.55, toneMapped: false });
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.006, 6, 64), ring2Mat);
      ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.012; ring2.scale.y = 0.72; this.turntable.add(ring2);
      this._stageMats.push(ringMat, ring2Mat);
      this.rings = [ring, ring2];
      this.slots = new THREE.Group(); this.turntable.add(this.slots);

      this._resize = () => {
        if (!this.active || !this.renderer || !this.host?.isConnected) return;
        const w = this.host.clientWidth || 360, h = this.host.clientHeight || 420;
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / Math.max(1, h);
        this.camera.updateProjectionMatrix();
      };
      if (globalThis.ResizeObserver) {
        try { this._ro = new ResizeObserver(this._resize); this._ro.observe(host); } catch { this._ro = null; }
      }
      const onResize = () => this._resize();
      globalThis.addEventListener?.('resize', onResize);
      this._listeners.push([globalThis, 'resize', onResize]);

      // Drag-to-rotate (loadout preview; lobby/room allow gentle manual spin).
      const down = (e) => {
        if (!this.active) return;
        this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        try { canvas.setPointerCapture?.(e.pointerId); } catch { /* synthetic events */ }
        canvas.classList.add('grabbing');
      };
      const move = (e) => {
        if (!this._drag || this._drag.id !== e.pointerId) return;
        const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y;
        this._drag.x = e.clientX; this._drag.y = e.clientY;
        this._rotateY += dx * 0.012;
        this._spinVel = 0;
        if (this.variant === 'loadout') this._tilt = Math.max(-0.9, Math.min(0.9, this._tilt + dy * 0.008));
      };
      const end = (e) => {
        if (!this._drag || (e && e.pointerId !== undefined && e.pointerId !== this._drag.id)) return;
        this._drag = null;
        canvas.classList.remove('grabbing');
        if (this.variant === 'loadout') this._spinVel = 0.15;
      };
      for (const [target, type, fn] of [
        [canvas, 'pointerdown', down], [canvas, 'pointermove', move],
        [canvas, 'pointerup', end], [canvas, 'pointercancel', end], [canvas, 'lostpointercapture', end],
        [globalThis, 'pointermove', move],
        [globalThis, 'pointerup', end], [globalThis, 'pointercancel', end], [globalThis, 'blur', end],
      ]) {
        target.addEventListener?.(type, fn);
        this._listeners.push([target, type, fn]);
      }
      return true;
    } catch (error) {
      console.warn('Lobby 3D stage unavailable', error);
      try { this.canvas?.remove?.(); } catch { /* ignore */ }
      this.renderer = null;
      return false;
    }
  }

  /** Switch presentation. Rebuilds only when the requested operator/weapon/skin actually changed. */
  show(opts = {}) {
    if (this._destroyed) return;
    const v = opts.variant || this.variant || 'lobby';
    const op = opts.operator || this.operatorId || 'vanguard';
    const w = opts.weaponId || this.weaponId || 'm4';
    const sec = opts.secondaryId || this.secondaryId || 'p226';
    const skin = opts.skinId || this.skinId || 'factory';
    const key = [v, op, w, sec, skin].join('|');
    const variantChanged = v !== this.variant;
    this.variant = v; this.operatorId = op; this.weaponId = w; this.secondaryId = sec; this.skinId = skin;
    if (!this._ensure()) return;
    const host = this._host();
    if (host && host !== this.host) {
      // The page was re-rendered: move the existing GL canvas into the fresh host slot.
      this.host = host;
      try { host.appendChild(this.canvas); } catch { /* ignore */ }
      try { this._ro?.disconnect?.(); this._ro?.observe?.(host); } catch { /* ignore */ }
    }
    if (key !== this._modelKey || variantChanged) this._build(key);
    this.active = true;
    this.canvas.style.display = '';
    this._resize();
    this._start();
  }

  hide() {
    this.active = false;
    this._drag = null;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this.canvas) this.canvas.style.display = 'none';
  }

  /** Fully release GL resources and listeners. */
  dispose() {
    this._destroyed = true;
    this.hide();
    this._clear();
    try { this._ro?.disconnect?.(); } catch { /* ignore */ }
    this._ro = null;
    for (const [target, type, fn] of this._listeners) {
      try { target.removeEventListener?.(type, fn); } catch { /* ignore */ }
    }
    this._listeners.length = 0;
    try { this.turntable?.removeFromParent?.(); } catch { /* ignore */ }
    for (const m of this._ownedMats) { try { m.dispose?.(); } catch { /* ignore */ } }
    this._ownedMats.length = 0;
    for (const m of this._stageMats) { try { m.dispose?.(); } catch { /* ignore */ } }
    this._stageMats.length = 0;
    try { this.renderer?.dispose?.(); } catch { /* ignore */ }
    // WebGLRenderer.dispose() releases its programs but does not explicitly lose the context;
    // repeatedly constructing stage previews must not exhaust the browser's WebGL context budget.
    try { this.renderer?.forceContextLoss?.(); } catch { /* context may already be gone */ }
    try { this.canvas?.remove?.(); } catch { /* ignore */ }
    this.renderer = null; this.scene = null; this.camera = null; this.canvas = null; this.host = null;
  }

  _clear() {
    for (const c of this._characters) {
      try { disposeCharacterModel(c); } catch { /* keep rebuilding the page if one cleanup fails */ }
    }
    this._characters.length = 0;
    for (const mixer of this._mixers) {
      try { mixer?.stopAllAction?.(); } catch { /* ignore */ }
    }
    this._mixers.length = 0;
    if (this.slots) while (this.slots.children.length) this.slots.remove(this.slots.children[0]);
    for (const m of this._ownedMats) { try { m.dispose?.(); } catch { /* ignore */ } }
    this._ownedMats.length = 0;
    this._weaponMats = [];
    this._weapon = null;
    this._opWrap = null;
    this._wpWrap = null;
    this._flankers = [];
  }

  _makeOperator(operatorId, team = 0, silhouette = false) {
    const tpl = this.game.charTemplate;
    if (!tpl) return null;
    const op = silhouette ? null : operatorById(operatorId);
    let ch;
    try { ch = tpl.instance(team, { operator: op }); } catch { return null; }
    const root = ch.root;
    if (!root) return null;
    root.rotation.set(0, Math.PI + (this.variant === 'room' ? 0 : 0.35), 0);
    if (silhouette) {
      // Dark rim-lit squad silhouettes flanking the room operator.
      root.traverse((o) => {
        if (!o.isMesh) return;
        const tint = (m) => {
          if (!m) return m;
          const c = m.clone(); c.userData = { ...m.userData };
          c.color?.multiplyScalar(0.22);
          if (c.emissive) { c.emissive.setRGB(0.02, 0.08, 0.14); c.emissiveIntensity = 0.4; }
          this._ownedMats.push(c);
          return c;
        };
        o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
      });
    }
    const clip = tpl.clips?.get('aim_idle') || tpl.clips?.get('idle');
    if (clip) {
      try {
        const mixer = new THREE.AnimationMixer(ch.model);
        mixer.clipAction(clip).play();
        mixer.setTime((this._mixers.length * 0.7 + 0.3));
        this._mixers.push(mixer);
      } catch { /* static pose fallback */ }
    }
    this._characters.push(ch);
    return root;
  }

  _makeWeapon(weaponId, skinId) {
    const def = WEAPONS[weaponId] || WEAPONS.m4;
    const src = this.game.gunModels?.src?.[def.model];
    const holder = new THREE.Group();
    if (!src || !src.clone) {
      // Minimal stand-in so the stage still reads while optional rigs stream in.
      const mat = new THREE.MeshStandardMaterial({ color: 0x2c3138, metalness: 0.7, roughness: 0.4 });
      this._ownedMats.push(mat);
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.11, 0.06), mat); body.position.y = 0.02; g.add(body);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.2, 0.055), mat); grip.position.set(-0.12, -0.1, 0); grip.rotation.z = 0.22; g.add(grip);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.05), mat); mag.position.set(0.06, -0.1, 0); mag.rotation.z = -0.12; g.add(mag);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 10), mat); barrel.rotation.z = Math.PI / 2; barrel.position.x = 0.52; g.add(barrel);
      holder.add(g);
      this._weapon = g;
    } else {
      const gun = src.clone(true);
      const skin = skinById(skinId);
      if (skin.id !== 'factory') {
        const cache = new Map();
        gun.traverse((o) => {
          if (!o.isMesh) return;
          const conv = (m) => {
            if (!cache.has(m)) {
              const sm = makeSkinMaterial(m, skin, { stage: 0, time: 0 });
              if (sm) { cache.set(m, sm); this._ownedMats.push(sm); this._weaponMats.push(sm); }
              else cache.set(m, null);
            }
            return cache.get(m) || m;
          };
          o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
        });
      }
      // Normalise to stage scale: bounding box longest side -> 1.2 m, centred at origin.
      gun.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gun);
      const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      const s = 1.2 / Math.max(0.01, Math.max(size.x, size.y, size.z));
      const inner = new THREE.Group(); inner.add(gun);
      gun.position.sub(center);
      inner.scale.setScalar(s);
      holder.add(inner);
      this._weapon = inner;
    }
    return holder;
  }

  _build(key) {
    this._clear();
    this._modelKey = key;
    const opWrap = new THREE.Group(), wpWrap = new THREE.Group();
    this.slots.add(opWrap, wpWrap);
    this._opWrap = opWrap; this._wpWrap = wpWrap;
    const cam = this.camera;
    const profileOp = this.game.settings?.profile?.operator;
    const mainOperator = this.variant === 'room' && operatorById(profileOp) ? profileOp : this.operatorId;

    if (this.variant === 'loadout') {
      opWrap.visible = false;
      this._wpWrap.add(this._makeWeapon(this.weaponId, this.skinId));
      wpWrap.position.set(0, 0.02, 0); wpWrap.scale.setScalar(1.28);
      cam.fov = 28; cam.position.set(0, 0.22, 3.05); cam.lookAt(0, 0.0, 0);
      this._spinVel = 0.15; this._rotateY = 0.3; this._tilt = 0.06;
      this.turntable.visible = false;
    } else if (this.variant === 'room') {
      this.turntable.visible = true;
      const center = this._makeOperator(mainOperator, 0, false);
      if (center) opWrap.add(center);
      opWrap.position.set(0, 0, 0.1); opWrap.rotation.y = 0;
      // Flanking squad + enemy silhouettes live under opWrap so _clear removes them with it.
      const l = this._makeOperator(operatorForBot(0, 1), 0, true);
      const r = this._makeOperator(operatorForBot(1, 2), 1, true);
      if (l) { l.position.set(-1.28, 0, -0.45); l.rotation.y = Math.PI - 0.5; l.scale.setScalar(0.94); opWrap.add(l); }
      if (r) { r.position.set(1.28, 0, -0.45); r.rotation.y = Math.PI + 0.5; r.scale.setScalar(0.94); opWrap.add(r); }
      cam.fov = 30; cam.position.set(0, 1.25, 4.7); cam.lookAt(0, 1.0, 0);
    } else if (this.variant === 'lobby') {
      this.turntable.visible = true;
      const opRoot = this._makeOperator(mainOperator, 0, false);
      if (opRoot) opWrap.add(opRoot);
      opWrap.position.set(0.52, 0, 0); opWrap.rotation.y = -0.28;
      this._wpWrap.add(this._makeWeapon(this.weaponId, this.skinId));
      wpWrap.position.set(-0.72, 0.02, 0.18); wpWrap.rotation.set(0, 0.95, 0.05);
      wpWrap.scale.setScalar(0.82);
      cam.fov = 30; cam.position.set(0, 1.22, 4.25); cam.lookAt(0, 0.98, 0);
    } else { // end / MVP podium
      this.turntable.visible = true;
      const opRoot = this._makeOperator(mainOperator, 0, false);
      if (opRoot) opWrap.add(opRoot);
      opWrap.position.set(-0.72, 0.06, 0); opWrap.rotation.y = 0.28;
      this._wpWrap.add(this._makeWeapon(this.weaponId, this.skinId));
      wpWrap.position.set(0.86, 0.1, 0.15); wpWrap.rotation.set(0, -0.9, 0.06); wpWrap.scale.setScalar(0.8);
      cam.fov = 30; cam.position.set(0, 1.24, 4.3); cam.lookAt(0, 1.0, 0);
    }
    cam.updateProjectionMatrix();
  }

  _start() {
    if (this._raf || !this.renderer) return;
    this._last = performance.now();
    const tick = (now) => {
      if (!this.active || !this.renderer) { this._raf = 0; return; }
      this._raf = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;
      const dt = Math.min(0.05, Math.max(0, (now - this._last) / 1000));
      this._last = now;
      this._time += dt;
      for (const m of this._mixers) m.update(dt);
      if (!this._drag) {
        // Turntable sway + inertia.
        this._rotateY += this._spinVel * dt;
        if (this.variant !== 'loadout') this._spinVel += (0.35 - this._spinVel) * Math.min(1, dt * 2);
        else this._spinVel += (0.15 - this._spinVel) * Math.min(1, dt * 3);
        this._tilt += (0.06 - this._tilt) * Math.min(1, dt * 2);
      }
      const t = this._time;
      this.turntable.rotation.y = Math.sin(t * 0.35) * 0.18;
      if (this.variant === 'loadout' && this._wpWrap) {
        this._wpWrap.rotation.set(this._tilt, this._rotateY, 0);
        this._wpWrap.position.y = 0.02 + Math.sin(t * 1.3) * 0.025;
      } else if (this.variant === 'lobby') {
        if (this._wpWrap) { this._wpWrap.rotation.y = 0.95 + Math.sin(t * 0.6) * 0.55; this._wpWrap.position.y = 0.04 + Math.sin(t * 1.4) * 0.03; }
        if (this._opWrap) this._opWrap.rotation.y = -0.28 + Math.sin(t * 0.5) * 0.22;
      } else if (this.variant === 'end' && this._wpWrap) {
        this._wpWrap.rotation.y = -0.9 + t * 0.7; this._wpWrap.position.y = 0.12 + Math.sin(t * 1.6) * 0.04;
      }
      if (this.rings) {
        this.rings[0].material.opacity = 0.65 + Math.sin(t * 2.2) * 0.2;
        this.rings[1].rotation.z = t * 0.4;
      }
      if (this._weaponMats?.length) {
        // Lobby/loadout previews show stage 1 of reactive finishes; the live game escalates 1/2/3 by kills.
        const skin = skinById(this.skinId);
        const stage = reactiveStage(skin, 1);
        updateSkinUniforms(this._weaponMats, { time: t, stage });
      }
      try { this.renderer.render(this.scene, this.camera); } catch { /* context lost; static background remains */ }
    };
    this._raf = requestAnimationFrame(tick);
  }
}
