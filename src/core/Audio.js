import * as THREE from 'three';

const clamp01 = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
};
const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const clampPos = (v) => Math.min(10000, Math.max(-10000, finite(v, 0)));

/** Small deterministic PRNG so the procedural score is identical on every launch. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * WebAudio engine.
 *
 * Signal flow (Call of Forces v2):
 *   samples / synth voices / ambience -> sfx bus (gain) -> muffleLP -> masterGain -> limiter -> destination
 *   UI cues                            -> ui bus  (gain) -> muffleLP -> masterGain -> limiter -> destination
 *   procedural music (2D only)         -> music bus (gain) -> masterGain ------------> limiter -> destination
 *
 * Music is a single looping AudioBufferSourceNode wired straight into the 2D
 * music bus. It never passes a PannerNode or the AudioListener, so camera moves,
 * world position and distance attenuation can never silence or relocate it.
 * The music source is created once and survives background suspend/resume.
 */
export class Audio {
  constructor(volume = 0.8, timing) {
    this.timing = timing;
    this.ctx = null;
    this._resumePending = 0;
    this.buffers = new Map();
    this._rings = new Map();
    this._pendingActions = new Map();
    this._heldActions = [];
    this._actionEnded = e => this._pendingActions.delete(e.currentTarget);
    this.listener = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, -1), up: new THREE.Vector3(0, 1, 0) };
    this.volume = clamp01(volume, 0.8);
    this.musicVolume = 0.55;
    this.sfxVolume = 1;
    this.uiVolume = 0.85;
    this.musicEnabled = true;
    this._noise = null;
    this._musicSrc = null;
    this._musicBuffer = null;
    this._ambientOn = false;
    this._ambientSrcs = [];
    // Voice budget for world-positioned voices (local / first-person cues bypass it).
    this.voiceBudget = 30;
    this.voiceRate = 26;
    this._vTokens = this.voiceBudget;
    this._vTime = null;
  }

  init() {
    if (this.ctx) return;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    let ctx;
    try { ctx = new Ctor({ latencyHint: 'interactive' }); }
    catch { ctx = new Ctor(); }
    this.ctx = ctx;
    this._decoder = null; // In-flight decodes keep their own reference.

    // Master chain: masterGain -> limiter (DynamicsCompressor) -> destination.
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -6; this.comp.knee.value = 12; this.comp.ratio.value = 8;
    this.comp.attack.value = 0.003; this.comp.release.value = 0.18;
    this.muffleLP = ctx.createBiquadFilter();
    this.muffleLP.type = 'lowpass'; this.muffleLP.frequency.value = 20000; this.muffleLP.Q.value = 0.5;
    this.muffleLP.connect(this.master).connect(this.comp).connect(ctx.destination);
    this._muffle = 0;

    // 2D music bus: musicGainNode -> masterGainNode -> DynamicsCompressorNode -> destination.
    this.music = ctx.createGain();
    this.music.gain.value = this.musicEnabled ? this.musicVolume : 0;
    this.music.connect(this.master);

    // SFX / UI sub-buses pass through the muffle filter (low-health / concussion).
    this.sfx = ctx.createGain(); this.sfx.gain.value = this.sfxVolume; this.sfx.connect(this.muffleLP);
    this.uiBus = ctx.createGain(); this.uiBus.gain.value = this.uiVolume; this.uiBus.connect(this.muffleLP);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.2, 2.8);
    this.reverbGain = ctx.createGain(); this.reverbGain.gain.value = 0.45;
    this.reverb.connect(this.reverbGain).connect(this.muffleLP);
    this._noise = this._noiseBuffer(2);

    // Start the 2D score before the ambient bed so the looping music source is the
    // first long-lived buffer source built during init (never positional).
    this._startMusic();
    this.ambient();
  }

  // ------------------------------------------------------------------ buses
  setVolume(v) { this.volume = clamp01(v, this.volume); if (this.master) this.master.gain.value = this.volume; }
  setMusicVolume(v) {
    this.musicVolume = clamp01(v, this.musicVolume);
    if (this.music) this.music.gain.value = this.musicEnabled ? this.musicVolume : 0;
  }
  setSfxVolume(v) { this.sfxVolume = clamp01(v, this.sfxVolume); if (this.sfx) this.sfx.gain.value = this.sfxVolume; }
  setUiVolume(v) { this.uiVolume = clamp01(v, this.uiVolume); if (this.uiBus) this.uiBus.gain.value = this.uiVolume; }
  setMusicEnabled(on) {
    this.musicEnabled = !!on;
    if (this.music) this.music.gain.value = this.musicEnabled ? this.musicVolume : 0;
  }
  setBusVolumes({ master, music, sfx, ui, musicEnabled } = {}) {
    if (master !== undefined) this.setVolume(master);
    if (music !== undefined) this.setMusicVolume(music);
    if (sfx !== undefined) this.setSfxVolume(sfx);
    if (ui !== undefined) this.setUiVolume(ui);
    if (musicEnabled !== undefined) this.setMusicEnabled(musicEnabled);
  }

  // ------------------------------------------------------------------ music
  /** Build a dark tactical score loop (D minor, 100 BPM, 16 beats) into one stereo AudioBuffer. */
  _buildMusicLoop() {
    const ctx = this.ctx, sr = ctx.sampleRate || 44100;
    const bpm = 100, beats = 16, beat = 60 / bpm, dur = beats * beat;
    const frames = Math.max(1, Math.round(dur * sr));
    const buf = ctx.createBuffer(2, frames, sr);
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    const TAU = Math.PI * 2;
    const rnd = seeded(0x0c0ffee);
    const add = (start, length, freq, gain, opt = {}) => {
      const { wave = 'sine', pan = 0, atk = 0.005, rel = 0.08, decay = 0, sweepTo = 0, detune = 0 } = opt;
      const s0 = Math.round(start * sr);
      const nOn = Math.max(1, Math.round(length * sr));
      const nTot = Math.max(1, Math.round((length + rel) * sr));
      const aN = Math.max(1, Math.round(atk * sr));
      const rN = Math.max(1, Math.round(rel * sr));
      const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
      const f0 = freq * (1 + detune), ratio = sweepTo ? sweepTo / freq : 1;
      let phase = 0;
      for (let i = 0; i < nTot; i++) {
        const t = i / sr;
        let f = sweepTo ? f0 * Math.pow(ratio, Math.min(1, t / length)) : f0;
        phase += TAU * f / sr;
        let s;
        if (wave === 'saw') s = Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.28 * Math.sin(3 * phase) + 0.15 * Math.sin(4 * phase) + 0.08 * Math.sin(5 * phase);
        else if (wave === 'tri') { const x = ((phase / TAU) % 1 + 1) % 1; s = 4 * Math.abs(x - 0.5) - 1; }
        else if (wave === 'sq') s = Math.sin(phase) + Math.sin(3 * phase) / 3 + Math.sin(5 * phase) / 5;
        else if (wave === 'noise') s = rnd() * 2 - 1;
        else s = Math.sin(phase);
        let env = 1;
        if (i < aN) env = i / aN;
        if (i > nOn) env = Math.max(0, 1 - (i - nOn) / rN);
        if (decay > 0) env *= Math.exp(-t / decay);
        const v = s * gain * env;
        const idx = ((s0 + i) % frames + frames) % frames;
        L[idx] += v * gl; R[idx] += v * gr;
      }
    };
    // Four-bar progression: Dm - Bb - F - C (two bars each would be 8 bars; one bar each = 4 bars).
    const bars = [
      [73.42, 146.83, 174.61, 220.00],
      [58.27, 116.54, 146.83, 174.61],
      [87.31, 130.81, 174.61, 220.00],
      [65.41, 130.81, 164.81, 196.00],
    ];
    const barLen = 4 * beat;
    for (let b = 0; b < 4; b++) {
      const t0 = b * barLen, ch = bars[b];
      // Sub drone + warm detuned pad.
      add(t0, barLen - 0.1, ch[0], 0.12, { wave: 'sine', atk: 0.12, rel: 0.6 });
      ch.forEach((f, i) => add(t0, barLen - 0.15, f, i === 0 ? 0.045 : 0.032, {
        wave: i === 0 ? 'saw' : 'tri', atk: 0.35, rel: 0.7, pan: [-0.45, 0.35, -0.2, 0.5][i], detune: i % 2 ? 0.0025 : -0.002,
      }));
      // Driving eighth-note bass pulse.
      for (let e = 0; e < 8; e++) {
        const acc = e % 2 === 0;
        add(t0 + e * beat * 0.5, acc ? 0.26 : 0.16, ch[0], acc ? 0.15 : 0.085, { wave: 'tri', decay: acc ? 0.18 : 0.1, rel: 0.04, pan: 0 });
      }
      // Tactical percussion: kick on beats 1/3 (+syncopation), tom/noise on 2/4, hats on 8ths.
      for (const k of [0, 1.5, 2, 2.75, 3.5]) add(t0 + k * beat, 0.16, 130, 0.25, { wave: 'sine', sweepTo: 40, decay: 0.09, rel: 0.05 });
      for (const s of [1, 3]) {
        add(t0 + s * beat, 0.07, 190, 0.075, { wave: 'tri', sweepTo: 95, decay: 0.05, rel: 0.04, pan: 0.1 });
        add(t0 + s * beat, 0.05, 1, 0.035, { wave: 'noise', decay: 0.025, rel: 0.02, pan: -0.15 });
      }
      for (let h = 0; h < 8; h++) add(t0 + h * beat * 0.5, 0.012, 1, h % 2 ? 0.014 : 0.02, { wave: 'noise', decay: 0.018, rel: 0.01, pan: h % 2 ? 0.32 : -0.28 });
      // Sparse minor arpeggio with a quiet off-beat echo.
      const motif = b % 2 === 0 ? [1, 2, 3, 2, 1, 3, 2, 1] : [3, 2, 1, 2, 3, 1, 2, 3];
      for (let a = 0; a < 8; a++) {
        const f = ch[motif[a]] * 2;
        const at = t0 + a * beat * 0.5;
        const pan = a % 2 ? 0.45 : -0.45;
        add(at, 0.16, f, a % 4 === 0 ? 0.036 : 0.026, { wave: 'tri', decay: 0.14, rel: 0.14, pan });
        add(at + beat * 0.75, 0.12, f, 0.012, { wave: 'tri', decay: 0.1, rel: 0.12, pan: -pan });
      }
    }
    // Soft-clip and normalise so the limiter stays in its clean range.
    let peak = 1e-6;
    for (let i = 0; i < frames; i++) { peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
    const norm = 0.82 / peak;
    for (let i = 0; i < frames; i++) { L[i] = Math.tanh(L[i] * norm * 1.1); R[i] = Math.tanh(R[i] * norm * 1.1); }
    return buf;
  }

  _startMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.music || this._musicSrc) return;
    try {
      this._musicBuffer ||= this._buildMusicLoop();
      const src = ctx.createBufferSource();
      src.buffer = this._musicBuffer;
      src.loop = true;
      src.connect(this.music); // strictly 2D: musicGain -> masterGain -> limiter -> destination
      this._musicSrc = src;
      src.onended = () => { if (this._musicSrc === src) this._musicSrc = null; };
      src.start(0);
    } catch (error) {
      console.warn('Procedural music unavailable', error);
      this._musicSrc = null;
    }
  }

  /** Restart the 2D score if its looping source was ever released (e.g. context recycle). */
  restartMusic() {
    if (!this.ctx) return;
    if (this._musicSrc) {
      // Keep exactly one active music source.
      try { this._musicSrc.onended = null; this._musicSrc.stop(); } catch { /* already stopped */ }
      try { this._musicSrc.disconnect(); } catch { /* ignore */ }
      this._musicSrc = null;
    }
    this._startMusic();
  }

  // ------------------------------------------------------------------ mixing
  /**
   * Muffle the mix (0..1). `dt` decays transient holds from explosions.
   * Called every frame with the persistent level (low health).
   */
  setMuffle(level, dt = 0) {
    if (!this.ctx) return;
    this._muffleHold = Math.max(0, (this._muffleHold || 0) - dt);
    const transient = this._muffleHold > 0 ? this._muffleShock : (this._muffleShock = Math.max(0, (this._muffleShock || 0) - dt * 0.6));
    const m = Math.min(1, Math.max(0, Math.max(level, transient || 0)));
    // Let the effect expire with the simulation even if the audio clock stops.
    if (!this.running || Math.abs(m - this._muffle) < 0.005) return;
    this._muffle = m;
    const f = 20000 * Math.pow(350 / 20000, m);
    this.muffleLP.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.05);
  }

  /** Concussion: muffle + tinnitus ring, scaled by intensity 0..1. */
  concussion(k) {
    if (!this.running || !(k > 0.05)) return;
    this._muffleShock = Math.max(this._muffleShock || 0, Math.min(0.95, k));
    this._muffleHold = 0.35 + k * 0.6;
    if (k > 0.35) {
      const ctx = this.ctx, t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 3900 + Math.random() * 400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05 * k, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5 + k * 1.8);
      this._rings.set(o, g.gain);
      o.onended = () => this._rings.delete(o);
      // The tinnitus ring bypasses the muffle filter, but stays under master volume.
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 3.6);
    }
  }

  // A stopped audio clock still accepts sources and scheduled parameters.
  // Drop new events before building their graphs so they cannot pile up.
  get running() { return this.ctx?.state === 'running'; }

  // Background/native pause: drop queued action cues and freeze the Web Audio clock
  // so nothing keeps playing or scheduling while the app is hidden. The music
  // source is never stopped: resuming the context continues the same loop.
  suspend() {
    this.pausePendingActions();
    const ctx = this.ctx;
    if (ctx?.state === 'running') {
      try { Promise.resolve(ctx.suspend()).catch(() => {}); } catch { /* context unavailable */ }
    }
  }

  async resume() {
    const state = this.ctx?.state;
    if (state !== 'suspended' && state !== 'interrupted') return;
    // A browser may leave resume pending across a system interruption. Give
    // a later gesture one more chance without queueing a request per input.
    if (this._resumePending >= 2 || (this._resumePending && performance.now() < this._retryResumeAt)) return;
    this._resumePending++;
    this._retryResumeAt = performance.now() + 5000;
    try {
      await this.ctx.resume();
    } catch {
      // Keep gameplay available and allow another gesture to retry.
    } finally {
      this._resumePending--;
    }
  }

  _noiseBuffer(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  _impulse(sec, decay) {
    const ctx = this.ctx, len = ctx.sampleRate * sec;
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // Early reflections cluster + diffuse tail.
        const er = i < ctx.sampleRate * 0.08 && Math.random() < 0.004 ? 2 : 1;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * er;
      }
    }
    return b;
  }

  async load(name, url) {
    // Relative asset paths keep working from the Capacitor bundle and any subpath.
    const path = this.timing && String(url).replace(/^\.\/assets\//, '');
    const finish = this.timing?.begin('audioLoad', path);
    let decoded;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      const arr = await res.arrayBuffer();
      // Share one decoder before the user gesture. Only its sample rate
      // matters for decodeAudioData, since we never render an offline mix.
      const ctx = this.ctx || (this._decoder ??= new OfflineAudioContext(2, 1, 44100));
      decoded = this.timing?.begin('audioDecode', path);
      const buf = await ctx.decodeAudioData(arr);
      decoded?.();
      if (!this.buffers.has(name)) this.buffers.set(name, []);
      this.buffers.get(name).push(buf);
      finish?.();
    } catch (e) {
      decoded?.(false);
      finish?.(false);
      console.warn('audio load failed', name, url, e);
    }
  }

  has(name) { return this.buffers.has(name); }

  /** Reset the AudioListener from a camera pose with finite, normalised orientation vectors. */
  updateListener(camera) {
    if (!this.running || !camera) return;
    try {
      camera.getWorldPosition(this.listener.pos);
      camera.getWorldDirection(this.listener.fwd);
    } catch { /* malformed camera */ }
    const p = this.listener.pos, f = this.listener.fwd, u = this.listener.up;
    p.set(clampPos(p.x), clampPos(p.y), clampPos(p.z));
    if (!Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.z) || f.lengthSq() < 1e-10) f.set(0, 0, -1);
    else f.normalize();
    // Camera up = world up rotated by the camera's orientation.
    if (camera.quaternion && Number.isFinite(camera.quaternion.x) && Number.isFinite(camera.quaternion.w)) {
      u.set(0, 1, 0).applyQuaternion(camera.quaternion);
    } else u.set(0, 1, 0);
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y) || !Number.isFinite(u.z)) u.set(0, 1, 0);
    // Keep up orthogonal to forward (avoid a degenerate listener basis when looking straight up/down).
    const d = u.dot(f);
    u.addScaledVector(f, -d);
    if (u.lengthSq() < 1e-8) {
      u.set(0, 1, 0);
      if (Math.abs(f.y) > 0.98) u.set(0, 0, 1);
      u.addScaledVector(f, -u.dot(f));
    }
    u.normalize();
    const L = this.ctx.listener;
    if (!L) return;
    if (L.positionX) {
      const t = finite(this.ctx.currentTime, 0);
      L.positionX.setValueAtTime(p.x, t); L.positionY.setValueAtTime(p.y, t); L.positionZ.setValueAtTime(p.z, t);
      L.forwardX.setValueAtTime(f.x, t); L.forwardY.setValueAtTime(f.y, t); L.forwardZ.setValueAtTime(f.z, t);
      L.upX.setValueAtTime(u.x, t); L.upY.setValueAtTime(u.y, t); L.upZ.setValueAtTime(u.z, t);
    } else if (L.setPosition) {
      L.setPosition(p.x, p.y, p.z);
      L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  _takeVoice() {
    const now = finite(this.ctx?.currentTime, 0);
    if (this._vTime == null) { this._vTime = now; this._vTokens = this.voiceBudget; }
    const dt = Math.max(0, now - this._vTime);
    this._vTime = now;
    this._vTokens = Math.min(this.voiceBudget, this._vTokens + dt * this.voiceRate);
    if (this._vTokens < 1) return false;
    this._vTokens -= 1;
    return true;
  }

  // Output node chain for a sound at a world position (null => 2D / first person).
  _out(pos, gain = 1, opts = {}) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = finite(gain, 1);
    // World voices share a token-bucket budget so overlapping far gunfire cannot
    // schedule hundreds of panners. Local / first-person / UI cues always play.
    if (pos && !opts.critical && !this._takeVoice()) {
      g.gain.value = 0;
      return g;
    }
    let node = g;
    if (pos) {
      const px = clampPos(pos.x), py = clampPos(pos.y), pz = clampPos(pos.z);
      const dist = Math.max(0, Math.min(20000, finite(pos.distanceTo ? pos.distanceTo(this.listener.pos) : 0, 0)));
      if (typeof ctx.createPanner === 'function') {
        const pan = ctx.createPanner();
        pan.panningModel = 'HRTF';
        pan.distanceModel = 'inverse';
        pan.refDistance = Math.max(0.1, finite(opts.ref, 4));
        pan.rolloffFactor = Math.max(0, finite(opts.rolloff, 1.1));
        pan.maxDistance = 400;
        if (pan.positionX) {
          pan.positionX.value = px; pan.positionY.value = py; pan.positionZ.value = pz;
        } else if (pan.setPosition) pan.setPosition(px, py, pz);
        // Air absorption: far sounds lose highs.
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = Math.min(18000, Math.max(900, 18000 - dist * 160));
        g.connect(lp).connect(pan);
        node = pan;
        const delay = Math.min(dist / 343, 1.9);
        if (delay > 0.02 && typeof ctx.createDelay === 'function') {
          // This voice's delay is fixed. Leave a little room for rounding
          // without reserving two seconds of delay line for every sound.
          const d = ctx.createDelay(delay + 0.01);
          d.delayTime.value = delay;
          pan.connect(d);
          node = d;
        }
      }
    }
    node.connect(opts.bus === 'ui' && this.uiBus ? this.uiBus : this.sfx);
    if (opts.reverb !== 0) {
      const rs = ctx.createGain();
      rs.gain.value = Math.max(0, finite(opts.reverb ?? 0.35, 0.35));
      node.connect(rs).connect(this.reverb);
    }
    return g;
  }

  play(name, { pos = null, volume = 1, pitch = 1, pitchVar = 0.06, reverb, ref, rolloff, when = 0, actionActive = null, bus = 'sfx' } = {}) {
    if (!this.running) return null;
    const list = this.buffers.get(name);
    if (!list) return null;
    const buffer = list[(Math.random() * list.length) | 0];
    const rate = Math.max(0.05, pitch * (1 + (Math.random() * 2 - 1) * pitchVar));
    return this._playSample(buffer, rate, this._out(pos, volume, { reverb, ref, rolloff, bus }), when, actionActive);
  }

  _playSample(buffer, rate, output, when, actionActive) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.connect(output);
    const start = this.ctx.currentTime + when;
    src.start(start);
    if (actionActive && when > 0) {
      this._pendingActions.set(src, { start, output, actionActive });
      src.addEventListener('ended', this._actionEnded, { once: true });
    }
    return src;
  }

  // Sources are single-use. Keep the selected sample, pitch, output graph and
  // remaining delay, without suspending the context used by the menu.
  pausePendingActions() {
    if (!this._pendingActions.size) return;
    const now = this.ctx.currentTime;
    for (const [src, { start, output, actionActive }] of this._pendingActions) {
      if (start <= now) continue;
      src.removeEventListener('ended', this._actionEnded);
      this._pendingActions.delete(src);
      this._heldActions.push({ buffer: src.buffer, rate: src.playbackRate.value, output, when: start - now, actionActive });
      src.stop();
    }
  }

  // Run after this tick's input and simulation. A slot change on the
  // resume tick can cancel the old animation before any cue should start.
  updatePendingActions() {
    if (this._pendingActions.size) {
      for (const [src, cue] of this._pendingActions) {
        if (cue.actionActive() || cue.start <= this.ctx.currentTime) continue;
        src.removeEventListener('ended', this._actionEnded);
        this._pendingActions.delete(src);
        src.stop();
      }
    }
    if (!this._heldActions.length) return;
    if (!this.running) {
      // Only cues explicitly paused with the match may survive an interruption.
      // A change of action during the outage still cancels its old cues.
      for (let i = this._heldActions.length - 1; i >= 0; i--) {
        if (!this._heldActions[i].actionActive()) this._heldActions.splice(i, 1);
      }
      return;
    }
    for (const { buffer, rate, output, when, actionActive } of this._heldActions) {
      if (actionActive()) this._playSample(buffer, rate, output, when, actionActive);
    }
    this._heldActions.length = 0;
  }

  // Web Audio runs independently of the match clock. Cancel future action
  // cues from the old life, letting already audible sounds finish naturally.
  cancelPendingActions() {
    this._heldActions.length = 0;
    for (const [src, { start }] of this._pendingActions) {
      src.removeEventListener('ended', this._actionEnded);
      if (start > this.ctx.currentTime) src.stop();
    }
    this._pendingActions.clear();

    // A reset can interrupt several overlapping concussion sounds. Fade
    // these briefly to avoid a discontinuity, leaving the rest of the mix alone.
    this._muffleHold = this._muffleShock = 0;
    if (this.muffleLP) this.setMuffle(0);
    for (const [source, gain] of this._rings) {
      const now = this.ctx.currentTime;
      if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
      else gain.cancelScheduledValues(now);
      gain.linearRampToValueAtTime(0, now + 0.01);
      source.stop(now + 0.01);
    }
    this._rings.clear();
  }

  _noiseSrc(t, dur) {
    const s = this.ctx.createBufferSource();
    s.buffer = this._noise;
    s.start(t, Math.random() * 1.5, dur + 0.05);
    return s;
  }

  _env(gainNode, t, a, peak, d, curve = 'exp') {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(peak, t + a);
    if (curve === 'exp') g.exponentialRampToValueAtTime(0.0001, t + a + d);
    else g.linearRampToValueAtTime(0, t + a + d);
  }

  /**
   * Procedural gunshot. profile: { punch (Hz), crack (Hz), body, tail, mech, suppressed, volume }
   */
  gunshot(profile, pos = null) {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const sup = profile.suppressed;
    const out = this._out(pos, (profile.volume ?? 1) * (sup ? 0.35 : 1), {
      reverb: sup ? 0.12 : 0.5, ref: sup ? 2 : 6, rolloff: sup ? 1.6 : 0.9, critical: !pos,
    });
    const v = 1 + (Math.random() - 0.5) * 0.08;

    // 1) Transient snap.
    const n1 = this._noiseSrc(t, 0.03);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = sup ? 1800 : 3000;
    const g1 = ctx.createGain(); this._env(g1, t, 0.0005, sup ? 0.5 : 1.2, 0.025);
    n1.connect(hp).connect(g1).connect(out);

    // 2) Low punch: pitch-dropping sine + sub.
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime((profile.punch ?? 140) * 2.2 * v, t);
    o.frequency.exponentialRampToValueAtTime((profile.punch ?? 140) * 0.45, t + 0.12);
    const g2 = ctx.createGain(); this._env(g2, t, 0.002, (profile.body ?? 1) * (sup ? 0.6 : 1.4), 0.16);
    o.connect(g2).connect(out); o.start(t); o.stop(t + 0.3);

    // 3) Noise crack / body.
    const n3 = this._noiseSrc(t, 0.4);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime((profile.crack ?? 1400) * v, t);
    bp.frequency.exponentialRampToValueAtTime((profile.crack ?? 1400) * 0.35, t + 0.25);
    bp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = sup ? 2200 : 12000;
    const g3 = ctx.createGain(); this._env(g3, t, 0.001, sup ? 0.6 : 1.6, (profile.tail ?? 0.25) * (sup ? 0.5 : 1));
    n3.connect(bp).connect(lp).connect(g3).connect(out);

    // 4) Mechanical action clack (bolt / slide), always heard locally.
    if (!pos && profile.mech !== 0) {
      const tm = t + (profile.mechDelay ?? 0.035);
      const n4 = this._noiseSrc(tm, 0.05);
      const bp4 = ctx.createBiquadFilter(); bp4.type = 'bandpass'; bp4.frequency.value = 3200 * v; bp4.Q.value = 6;
      const g4 = ctx.createGain(); this._env(g4, tm, 0.001, 0.35 * (profile.mech ?? 1), 0.04);
      n4.connect(bp4).connect(g4).connect(out);
    }
  }

  // Short metallic foley: magazine out/in, bolt, etc.
  click(type = 'mag', pos = null, vol = 1) {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const presets = {
      magOut: [[900, 4, 0.08, 0.5], [2600, 8, 0.03, 0.35]],
      magIn: [[700, 3, 0.06, 0.7], [3400, 10, 0.025, 0.5]],
      bolt: [[1800, 6, 0.05, 0.6], [4200, 12, 0.03, 0.5], [600, 2, 0.08, 0.4, 0.07]],
      empty: [[5200, 14, 0.02, 0.4]],
      switch: [[3800, 10, 0.015, 0.3]],
      shell: [[5200, 20, 0.12, 0.08], [7400, 25, 0.08, 0.05, 0.03]],
      pump: [[1100, 4, 0.07, 0.6], [2200, 6, 0.05, 0.5, 0.12], [900, 4, 0.06, 0.5, 0.14]],
      equip: [[1500, 3, 0.1, 0.25], [3200, 6, 0.04, 0.2, 0.06]],
      cloth: [[700, 0.6, 0.18, 0.12]],
      ads: [[900, 0.8, 0.1, 0.08]],
    };
    const layers = presets[type] || presets.magIn;
    const out = this._out(pos, vol, { reverb: 0.15, ref: 1.5, critical: !pos });
    for (const [f, q, d, a, off = 0] of layers) {
      const tt = t + off;
      const n = this._noiseSrc(tt, d);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (0.95 + Math.random() * 0.1); bp.Q.value = q;
      const g = ctx.createGain(); this._env(g, tt, 0.001, a, d);
      n.connect(bp).connect(g).connect(out);
    }
  }

  footstep(pos, surface = 'concrete', vol = 1) {
    if (!this.running) return;
    if (this.has('step_' + surface)) return this.play('step_' + surface, { pos, volume: vol, reverb: 0.1, ref: 2 });
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const out = this._out(pos, vol * 0.5, { reverb: 0.08, ref: 2, critical: !pos });
    const f = { concrete: 900, metal: 2400, wood: 500, dirt: 350, gravel: 1500 }[surface] || 900;
    const n = this._noiseSrc(t, 0.12);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (0.8 + Math.random() * 0.4); bp.Q.value = surface === 'metal' ? 5 : 1.2;
    const g = ctx.createGain(); this._env(g, t, 0.004, 0.6, surface === 'gravel' ? 0.14 : 0.07);
    n.connect(bp).connect(g).connect(out);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.06);
    const g2 = ctx.createGain(); this._env(g2, t, 0.002, 0.35, 0.07);
    o.connect(g2).connect(out); o.start(t); o.stop(t + 0.12);
  }

  impact(pos, surface = 'concrete') {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const out = this._out(pos, 0.7, { reverb: 0.2, ref: 2, rolloff: 1.4 });
    const f = { concrete: 2200, metal: 3800, wood: 900, dirt: 600, flesh: 400, glass: 5000 }[surface] || 2000;
    const n = this._noiseSrc(t, 0.1);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = surface === 'metal' ? 9 : 1.5;
    const g = ctx.createGain(); this._env(g, t, 0.001, 0.8, surface === 'metal' ? 0.25 : 0.08);
    n.connect(bp).connect(g).connect(out);
    if (surface === 'metal') {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 2800 + Math.random() * 1500;
      const g2 = ctx.createGain(); this._env(g2, t, 0.001, 0.12, 0.3);
      o.connect(g2).connect(out); o.start(t); o.stop(t + 0.35);
    }
  }

  // Supersonic crack + whizz when a round passes near the listener.
  whiz(pos) {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const out = this._out(pos, 0.5, { reverb: 0.05, ref: 1 });
    const n = this._noiseSrc(t, 0.15);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
    bp.frequency.setValueAtTime(5000, t); bp.frequency.exponentialRampToValueAtTime(1200, t + 0.14);
    const g = ctx.createGain(); this._env(g, t, 0.01, 0.7, 0.13);
    n.connect(bp).connect(g).connect(out);
  }

  ui(type) {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const out = this._out(null, 1, { reverb: 0, bus: 'ui' });
    const tone = (f, at, d, a, wave = 'sine') => {
      const o = ctx.createOscillator(); o.type = wave; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + at, 0.001, a, d);
      o.connect(g).connect(out); o.start(t + at); o.stop(t + at + d + 0.05);
    };
    const smp = (name, volume, pitch = 1, pitchVar = 0.03, when = 0) => this.play(name, { volume, pitch, pitchVar, reverb: 0, when, bus: 'ui' });
    // Hit confirms: a crisp sampled tick + a short synthetic "plink" body so it cuts through gunfire.
    if (type === 'hit') {
      if (!smp('ui_tick', 0.6, 1.15, 0.05)) tone(2600, 0, 0.05, 0.18, 'square');
      tone(1750, 0, 0.035, 0.07, 'triangle');
    } else if (type === 'headshot') {
      smp('ui_tick', 0.7, 1.35, 0.03);
      tone(4100, 0, 0.16, 0.09, 'sine'); tone(6150, 0.004, 0.12, 0.04, 'sine');
    } else if (type === 'kill') {
      // Heavy confirm: sub thud + metallic double chime (CoD-style "kill" tick).
      smp('kill_thud', 0.55, 0.85, 0.05);
      smp('ui_tick', 0.7, 0.9, 0.02);
      tone(1320, 0.0, 0.11, 0.12, 'triangle'); tone(1980, 0.055, 0.22, 0.1, 'triangle');
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.16);
      const g = ctx.createGain(); this._env(g, t, 0.002, 0.45, 0.16); o.connect(g).connect(out); o.start(t); o.stop(t + 0.25);
    } else if (type === 'headkill') {
      this.ui('kill');
      tone(4100, 0.0, 0.2, 0.08, 'sine'); tone(6150, 0.01, 0.16, 0.035, 'sine');
    } else if (type === 'medal') { if (!smp('ui_medal', 0.28, 1, 0.01)) tone(1600, 0, 0.12, 0.12, 'triangle'); }
    else if (type === 'streak') { if (!smp('ui_streak', 0.4, 1, 0)) tone(900, 0, 0.3, 0.15, 'triangle'); }
    else if (type === 'click') { if (!smp('ui_click', 0.5, 1, 0.04)) tone(1400, 0, 0.03, 0.1, 'square'); }
    else if (type === 'hover') { if (!smp('ui_hover', 0.18, 1, 0.06)) tone(900, 0, 0.02, 0.05); }
    else if (type === 'deploy') { if (!smp('ui_deploy', 0.5, 1, 0)) { tone(440, 0, 0.2, 0.1, 'triangle'); tone(660, 0.09, 0.3, 0.1, 'triangle'); } }
    else if (type === 'hurt') {
      const n = this._noiseSrc(t, 0.2);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400;
      const g = ctx.createGain(); this._env(g, t, 0.003, 0.9, 0.18);
      n.connect(lp).connect(g).connect(out);
    }
  }

  /** Escalating elimination chime (level 1..5) layered over the standard kill confirm. */
  killChime(level = 1, headshot = false) {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const out = this._out(null, 1, { reverb: 0, bus: 'ui' });
    const steps = [0, 2, 4, 7, 9, 12, 14, 16];
    const base = 880 * (1 + Math.min(4, Math.max(0, level - 1)) * 0.06);
    const n = 2 + Math.min(4, Math.max(0, level));
    for (let i = 0; i < n; i++) {
      const f = base * Math.pow(2, (steps[i % steps.length] + (headshot ? 2 : 0)) / 12);
      const o = ctx.createOscillator(); o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = f;
      const g = ctx.createGain();
      const at = t + i * 0.045;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(0.06 + Math.min(0.05, level * 0.012), at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.28 + level * 0.03);
      o.connect(g).connect(out); o.start(at); o.stop(at + 0.5);
    }
  }

  /** Low-health heartbeat (lub-dub). */
  heartbeat(vol = 1) {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    const out = this._out(null, 0.5 * vol, { reverb: 0 });
    for (const [off, f, a] of [[0, 62, 1], [0.16, 54, 0.7]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f * 1.6, t + off); o.frequency.exponentialRampToValueAtTime(f, t + off + 0.05);
      const g = ctx.createGain(); this._env(g, t + off, 0.008, a, 0.14);
      o.connect(g).connect(out); o.start(t + off); o.stop(t + off + 0.25);
    }
  }

  explosion(pos) {
    if (!this.running) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.001;
    // Sampled crunch + low-frequency boom, with the synth layer as a long tail.
    this.play('expl_crunch', { pos, volume: 1.6, pitch: 0.8, pitchVar: 0.08, reverb: 0.7, ref: 12, rolloff: 0.6 });
    this.play('expl_low', { pos, volume: 1.8, pitch: 0.9, pitchVar: 0.05, reverb: 0.5, ref: 14, rolloff: 0.5 });
    const out = this._out(pos, this.has('expl_crunch') ? 1.1 : 2.2, { reverb: 0.8, ref: 10, rolloff: 0.7, critical: !pos });
    const n = this._noiseSrc(t, 1.8);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(6000, t); lp.frequency.exponentialRampToValueAtTime(120, t + 1.6);
    const g = ctx.createGain(); this._env(g, t, 0.003, 1.8, 1.6);
    n.connect(lp).connect(g).connect(out);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(25, t + 0.8);
    const g2 = ctx.createGain(); this._env(g2, t, 0.004, 2.0, 0.9);
    o.connect(g2).connect(out); o.start(t); o.stop(t + 1);
  }

  // Low ambient bed: distant wind (fades with muffle; one instance only).
  ambient() {
    if (this._ambientOn || !this.ctx) return;
    this._ambientOn = true;
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this._noise; n.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
    const g = ctx.createGain(); g.gain.value = 0.05;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lg = ctx.createGain(); lg.gain.value = 160;
    lfo.connect(lg).connect(lp.frequency);
    n.connect(lp).connect(g).connect(this.muffleLP);
    n.start(); lfo.start();
    this._ambientSrcs.push(n, lfo);
  }
}
