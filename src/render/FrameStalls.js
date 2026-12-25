import { FrameGpuSamples } from './GpuTimer.js';
import { AssetTiming } from './AssetTiming.js';

const LIMIT = 16;
const LONG_FRAME_MS = 50;
const ms = (t) => Math.round(t * 10) / 10;
const WINDOW = 600;
const STAGES = ['playerAndMatch', 'bots', 'navigation', 'worldPhysics',
  'cameraAndVisibility', 'hands', 'effects', 'hudAndSettings'];
const NEXT = Object.fromEntries(STAGES.map((name, i) => [name, STAGES[i + 1] ?? 'render']));

function sendCounters(g, worker) {
  const { programs, memory, render } = g.renderer.renderer.info;
  const { w, h } = g.renderer.internalSize;
  worker.postMessage({
    softwareRendererDetected: g.renderer.gpuInfo?.software ?? null,
    w, h, programs: programs?.length, textures: memory?.textures, geometries: memory?.geometries,
    calls: render.calls, triangles: render.triangles, heapBytes: performance.memory?.usedJSHeapSize,
  });
}

// The last three marker codes are reserved for synchronous menu work.
// Disarm before returning to the browser, even on errors. Paused callbacks
// have no active frame, so reset() alone would leave the worker armed.
const preparation = { loadoutCompile: 5, shaderUniforms: 6, rosterSetup: 7 };
export function watchPreparation(game, phase, work) {
  const timing = game.perf?.timing, worker = timing?.watch;
  if (!worker || timing.start != null || !game.paused || document.hidden ||
      game._benchRunning || window.__qaFixedDt != null || window.__qaSkipRender) return work();
  sendCounters(game, worker);
  worker.postMessage(game.frame * 8 + preparation[phase]);
  try { return work(); } finally { worker.postMessage(-1); }
}

// Close a frame at the next live callback. Its interval belongs to the work
// that preceded the gap, even when the simulation step was clamped.
export class FrameStalls {
  constructor(game) {
    this.game = game;
    this.stages = {};
    this.gpu = new FrameGpuSamples(game.renderer?.gpuTimer);
    this.assets = new AssetTiming();
    // Keep live pacing independent of the 50 ms stall threshold. Reuse
    // these records across matches and sort only on a report request.
    this.samples = Array.from({ length: WINDOW }, () => ({}));
    this.newMatch();
    // Keep the ordinary frame report usable if workers are unavailable.
    if (typeof Worker !== 'undefined') {
      try {
        const worker = new Worker(new URL('./HangWorker.js', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data: { historical, ...data } }) => {
          this.lastHang = data;
          this.game.menu?.refreshTiming?.();
          // The worker can also deliver a previous session's saved report
          // or a later response. Only probe a wait we can still observe.
          if (historical || data.phase !== 'waitingForFrame' || data.response || data.frame === this.probedFrame ||
              !(data.at >= this.watchSince && data.observedGapMs >= 5000)) return;
          const end = this.end ?? this.firstWait;
          const current = () => this.watch === worker && end != null && (this.end ?? this.firstWait) === end
            && performance.now() - end >= 5000
            && data.frame === this.frame && data.frame === game.frame
            && this.lastHang.at === data.at && !this.lastHang.response
            && game.started && !game.paused && !game._benchRunning && !document.hidden
            && window.__qaFixedDt == null && !window.__qaSkipRender;
          if (current()) {
            this.probedFrame = data.frame;
            this.onFrameWait?.(current);
          }
        };
        worker.onerror = () => { worker.terminate(); this.watch = null; };
        this.watch = worker;
        window.addEventListener('pagehide', () => this.reset());
        document.addEventListener('freeze', () => this.reset());
      } catch { /* Worker creation may be blocked by browser policy. */ }
    }
  }

  newMatch() {
    this.matchStartMs = this.lastFrameEndMs = performance.now();
    this.watchSince = Date.now();
    this.probedFrame = null;
    // Setup can change the pending mode before a launch is confirmed.
    this.mode = this.game.mode?.key;
    // Keep the boot-time classification without including a device identifier.
    this.softwareRendererDetected = this.game.renderer?.gpuInfo?.software ?? null;
    this.history = [];
    this.firstShot = null;
    this.firstScope = this.scopeDrawFrame = this.scopeResizeFrame = null;
    this.next = 0;
    this.worst = null;
    this.frames = this.elapsed = this.peak = this.slow = this.severe = 0;
    this.over33 = 0;
    this.lastOutput = this.lastBudget = undefined;
    this.gpu.clear();
    this.reset();
  }

  get records() {
    return this.history.slice(this.next).concat(this.history.slice(0, this.next));
  }

  // Record only a confirmed local action, once per match. Repeated input,
  // a blocked action or another actor's effects must not start this window.
  markFirstShot() {
    if (this.firstShot || this.start == null || this.renderStart != null) return;
    const frame = this.game.frame;
    this.firstShot = { frame, atMs: ms(performance.now()), frames: [] };
    this.gpu.begin(this.game.settings?.gpuSampling === true, frame);
  }

  // Timestamp the first real lens pass, framed marker or overlay reveal. Keep recording
  // which later frames draw the world again, including half-rate refreshes.
  markScope(type, resized = false) {
    if (this.start == null || this.renderStart != null) return;
    const frame = this.game.frame;
    if (type === 'lens') this.scopeDrawFrame = frame;
    if (resized) this.scopeResizeFrame = frame;
    if (this.firstScope) return;
    this.firstScope = { type, frame, atMs: ms(performance.now()), frames: [] };
    this.gpu.begin(this.game.settings?.gpuSampling === true, frame, 'scope');
  }

  scopeState() {
    if (!this.scopeType) return null;
    return { type: this.scopeType, progress: +this.scopeProgress.toFixed(3),
      overlayVisible: this.overlayVisible, lensDrawn: this.scopeDrawFrame === this.frame,
      lensResized: this.scopeResizeFrame === this.frame, lensSize: this.lensSize };
  }

  reset() {
    this.gpu.interrupt();
    if (this.start != null || this.firstWait != null) this.watch?.postMessage(-1);
    this.nextCounters = 0;
    this.start = this.renderStart = this.end = this.firstWait = null;
  }

  // On Play or wake there is no completed sample to monitor yet.
  // Keep this wait separate so it cannot count as a rendered frame.
  watchFirstFrame() {
    const g = this.game;
    if (!this.watch || this.start != null || this.firstWait != null || !g.started ||
        g.match?.state !== 'live' || g.paused || g._benchRunning || g.recovery?.blocked ||
        document.hidden || window.__qaFixedDt != null || window.__qaSkipRender) return;
    this.frame = g.frame;
    this.probedFrame = null;
    this.firstWait = performance.now();
    this.watchSince = Date.now();
    this.watch.postMessage(g.frame * 8 + 4);
  }

  pacing() {
    const n = Math.min(WINDOW, this.frames);
    if (n < 10) return null;
    const count = Math.ceil(n / 10);
    const slow = this.samples.slice(0, n).sort((a, b) => b.frameMs - a.frameMs).slice(0, count);
    const mean = key => slow.reduce((total, s) => total + s[key], 0) / count;
    const cutoff = slow.at(-1).frameMs;
    const average = mean('frameMs');
    return {
      frames: n, slowFrames: count,
      p10Fps: cutoff > 0 ? ms(1000 / cutoff) : null, p90Ms: ms(cutoff),
      slowest10: {
        fps: average > 0 ? ms(1000 / average) : null, meanMs: ms(average),
        updateMs: ms(mean('updateMs')), renderMs: ms(mean('renderMs')), gapMs: ms(mean('gapMs')),
        updateStagesMs: Object.fromEntries(STAGES.map(key => [key, ms(mean(key))])),
      },
    };
  }

  // Capture game state now, before a later menu change or respawn. Export
  // only timing and rendering counters. Never serialize settings or inputs.
  report() {
    const recent = this.records;
    const stalls = this.worst && !recent.includes(this.worst) ? [this.worst, ...recent] : recent;
    return {
      softwareRendererDetected: this.softwareRendererDetected,
      mode: this.mode, frames: this.frames, elapsedMs: ms(this.elapsed),
      meanMs: this.frames ? ms(this.elapsed / this.frames) : null,
      pacing: this.pacing(),
      peakMs: this.frames ? ms(this.peak) : null,
      atLeast33ms: this.over33, gpuTiming: this.gpu.summary(),
      renderBudget: this.lastBudget, outputSize: this.lastOutput && [this.lastOutput.w, this.lastOutput.h],
      atLeast50ms: this.slow, atLeast250ms: this.severe,
      firstShot: this.firstShot && { ...this.firstShot, frames: this.firstShot.frames.slice() },
      firstScope: this.firstScope && { ...this.firstScope, frames: this.firstScope.frames.slice() },
      worst: this.worst, recent,
      assetTiming: this.assets.report(this.matchStartMs, this.lastFrameEndMs, stalls),
      lastUnresponsiveFrame: this.lastHang,
    };
  }

  begin() {
    this.phase = 'frame timing';
    const g = this.game;
    if (!g.started || g.paused || document.hidden || g._benchRunning ||
        window.__qaFixedDt != null || window.__qaSkipRender) return this.reset();
    const now = performance.now();
    if (this.end != null) {
      this.lastFrameEndMs = now;
      const duration = now - this.start;
      const sample = this.samples[this.frames % WINDOW];
      sample.frameMs = duration;
      sample.updateMs = this.renderStart - this.start;
      sample.renderMs = this.end - this.renderStart;
      sample.gapMs = now - this.end;
      // Presentation can trail submission by several frames. Preserve these
      // samples even when they fall below the long-frame threshold.
      const shot = this.firstShot, scope = this.firstScope;
      const nearShot = shot && this.frame >= shot.frame && this.frame < shot.frame + 4;
      const nearScope = scope && this.frame >= scope.frame && this.frame < scope.frame + 8;
      if (nearShot || nearScope) {
        const entry = { frame: this.frame, frameMs: ms(duration), updateMs: ms(sample.updateMs),
          renderMs: ms(sample.renderMs), gapMs: ms(sample.gapMs), programDelta: this.programs - this.beforePrograms };
        if (nearShot) shot.frames.push(entry);
        if (nearScope) scope.frames.push({ ...entry, scope: this.scopeState() });
      }
      for (let i = 0; i < STAGES.length; i++) sample[STAGES[i]] = this.stages[STAGES[i]] ?? 0;
      this.frames++;
      this.elapsed += duration;
      if (duration >= 33) this.over33++;
      if (duration >= LONG_FRAME_MS) {
        this.slow++;
        if (duration >= 250) this.severe++;
        const record = {
          frame: this.frame, atMs: ms(this.start), frameMs: ms(duration),
          updateMs: ms(this.renderStart - this.start), renderMs: ms(this.end - this.renderStart),
          gapMs: ms(now - this.end), renderScale: this.scale, resized: this.resized,
          probeReadPending: this.probeReadPending,
          programs: this.programs, programDelta: this.programs - this.beforePrograms,
          size: [this.w, this.h], draws: this.draws, triangles: this.triangles,
          updateStagesMs: { ...this.stages },
        };
        if (this.scopeType) record.scope = this.scopeState();
        if (duration > this.peak) this.worst = record;
        this.history[this.next] = record;
        this.next = (this.next + 1) % LIMIT;
      }
      this.peak = Math.max(this.peak, duration);
    }
    // Numeric markers keep per-frame messages small. Detailed graphics
    // counters are sampled at most once a second, off the GPU query path.
    if (this.watch) {
      this.marker = (g.frame + 1) * 8;
      this.watch.postMessage(this.marker);
      if (now >= this.nextCounters) {
        this.nextCounters = now + 1000;
        sendCounters(g, this.watch);
      }
    }
    this.firstWait = null;
    this.start = this.stageStart = now;
    this.renderStart = this.end = null;
    this.gpu.begin(g.settings?.gpuSampling === true);
    this.beforePrograms = g.renderer.renderer.info.programs?.length ?? 0;
    this.width = g.renderer.internalSize.w;
    this.height = g.renderer.internalSize.h;
  }

  // The same sequence runs on every live frame, including spectator frames.
  // Reuse the scratch object until a long interval actually needs a copy.
  stage(name) {
    this.phase = NEXT[name];
    if (this.start == null || this.renderStart != null || this.end != null) return;
    const now = performance.now();
    this.stages[name] = ms(now - this.stageStart);
    this.stageStart = now;
    if (this.watch) {
      if (name === 'navigation') this.watch.postMessage(this.marker + 1);
      if (name === 'worldPhysics') this.watch.postMessage(this.marker + 2);
    }
  }

  render() {
    this.phase = 'render';
    // Manual updates between callbacks must not overwrite a completed sample.
    if (this.start != null && this.end == null) {
      this.stage('hudAndSettings');
      this.renderStart = this.stageStart;
      this.watch?.postMessage(this.marker + 3);
    }
  }

  finish() {
    const g = this.game;
    this.gpu.end(g.frame);
    if (this.renderStart == null || g.paused || !g.started) {
      // A live Range reset can clear the sample in the middle of update.
      this.reset();
      this.watchFirstFrame();
      return;
    }
    this.end = performance.now();
    this.frame = g.frame;
    const aim = g.viewmodel?.rig?.aim;
    this.scopeProgress = g.currentWeapon?.adsT ?? 0;
    this.scopeType = g.player?.alive && this.scopeProgress > 0
      ? (aim?.lens ? 'lens' : aim?.framed ? 'framed' : aim?.overlay ? 'overlay' : null) : null;
    this.overlayVisible = !!g.hud?._scopeOn;
    this.lensSize = this.scopeType === 'lens' ? g.viewmodel.scopeRT.width : null;
    // The read can finish during the gap before the next callback.
    this.probeReadPending = !!g.viewmodel?._probeBusy;
    this.lastOutput = g.renderer.outputSize;
    this.lastBudget = g.settings?.renderBudget;
    const size = g.renderer.internalSize;
    this.w = size.w;
    this.h = size.h;
    this.scale = size.scale;
    this.resized = size.w !== this.width || size.h !== this.height;
    const { programs, render } = g.renderer.renderer.info;
    this.programs = programs?.length ?? 0;
    this.draws = render.calls;
    this.triangles = render.triangles;
    this.watch?.postMessage(this.marker + 4);
  }
}
