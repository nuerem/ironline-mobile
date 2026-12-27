/**
 * Call of Forces v2 cinematic loading flow.
 *
 * Two phases share #loading:
 *   1. Brand splash — skippable, 1.2–1.8s, "CALL OF FORCES" + MOBILE badge + CREATED BY GAB + laser sweep.
 *   2. Boot screen — Ken Burns backdrop, capped ember/dust canvas, rotating reticle, beveled progress
 *      bar with spark head, stage labels, tabular percentage, sheen and cycling tips (~3.5s).
 * Finishing flashes and zooms the overlay away in 450ms, then unmounts the canvas and listeners.
 *
 * Every DOM lookup is optional so headless QA stubs (`{ querySelector: () => ({}) }`) still boot.
 */

const STAGES = [
  'INITIALIZING ENGINE',
  'LOADING WEAPONS & SKINS',
  'EQUIPPING OPERATORS',
  'COMPILING SHADERS',
  'PREPARING AUDIO',
  'READY TO DEPLOY',
];

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

export class LoadingScreen {
  constructor(root, opts = {}) {
    this.root = root || null;
    this.onSfx = typeof opts.onSfx === 'function' ? opts.onSfx : null;
    this.canAnimate = !!(root && root.classList && typeof document !== 'undefined' &&
      typeof document.createElement === 'function' && typeof requestAnimationFrame === 'function' &&
      typeof window !== 'undefined' && typeof window.addEventListener === 'function');
    const q = (sel) => {
      try { return root?.querySelector?.(sel) ?? null; } catch { return null; }
    };
    this.el = {
      fill: q('.ls-fill'), spark: q('.ls-spark'), pct: q('.ls-pct'), stage: q('.ls-stage'),
      msg: q('.msg'), tip: q('.tip'), tag: q('.tag'), stageEl: q('.ls-stage-wrap'),
      canvas: q('.ls-particles'),
    };
    this._progress = 0;
    this._shown = 0;
    this._stage = -1;
    this._splashDone = null;
    this._splashCleanup = null;
    this._raf = 0;
    this._tipTimer = 0;
    this._tips = [];
    this._tipIndex = 0;
    this._embers = [];
    this._canvasStop = null;
    this._destroyed = false;
    this._finishTimer = 0;
    this.setStageLabel('INITIALIZING ENGINE');
  }

  setText(key, text) {
    const el = this.el[key];
    if (el && 'textContent' in el) el.textContent = String(text ?? '');
  }

  setMeta({ tag, tips } = {}) {
    if (tag) this.setText('tag', tag);
    if (Array.isArray(tips) && tips.length) {
      this._tips = tips.slice();
      this._tipIndex = (Math.random() * this._tips.length) | 0;
      this.setText('tip', 'TIP · ' + this._tips[this._tipIndex]);
    }
  }

  setStageLabel(label) {
    this.setText('stage', label);
  }

  _phase(name) {
    try { this.root?.setAttribute?.('data-phase', name); } catch { /* stub */ }
    try { this.root?.classList?.add?.('ls-' + name); } catch { /* stub */ }
  }

  // ------------------------------------------------------------- splash
  /** Show the brand splash. Resolves in 1.2–1.8s, or immediately on tap / key / click. */
  playSplash({ duration = 1500, fast = false } = {}) {
    if (!this.canAnimate || fast) {
      this._phase('boot');
      return Promise.resolve();
    }
    this._phase('splash');
    const ms = Math.min(1800, Math.max(1200, Number(duration) || 1500));
    return new Promise((resolve) => {
      let done = false;
      const finish = (viaSkip) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        if (viaSkip) { try { this.onSfx?.('select'); } catch { /* audio locked */ } }
        this._phase('boot');
        resolve();
      };
      const onKey = (e) => { if (!e?.repeat) finish(true); };
      const onPointer = () => finish(true);
      const cleanup = () => {
        window.removeEventListener('pointerdown', onPointer, true);
        window.removeEventListener('touchstart', onPointer, true);
        window.removeEventListener('click', onPointer, true);
        window.removeEventListener('keydown', onKey, true);
        this._splashCleanup = null;
      };
      this._splashCleanup = cleanup;
      window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
      window.addEventListener('touchstart', onPointer, { capture: true, passive: true });
      window.addEventListener('click', onPointer, { capture: true, passive: true });
      window.addEventListener('keydown', onKey, { capture: true });
      const timer = setTimeout(() => finish(false), ms);
      try { this.onSfx?.('boot'); } catch { /* audio locked until gesture */ }
    });
  }

  // ------------------------------------------------------------- boot
  startBoot({ reducedMotion = false } = {}) {
    if (!this.canAnimate || this._destroyed) return;
    this._phase('boot');
    if (this._tips.length) {
      clearInterval(this._tipTimer);
      this._tipTimer = setInterval(() => {
        if (this._destroyed || !this._tips.length) return;
        this._tipIndex = (this._tipIndex + 1) % this._tips.length;
        const el = this.el.tip;
        if (el) {
          el.classList?.remove?.('tip-in');
          void el.offsetWidth;
          el.textContent = 'TIP · ' + this._tips[this._tipIndex];
          el.classList?.add?.('tip-in');
        }
      }, 3500);
    }
    if (!reducedMotion) this._startEmbers();
  }

  _startEmbers() {
    const canvas = this.el.canvas;
    if (!canvas || typeof canvas.getContext !== 'function') return;
    let ctx = null;
    try { ctx = canvas.getContext('2d'); } catch { ctx = null; }
    if (!ctx) return;
    const DPR = Math.min(1.5, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1) || 1);
    let w = 0, h = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect?.();
      w = Math.max(1, Math.round(rect?.width || window.innerWidth || 360));
      h = Math.max(1, Math.round(rect?.height || window.innerHeight || 640));
      canvas.width = Math.round(w * DPR);
      canvas.height = Math.round(h * DPR);
      ctx.setTransform?.(DPR, 0, 0, DPR, 0, 0);
    };
    resize();
    // Hard cap particle count so low-end phones stay at 60fps during boot.
    const COUNT = Math.min(42, Math.max(18, Math.round((w * h) / 26000)));
    const rnd = (a, b) => a + Math.random() * (b - a);
    const spawn = (fresh) => ({
      x: rnd(0, w), y: fresh ? rnd(0, h) : h + rnd(4, 40),
      vx: rnd(-8, 8), vy: rnd(-26, -10), r: rnd(0.7, 2.4),
      life: rnd(0.35, 1), age: fresh ? rnd(0, 1) : 0, hue: Math.random() < 0.72 ? 38 : 192,
    });
    this._embers = Array.from({ length: COUNT }, () => spawn(true));
    let last = performance.now();
    let acc = 0;
    const frame = (now) => {
      if (this._destroyed) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      acc += dt;
      ctx.clearRect(0, 0, w, h);
      for (const p of this._embers) {
        p.age += dt * 0.42;
        p.x += p.vx * dt + Math.sin((now * 0.001 + p.y * 0.01)) * 5 * dt;
        p.y += p.vy * dt;
        if (p.age >= p.life || p.y < -10) Object.assign(p, spawn(false));
        const a = Math.sin(Math.min(1, p.age / p.life) * Math.PI) * 0.55;
        ctx.beginPath?.();
        ctx.fillStyle = `hsla(${p.hue}, 100%, ${p.hue === 38 ? 62 : 70}%, ${a.toFixed(3)})`;
        ctx.arc?.(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill?.();
      }
      // Keep the draw rate ~30fps: embers are ambient and GPU composited above.
      if (acc >= 1 / 30) acc = 0;
      this._raf = requestAnimationFrame(frame);
    };
    this._canvasStop = () => {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
      this._embers = [];
      try { ctx.clearRect(0, 0, w, h); } catch { /* context gone */ }
    };
    this._raf = requestAnimationFrame(frame);
  }

  _stageIndexFor(p, label) {
    const l = String(label || '').toLowerCase();
    if (p >= 1) return 5;
    if (l.includes('compil') || l.includes('shader')) return 3;
    if (l.includes('character') || l.includes('operator') || l.includes('roster')) return 2;
    if (l.includes('audio') || l.includes('sound')) return 4;
    if (p < 0.08) return 0;
    if (p < 0.72) return 1;
    if (p < 0.84) return 2;
    if (p < 0.95) return 3;
    return 4;
  }

  /** Real init progress (0..1) from Game.init → bar, spark, percent, stage label. */
  setProgress(p, label) {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0));
    this._progress = clamped;
    const shown = Math.max(this._shown, clamped * 100);
    this._shown = shown;
    const pct = Math.round(shown);
    if (this.el.fill?.style) this.el.fill.style.transform = `scaleX(${(shown / 100).toFixed(4)})`;
    if (this.el.spark?.style) this.el.spark.style.transform = `translate3d(${Math.min(100, Math.max(0, shown)).toFixed(2)}%, 0, 0)`;
    this.setText('pct', `${pct}%`);
    if (pct >= 100) this.root?.classList?.add?.('ls-full');
    if (label) {
      const clean = String(label).split('/').pop();
      if (clean && !/^ready$/i.test(clean)) this.setText('msg', clean.replace(/\.(glb|gltf|jpg|png|hdr|ogg|webp)$/i, ''));
    }
    const idx = this._stageIndexFor(clamped, label);
    if (idx !== this._stage) {
      this._stage = idx;
      this.setStageLabel(STAGES[idx]);
      try {
        this.el.stageEl?.classList?.remove?.('stage-swap');
        void this.el.stageEl?.offsetWidth;
        this.el.stageEl?.classList?.add?.('stage-swap');
      } catch { /* stub */ }
    }
  }

  fail(message) {
    this.stopAnimations();
    const text = 'Failed to load: ' + (message || 'unknown error');
    this.setText('msg', text);
    try { this.root?.setAttribute?.('data-phase', 'failed'); } catch { /* stub */ }
  }

  stopAnimations() {
    clearInterval(this._tipTimer);
    this._tipTimer = 0;
    clearTimeout(this._finishTimer);
    this._finishTimer = 0;
    try { this._canvasStop?.(); } catch { /* ignore */ }
    this._canvasStop = null;
    try { this._splashCleanup?.(); } catch { /* ignore */ }
  }

  /** Flash + zoom reveal (450ms), then unmount the overlay and its particle canvas. */
  finish({ fast = false } = {}) {
    if (this._destroyed) return Promise.resolve();
    if (!this.canAnimate || fast) {
      this.setProgress(1, 'Ready');
      this.destroy();
      return Promise.resolve();
    }
    this.setProgress(1, 'Ready');
    this.stopAnimations();
    return new Promise((resolve) => {
      this._phase('reveal');
      try { this.root?.classList?.add?.('ls-reveal'); } catch { /* stub */ }
      try { this.onSfx?.('deploy'); } catch { /* ignore */ }
      this._finishTimer = setTimeout(() => {
        this._finishTimer = 0;
        this.destroy();
        resolve();
      }, 450);
    });
  }

  /** Immediately remove the overlay without the reveal animation. */
  remove() {
    this.destroy();
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.stopAnimations();
    try { this.root?.remove?.(); } catch { /* stub */ }
    this.root = null;
    this.el = {};
  }
}

/**
 * Match-start VS / Map Briefing card: map name, mode + ranked badge, squad card and a fast
 * loading bar that hands off to the FPS spawn. Resolves when the card fades out (~1.45s).
 */
export function showMatchBriefing(info = {}) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) {
    return Promise.resolve();
  }
  const modeName = String(info.modeName || 'TEAM DEATHMATCH').toUpperCase();
  const mapName = String(info.mapName || 'DEPOT COMPOUND').toUpperCase();
  const ranked = !!info.ranked;
  const rank = info.rankName ? `${info.rankName}${info.rankDivision ? ' ' + info.rankDivision : ''}` : '';
  const squad = Array.isArray(info.squad) && info.squad.length ? info.squad.slice(0, 5) : [{ name: 'GAB', operator: 'VANGUARD', me: true }];
  const allies = squad.map((m) => `<span class="bf-op${m.me ? ' me' : ''}"><i style="--oc:${m.accent || '#ffb347'}">${(m.operator || 'OP').slice(0, 2)}</i><b>${escapeText(m.name || 'OPERATOR')}</b><small>${escapeText(m.operator || '')}</small></span>`).join('');
  const enemies = Array.from({ length: squad.length }, (_, i) => `<span class="bf-op enemy"><i style="--oc:#ff5a6a">OP</i><b>HOSTILE ${i + 1}</b><small>${escapeText(info.enemyDifficulty || 'REGULAR')}</small></span>`).join('');
  const el = document.createElement('div');
  el.className = 'briefing' + (info.reducedMotion ? ' no-motion' : '');
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `<div class="bf-card">
    <div class="bf-map">
      <span class="bf-kicker">MAP BRIEFING · DEPOT SECTOR</span>
      <b class="bf-mapname">${escapeText(mapName)}</b>
      <div class="bf-tags">
        <span class="bf-tag mode">${escapeText(modeName)}</span>
        <span class="bf-tag ${ranked ? 'ranked' : 'casual'}">${ranked ? `RANKED${rank ? ' · ' + escapeText(rank.toUpperCase()) : ''}` : 'CASUAL'}</span>
        <span class="bf-tag">${Number(info.size) || 6}v${Number(info.size) || 6}</span>
      </div>
    </div>
    <div class="bf-squads">
      <div class="bf-side ally"><h4>FRIENDLY SQUAD</h4><div class="bf-ops">${allies}</div></div>
      <span class="bf-vs" aria-hidden="true">VS</span>
      <div class="bf-side hostile"><h4>HOSTILE FORCE</h4><div class="bf-ops">${enemies}</div></div>
    </div>
    <div class="bf-progress"><i></i></div>
    <div class="bf-foot"><span>HOT DROP INTO THE COURTYARD</span><b>DEPLOYING</b></div>
  </div>`;
  document.body.appendChild(el);
  void el.offsetWidth;
  el.classList.add('on');
  const life = info.reducedMotion ? 500 : 1450;
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      el.removeEventListener('pointerdown', finish);
      el.classList.add('out');
      setTimeout(() => { try { el.remove(); } catch { /* ignore */ } resolve(); }, info.reducedMotion ? 0 : 320);
    };
    const timer = setTimeout(finish, life);
    el.addEventListener('pointerdown', finish, { passive: true });
  });
}

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
