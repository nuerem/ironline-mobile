import { tr } from '../ui/i18n.js';
import { QUALITY_PRESETS } from './Renderer.js';

/**
 * Built-in graphics benchmark (render owner). Settings → "Run graphics benchmark".
 *
 * A fixed camera tour (5 standard views, slow pan each, ADS with a magnified optic on the last one so the scope PiP
 * renders) is replayed once per step. Each step changes features on top of the player's current settings
 * (Renderer.bench overrides), waits for shaders to compile and the frame time to settle, then measures:
 *   - frame intervals (mean, median, p95, p99, peak), slow frames and fps,
 *   - main-thread ms inside game.update (simulation + GL submission; a GPU→CPU sync stall shows up here),
 *   - GPU ms per pass via EXT_disjoint_timer_query_webgl2 when available,
 *   - draw calls across the full update, including probe and scope passes, plus shader-program count.
 * Results: an on-screen table with "Copy results" (plain-text table for pasting into a bug report).
 */

const VIEWS = [
  { name: 'courtyard', pos: [0, 0, 20], yaw: 0.3, pitch: 0.02 },
  { name: 'sun', pos: [2, 0, -8], yaw: 2.68, pitch: 0.06 },
  { name: 'warehouse', pos: [13, 0, -35], yaw: 1.57, pitch: 0.12 },
  { name: 'containers', pos: [37, 0, 4], yaw: 0.1, pitch: 0.03 },
  { name: 'scope', pos: [0, 0.1, 10], yaw: 0.15, pitch: 0.02, ads: true },
];

const ALL_OFF = {
  ao: null, godRays: 0, bloom: false, lens: false, shadow: 0, probe: 0, vmShadow: 0, lights: 2, pip: 0,
  unify: 'off', fog: false, renderScale: 0.5, smaa: false, particles: false,
};

export const BENCH_STEPS = [
  { name: 'Baseline (current settings)', o: {} },
  { name: 'No N8AO (ambient occlusion)', o: { ao: null } },
  { name: 'No god rays', o: { godRays: 0 } },
  { name: 'No bloom / lens', o: { bloom: false, lens: false } },
  { name: 'Shadows off', o: { shadow: 0 } },
  { name: 'Shadow map 1024', o: { shadow: 1024 } },
  { name: 'Shadow map 1024 + 1-tap PCF', o: { shadow: 1024, pcfLite: true } },
  { name: 'No light probe / viewmodel sun shadow', o: { probe: 0, vmShadow: 0 } },
  { name: 'Light pool 2', o: { lights: 2 } },
  { name: 'No scope PiP', o: { pip: 0 }, requiresPiP: true },
  { name: 'Material cohesion (applyUnify) off', o: { unify: 'off' } },
  { name: 'Material cohesion lite', o: { unify: 'lite' } },
  { name: 'Fog shader off', o: { fog: false } },
  { name: 'Render scale 0.5', o: { renderScale: 0.5 } },
  { name: 'SMAA off', o: { smaa: false } },
  { name: 'Transparent particles off', o: { particles: false } },
  { name: 'Data-texture upload ring ON (A/B)', o: { uploadRing: true } },
  { name: 'Low preset features', o: { ...QUALITY_PRESETS[0] } },
  { name: 'Everything above off', o: ALL_OFF },
];

// Friendly labels and visual-clarity costs for the feature passes. `clarity` is the fraction of
// visual quality a toggle costs relative to the baseline (0 = free, 1 = destroys the look). The
// benchmark never recommends a configuration below MIN_CLARITY even if it posts the highest fps.
const STEP_META = {
  'No N8AO (ambient occlusion)': { feature: 'N8AO ambient occlusion', toggle: 'Ambient occlusion', overrides: { ao: null }, clarity: 0.08 },
  'No god rays': { feature: 'God rays', toggle: 'God rays', overrides: { godRays: 0 }, clarity: 0.07 },
  'No bloom / lens': { feature: 'Bloom & lens flare', toggle: 'Bloom', overrides: { bloom: false, lens: false }, clarity: 0.12 },
  'Shadows off': { feature: 'Dynamic shadows', toggle: 'Shadows', overrides: { shadow: 0 }, clarity: 0.22 },
  'Shadow map 1024': { feature: 'Large shadow map', toggle: 'Shadows', overrides: { shadow: 1024 }, clarity: 0.05 },
  'Shadow map 1024 + 1-tap PCF': { feature: 'Soft five-tap shadow filtering', toggle: 'Shadows', overrides: { shadow: 1024, pcfLite: true }, clarity: 0.07 },
  'No light probe / viewmodel sun shadow': { feature: 'Viewmodel light probe & sun shadow', toggle: 'Viewmodel probe', overrides: { probe: 0, vmShadow: 0 }, clarity: 0.04 },
  'Light pool 2': { feature: 'Extra point lights (6 → 2)', toggle: 'Light pool', overrides: { lights: 2 }, clarity: 0.05 },
  'No scope PiP': { feature: 'Scope picture-in-picture', toggle: 'Scope PiP', overrides: { pip: 0 }, clarity: 0.10 },
  'Material cohesion (applyUnify) off': { feature: 'Material cohesion', toggle: 'Material cohesion', overrides: { unify: 'off' }, clarity: 0.10, skip: true },
  'Material cohesion lite': { feature: 'Full material cohesion', toggle: 'Material cohesion', overrides: { unify: 'lite' }, clarity: 0.05 },
  'Fog shader off': { feature: 'Distance fog', toggle: 'Fog', overrides: { fog: false }, clarity: 0.10, skip: true },
  'Render scale 0.5': { feature: 'High render resolution', toggle: 'Render scale', overrides: { renderScale: 0.5 }, clarity: 0.22, skip: true },
  'SMAA off': { feature: 'SMAA anti-aliasing', toggle: 'SMAA', overrides: { smaa: false }, clarity: 0.20, skip: true },
  'Transparent particles off': { feature: 'Transparent particles', toggle: 'Particles', overrides: { particles: false }, clarity: 0.12, skip: true },
  'Data-texture upload ring ON (A/B)': { feature: 'Data-texture upload ring', toggle: 'Upload ring', overrides: { uploadRing: true }, clarity: 0 },
  'Low preset features': { feature: 'Low preset', toggle: 'Quality', preset: 0, clarity: 0.30, presetCandidate: true },
  'Everything above off': { feature: 'Everything off', toggle: 'All extras', preset: 0, clarity: 0.80, allOff: true },
};
const MIN_CLARITY = 0.45;
const UPSCALING_LABEL = { off: 'Off', quality: 'FSR Quality', balanced: 'FSR Balanced', performance: 'FSR Performance', dynamic: 'FSR Dynamic' };
const PRESET_NAMES = ['Low', 'Medium', 'High', 'Ultra'];

const rate = x => Number.isFinite(x) ? x : 0;
const round1 = x => Math.round(x * 10) / 10;
const meanOf = (r) => r && r.frames > 0 && Number.isFinite(r.ms) && r.ms > 0 ? r.ms : null;

/** Stable FPS score: rewards sustained P10 FPS, low P95 frame time and fewer slow frames. */
function stabilityScore(r) {
  const fps = rate(r.fps), p10 = r.p10Fps != null ? rate(r.p10Fps) : fps;
  const slow = r.frames ? rate(r.over50) / r.frames : 0;
  return fps * 0.55 + p10 * 0.45 - (r.p95 ? Math.min(12, rate(r.p95) / 1000 * 60) : 0) - slow * fps * 0.35;
}

function effectiveToggleList(rec, current) {
  const preset = QUALITY_PRESETS[rec.quality] ?? QUALITY_PRESETS[0];
  const f = { ...preset, ...(rec.gfxOverrides || {}) };
  const upscaling = rec.apply?.upscaling ?? current.upscaling ?? 'off';
  const renderScale = rec.apply?.renderScale ?? current.renderScale ?? 1;
  return {
    quality: PRESET_NAMES[rec.quality] || 'Low',
    upscaling,
    fsr: UPSCALING_LABEL[upscaling] || UPSCALING_LABEL.off,
    renderScale: Math.round((Number(renderScale) || 1) * 100),
    shadows: f.shadow > 0 ? `${f.shadow} · ${f.pcfLite ? '1-tap PCF' : 'PCF'}` : 'Off',
    ao: f.ao ? `N8AO ${f.ao}` : 'Off',
    bloom: f.bloom ? 'On' : 'Off',
    targetFps: 60,
  };
}

/**
 * Analyze completed benchmark passes and choose the best sustained-FPS configuration that keeps
 * enough visual clarity (no "everything off" recommendation unless nothing else works — and still
 * never below the clarity floor). Pure and side-effect free for QA.
 */
export function analyzeBenchmark(out, current = {}) {
  const steps = Array.isArray(out?.steps) ? out.steps : [];
  const base = steps[0];
  const baseMs = meanOf(base);
  if (!baseMs) return null;
  const baselineFps = rate(base.fps);
  const byName = new Map();
  for (const r of steps) if (meanOf(r)) byName.set(r.name, r);
  const upscaling = current.upscaling && current.upscaling !== undefined ? current.upscaling : 'off';
  const renderScale = Number.isFinite(Number(current.renderScale)) ? Number(current.renderScale) : 1;
  const quality = Number.isInteger(current.quality) ? Math.max(0, Math.min(3, current.quality)) : 2;
  const currentUp = UPSCALING_LABEL[upscaling] || upscaling;

  // Rank the individual passes so the two heaviest costs can be called out explicitly.
  const deltas = [];
  for (const r of steps.slice(1)) {
    const meta = STEP_META[r.name];
    if (!meta || !meanOf(r)) continue;
    const savedMs = baseMs - r.ms;
    deltas.push({ name: r.name, feature: meta.feature, toggle: meta.toggle, savedMs, pct: savedMs / baseMs * 100, fpsDelta: rate(r.fps) - baselineFps });
  }
  deltas.sort((a, b) => b.savedMs - a.savedMs);

  const candidates = [];
  const add = (c) => {
    const r = c.measured;
    if (!meanOf(r) || rate(r.fps) <= 0) return;
    const gainFps = rate(r.fps) - baselineFps;
    const score = stabilityScore(r) * (1 - 0.55 * c.clarityCost);
    candidates.push({ ...c, gainFps, score });
  };

  // 1) Current settings (baseline).
  add({
    id: 'baseline', label: 'Current settings', kind: 'baseline', quality, measured: base,
    clarityCost: 0, apply: {}, gfxOverrides: null,
    summary: `Keep ${PRESET_NAMES[quality] || 'current'} quality with your current toggles.`,
    toggles: (() => {
      const f = { ...QUALITY_PRESETS[quality], ...(current.gfxOverrides || {}) };
      return {
        quality: PRESET_NAMES[quality] || 'Current', upscaling, fsr: currentUp, renderScale: Math.round(renderScale * 100),
        shadows: f.shadow > 0 ? `${f.shadow} · ${f.pcfLite ? '1-tap PCF' : 'PCF'}` : 'Off',
        ao: f.ao ? `N8AO ${f.ao}` : 'Off', bloom: f.bloom ? 'On' : 'Off', targetFps: 60,
      };
    })(),
  });

  // 2) Measured Low preset pass (the clarity-preserving winner on almost every phone).
  const lowStep = byName.get('Low preset features');
  if (lowStep) {
    const apply = {
      quality: 0, qualityAuto: false, adaptiveLevel: 0, upscaling, upscalingAuto: false,
      renderScale, targetFps: 60, gfxOverrides: null,
    };
    add({
      id: 'low', label: 'Low (Best High FPS)', kind: 'low', quality: 0, measured: lowStep, clarityCost: 0.30,
      apply, gfxOverrides: null,
      summary: 'Low preset measured fastest while keeping SMAA, bloom, fog and particle effects.',
    });
  }

  // 3) Measured "Everything above off" shows the ceiling; only selected when Low is absent or fails to improve.
  const allOffStep = byName.get('Everything above off');
  if (allOffStep) {
    add({
      id: 'alloff', label: 'Maximum FPS (minimum visuals)', kind: 'alloff', quality: 0, measured: allOffStep, clarityCost: 0.80,
      apply: { quality: 0, qualityAuto: false, adaptiveLevel: 0, upscaling, upscalingAuto: false, renderScale, targetFps: 60, gfxOverrides: { ...ALL_OFF, renderScale: undefined } },
      gfxOverrides: { ...ALL_OFF, renderScale: undefined },
      summary: 'Turns off post effects, shadows, fog, anti-aliasing and particles. Only recommended as a last resort.',
    });
  }

  // 4) Custom combination of the measured single-feature wins, keeping clarity preservers on.
  const overrides = {};
  let savedMs = 0, clarityCost = 0;
  const picked = [];
  let shadowPicked = false;
  for (const r of steps.slice(1)) {
    const meta = STEP_META[r.name];
    if (!meta || meta.skip || meta.presetCandidate || meta.allOff || !meta.overrides || !meanOf(r)) continue;
    const save = baseMs - r.ms;
    if (save <= baseMs * 0.015) continue; // ignore noise / regressions
    const keys = Object.keys(meta.overrides);
    const shadowStep = keys.includes('shadow');
    // Keep the single best shadow pass; never combine "shadows off" with a 1024 map.
    if (shadowStep) {
      if (shadowPicked) continue;
      const better = steps.slice(1).some((o) => {
        const m = STEP_META[o.name];
        return m?.overrides && 'pcfLite' in m.overrides && meanOf(o) && baseMs - o.ms > save;
      });
      if (better && !('pcfLite' in meta.overrides)) continue;
      shadowPicked = true;
    }
    const keysToSet = keys.filter((k) => k !== 'renderScale');
    if (!keysToSet.length) continue;
    for (const k of keysToSet) overrides[k] = meta.overrides[k];
    savedMs += save;
    clarityCost += meta.clarity;
    picked.push(meta.feature);
  }
  if (picked.length && savedMs > baseMs * 0.025) {
    const predictedMs = Math.max(baseMs * 0.38, baseMs - savedMs);
    const predictedFps = 1000 / predictedMs;
    const scaleRatio = predictedMs / baseMs;
    // Scale stability metrics with the predicted speedup while bounding optimism.
    const predP95 = base.p95 ? round1(base.p95 * Math.max(0.45, scaleRatio)) : null;
    const predP10 = base.p10Fps ? round1(Math.min(predictedFps, base.p10Fps / Math.max(0.45, scaleRatio))) : round1(predictedFps * 0.85);
    const predicted = {
      frames: base.frames, fps: round1(predictedFps), ms: +predictedMs.toFixed(2), p95: predP95, p10Fps: predP10,
      over50: Math.max(0, Math.round(base.over50 * scaleRatio)), predicted: true,
    };
    const apply = {
      quality, qualityAuto: false, adaptiveLevel: 0, upscaling, upscalingAuto: false, renderScale, targetFps: 60,
      gfxOverrides: { ...overrides },
    };
    if (overrides.pip === 0) apply.scopeMode = 'fov';
    add({
      id: 'custom', label: `Custom High FPS · ${PRESET_NAMES[quality] || 'Current'}`, kind: 'custom', quality,
      measured: predicted, clarityCost, apply, gfxOverrides: { ...overrides }, picked, summary: `Keeps ${PRESET_NAMES[quality] || 'current'} quality and turns off only the features that cost frame time here.`,
      predicted: true,
    });
  }

  const eligible = candidates.filter((c) => c.clarityCost < 1 - MIN_CLARITY);
  const pool = eligible.length ? eligible : candidates;
  pool.sort((a, b) => b.score - a.score);
  let best = pool[0];
  // If nothing meaningfully beats the current configuration (or it is within noise), keep current.
  const meaningfulGain = best.gainFps >= Math.max(3, baselineFps * 0.06);
  if (best.kind !== 'baseline' && !meaningfulGain) best = candidates.find((c) => c.kind === 'baseline') || best;
  if (best.kind === 'custom' && lowStep && pool.some((c) => c.kind === 'low')) {
    // Prefer a measured Low result when the custom gain is purely predicted and close to it.
    const low = pool.find((c) => c.kind === 'low');
    if (best.predicted && best.score <= low.score * 1.06) best = low;
  }

  const toggles = effectiveToggleList(best, { upscaling, renderScale });
  const fromFps = Math.round(baselineFps);
  const toFps = Math.round(rate(best.measured.fps));
  const gain = toFps - fromFps;
  const hogs = deltas.filter((d) => d.savedMs > baseMs * 0.015).slice(0, 2).map((d) => ({
    feature: d.feature, toggle: d.toggle, ms: +d.savedMs.toFixed(2), pct: Math.round(d.pct), fps: +d.fpsDelta.toFixed(1),
  }));
  const reasons = [];
  if (best.kind === 'baseline') {
    reasons.push(`${PRESET_NAMES[quality] || 'Current'} settings already hold ${fromFps} FPS on this device.`);
    if (hogs[0]) reasons.push(`Biggest remaining cost: ${hogs[0].feature} (−${hogs[0].ms} ms when disabled, about ${hogs[0].pct}% of frame time).`);
  } else {
    if (best.kind === 'low') reasons.push(`Low preset was measured at ${round1(rate(best.measured.fps))} FPS versus ${round1(baselineFps)} FPS now${best.gainFps >= 1 ? ` (+${round1(best.gainFps)} FPS).` : '.'}`);
    else if (best.kind === 'custom') reasons.push(`Measured feature wins combine for an expected ${round1(rate(best.measured.fps))} FPS (${round1(best.gainFps)} FPS over current) with predicted frame pacing.`);
    else reasons.push(`Lowest-detail mode reaches ${round1(rate(best.measured.fps))} FPS; use only if smooth play matters more than visuals.`);
    if (hogs[0]) reasons.push(`Top FPS hog: ${hogs[0].feature}${hogs[1] ? `, then ${hogs[1].feature}` : ''}${best.kind === 'custom' ? ' — turned off in this recommendation.' : ` — cutting it saved about ${hogs[0].ms} ms (${hogs[0].pct}% of frame time).`}`);
    else reasons.push('Frame pacing is balanced; no single feature dominated the frame budget.');
  }
  const apply = { ...best.apply };
  if (best.kind === 'low' && lowStep) apply.upscaling = upscaling;
  return {
    id: best.id, label: best.label, kind: best.kind, summary: best.summary, predicted: !!best.predicted,
    quality: best.quality, upscaling: apply.upscaling ?? upscaling, upscalingAuto: false,
    renderScale: apply.renderScale ?? renderScale, targetFps: 60,
    gfxOverrides: best.gfxOverrides, apply, toggles,
    fromFps, toFps, gainFps: gain, gainPct: fromFps ? Math.round((gain / fromFps) * 100) : 0,
    baselineFps: round1(baselineFps), recommendedFps: round1(rate(best.measured.fps)),
    reasons, hogs, clarity: +Math.max(0, 1 - best.clarityCost).toFixed(2),
    measuredSteps: steps.length,
  };
}

/** Apply a recommendation immediately to the live settings + renderer. Returns true when applied. */
export function applyRecommendation(g, rec) {
  if (!g || !rec || !rec.apply) return false;
  const s = g.settings;
  if (!s) return false;
  Object.assign(s, structuredClone(rec.apply));
  // Normalize a missing renderer override map for the next quality change.
  s.gfxOverrides = rec.apply.gfxOverrides ? { ...rec.apply.gfxOverrides } : null;
  for (const k of Object.keys(s.gfxOverrides || {})) if (s.gfxOverrides[k] === undefined) delete s.gfxOverrides[k];
  try { g.renderer.bench = {}; } catch { /* ignore */ }
  g.adaptive?.reset?.();
  g.renderer.applySettings?.();
  if (rec.apply.scopeMode) g.applyScopeMode?.();
  if (g.applyGraphicsFeatures) g.applyGraphicsFeatures(g.renderer.features);
  return true;
}

const size = s => s ? `${s.w}x${s.h}` : 'unknown';

function overlay() {
  let el = document.getElementById('gfxBench');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gfxBench';
    el.style.cssText = 'position:fixed;inset:auto 10px 10px;max-width:900px;margin:auto;max-height:calc(100vh - 20px);box-sizing:border-box;overflow:auto;overflow-wrap:anywhere;z-index:9999;background:rgba(10,13,16,.97);color:#eef2f5;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;padding:10px 14px;border:1px solid #414449;border-top:2px solid #ffc83d;box-shadow:0 10px 40px rgba(0,0,0,.5)';
    document.body.appendChild(el);
  }
  return el;
}

const round = x => +x.toFixed(2);

function summarize(samples, includeWorst = false) {
  const n = samples.length;
  if (!n) return { frames: 0, ms: null, medianMs: null, p10Fps: null, p90: null, p95: null, p99: null, maxMs: null,
    fps: null, cpuMs: null, calls: null, over50: 0, over250: 0, ...(includeWorst && { worstFrames: [] }) };
  const sorted = [...samples].sort((a, b) => a.ms - b.ms);
  const mean = key => samples.reduce((sum, s) => sum + s[key], 0) / n;
  const ms = mean('ms');
  const median = (sorted[Math.floor((n - 1) / 2)].ms + sorted[Math.floor(n / 2)].ms) / 2;
  const p90 = sorted[n - Math.ceil(n / 10)].ms;
  return {
    frames: n, ms: round(ms), medianMs: round(median), p95: round(sorted[Math.floor(n * 0.95)].ms),
    p90: round(p90), p10Fps: p90 > 0 && n >= 10 ? +(1000 / p90).toFixed(1) : null,
    p99: round(sorted[Math.floor(n * 0.99)].ms), maxMs: round(sorted.at(-1).ms),
    fps: ms ? +(1000 / ms).toFixed(1) : null, cpuMs: round(mean('cpuMs')), calls: Math.round(mean('calls')),
    over50: samples.filter(s => s.ms > 50).length, over250: samples.filter(s => s.ms > 250).length,
    ...(includeWorst && { worstFrames: sorted.slice(-3).reverse().map(s => ({
      frame: s.frame, view: VIEWS[s.vi].name, ms: round(s.ms), cpuMs: round(s.cpuMs), gapMs: round(s.gapMs),
    })) }),
  };
}

// Three chooses program keys synchronously. Restore the active target before
// yielding so the game can keep drawing while compilation is in progress.
function compileTour(view) {
  const r = view.renderer, hdr = view.composer?.inputBuffer;
  const compile = async (scene, camera) => r.compileAsync(scene, camera);
  const submit = () => Promise.all([compile(view.scene, view.camera), compile(view.viewScene, view.viewCamera)]);
  if (!hdr) return submit();
  const target = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
  try {
    r.setRenderTarget(hdr);
    return submit();
  } finally {
    r.setRenderTarget(target, face, mip);
  }
}

/**
 * Settings uses a timed tour ({ stepMs, settleMs, steps }). For comparable QA runs, pass
 * { framesPerView, warmupFramesPerView, steps } instead to visit identical poses at a fixed simulation step.
 */
export async function runBenchmark(g, opts = {}) {
  if (g.match?.state === 'preparing' || g._benchRunning || g.perf?._profiling || g.perf?._waiters?.length) return null;
  const fixed = opts.framesPerView != null, framesPerView = opts.framesPerView;
  const fixedDt = window.__qaFixedDt || 1 / 60;
  const warmup = opts.warmupFramesPerView ?? Math.ceil(0.35 / fixedDt);
  if (fixed && (!Number.isSafeInteger(framesPerView) || framesPerView < 1 || !Number.isSafeInteger(warmup) || warmup < 0)) {
    throw new RangeError('Expected a positive integer framesPerView and a nonnegative integer warmupFramesPerView');
  }
  const stride = fixed ? warmup + framesPerView : 0, totalFrames = stride * VIEWS.length;
  g._benchRunning = true;
  const R = g.renderer, rr = R.renderer, s = g.settings, menu = g.menu;
  const timer = R.gpuTimer, wasTiming = timer.enabled, wasSkipping = window.__qaSkipRender;
  const stepMs = opts.stepMs ?? 2500, settleMs = opts.settleMs ?? 700;
  const steps = BENCH_STEPS.filter((st, i) => opts.steps ? opts.steps.includes(i)
    : !st.requiresPiP || s.scopeMode === 'pip');
  const ui = overlay();
  ui.innerHTML = '<b>Graphics benchmark</b> — preparing… Press Esc to cancel.';
  const wasStarted = g.started, wasPaused = g.paused;
  const savedPlayer = g.player ? { pos: g.player.position.clone(), yaw: g.player.yaw, pitch: g.player.pitch } : null;
  menu?.close?.();
  const priorScale = R.dynScale;
  R.benchRunning = true; // holds dynamic resolution at 100% of the mode's scale
  const out = { steps: [], env: {} };
  let restoreUpdate = null, frameError = null, cancelWait = null;
  // A tab can hide and return entirely between two frame callbacks. Invalidate
  // the step on the event itself, without discarding long frames in a visible tab.
  const hiddenError = new Error('The benchmark tab was hidden. Keep it visible and run the benchmark again.');
  const lostError = new Error('The graphics context was lost during the benchmark.');
  const cancelledError = new Error('Benchmark cancelled.');
  const interruptedError = new Error('Benchmark interrupted. Run it again in a visible tab.');
  let lost = false;
  const interrupted = () => { frameError ??= interruptedError; cancelWait?.(); };
  const restored = event => { if (event.persisted) interrupted(); };
  const interrupt = event => {
    if (event.type === 'keydown' && event.key !== 'Escape') return;
    if (event.type === 'webglcontextlost') lost = true;
    frameError ??= lost ? lostError : event.type === 'keydown' ? cancelledError : hiddenError;
    cancelWait?.(); // rAF may be suspended indefinitely.
  };
  const checkFrame = () => {
    if (frameError) throw frameError;
    if (document.hidden) throw hiddenError;
  };
  const sleep = ms => new Promise(resolve => {
    const id = setTimeout(resolve, ms);
    cancelWait = () => { clearTimeout(id); resolve(); };
  }).finally(() => { cancelWait = null; });
  // Each sampled callback needs one game update. If either callback
  // disappears, stop the tour without timing out genuinely slow frames.
  let updates = null;
  const raf = async () => {
    checkFrame();
    updates = 0;
    await new Promise(resolve => {
      const id = requestAnimationFrame(resolve);
      cancelWait = () => { globalThis.cancelAnimationFrame?.(id); resolve(); };
    });
    cancelWait = null;
    checkFrame();
    if (updates === 0) throw interruptedError;
    updates = null;
  };
  try {
    document.addEventListener('visibilitychange', interrupt, { once: true });
    document.addEventListener('keydown', interrupt);
    document.addEventListener('resume', interrupted);
    window.addEventListener?.('pageshow', restored);
    g.canvas?.addEventListener?.('webglcontextlost', interrupt, { once: true });
    checkFrame();
    timer.enabled = false;
    if (wasSkipping) window.__qaSkipRender = false;
    if (!g.started) {
      const launch = new AbortController();
      cancelWait = () => launch.abort(frameError);
      try { await g.startMatch('tdm', launch.signal); }
      finally { cancelWait = null; }
      checkFrame();
      // Spawn sets the simulation position. Pose each new model there before the tour freezes bot updates.
      for (const b of g.bots || []) b.model?.update(0, b);
    }
    g.paused = false;
    // The menu and beforeunload save the original profile, even during an interrupted tour.
    g.settings = { ...s, godMode: true, loadout: { ...s.loadout, primary: 'scar' } };
    g.hud?.show(false);
    // Magnified optic so the PiP is part of the tour (restored afterwards).
    if (s.loadout.primary !== 'scar') {
      g.applyLoadoutChange();
      for (let i = 0; i < 600 && g.currentWeapon?.id !== 'scar'; i++) {
        await sleep(50);
        checkFrame();
      }
    }
    // Bots stay visible (their cost is real) but hold still.
    const frozen = [];
    for (const b of g.bots || []) { frozen.push([b, b.update]); b.update = () => {}; }

    // Tour driver: runs before every game.update while the benchmark is active.
    let tourT0 = performance.now(), tourFrame = 0, measuring = false;
    let samples = [], previous = null, sampledInternal = null;
    const origUpdate = g.update;
    g.update = function (dt) {
      if (updates !== null && ++updates > 1) return interrupted();
      const now = performance.now();
      // This interval belongs to the previous render, even on a view change or after the last sample.
      if (previous) {
        previous.ms = now - previous.start;
        previous.gapMs = now - previous.end;
        samples.push(previous);
        previous = null;
      }
      let vi, lt, record = measuring;
      if (fixed) {
        const frame = Math.min(tourFrame, totalFrames - 1);
        vi = Math.floor(frame / stride);
        const index = frame % stride - warmup;
        lt = (Math.max(0, index) + 0.5) / framesPerView;
        record = measuring && tourFrame < totalFrames && index >= 0;
        if (measuring && tourFrame < totalFrames) tourFrame++;
      } else {
        const t = ((now - tourT0) % stepMs) / stepMs * VIEWS.length;
        vi = Math.floor(t);
        lt = t - vi;
      }
      const v = VIEWS[vi], p = g.player;
      if (p) {
        if (!p.alive) g.spawnPlayer();
        p.crouching = p.sliding = false; p.mantle = null;
        p.position.set(v.pos[0], v.pos[1], v.pos[2]); p.velocity.set(0, 0, 0); p._syncBody?.();
        p.yaw = v.yaw + (v.ads ? 0.05 : 0.5) * (lt - 0.5); p.pitch = v.pitch;
      }
      if (v.ads) g.input.down.add('Mouse2'); else g.input.down.delete('Mouse2');
      g.input.down.delete('Mouse0');
      timer.enabled = record;
      const c0 = performance.now();
      try {
        const result = origUpdate.call(this, fixed ? fixedDt : dt);
        if (record) {
          const end = performance.now();
          const internal = size(R.internalSize);
          sampledInternal ??= internal;
          if (sampledInternal !== internal || out.env.output !== size(R.outputSize) || out.env.dpr !== devicePixelRatio) {
            frameError = new Error('Resolution changed during the benchmark. Rerun it at a stable window size.');
          }
          previous = { vi, frame: samples.length + 1, start: now, end, cpuMs: end - c0, calls: rr.info.render.calls };
        }
        return result;
      } catch (err) {
        frameError = err;
        cancelWait?.(); // An outstanding shader job might never resolve.
        throw err;
      } finally {
        timer.enabled = false;
      }
    };
    restoreUpdate = () => { g.update = origUpdate; for (const [b, u] of frozen) b.update = u; g.input.down.delete('Mouse2'); };

    const gl = rr.getContext();
    out.env = {
      gpu: R.gpuInfo?.name, tier: R.gpuInfo?.tier, dpr: devicePixelRatio, ua: navigator.userAgent,
      quality: QUALITY_PRESETS[s.quality]?.name, upscaling: R.upscaling, internal: size(R.internalSize),
      output: size(R.outputSize), timerQuery: timer.available, parallelCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
      adaptiveLevel: s.adaptiveLevel | 0,
    };
    if (fixed) Object.assign(out.env, { framesPerView, warmupFramesPerView: warmup, fixedDt });
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const duration = fixed ? `${framesPerView} frames per view.` : `Allow at least ${Math.ceil(steps.length * (stepMs + settleMs) / 1000)} s plus loading.`;
      ui.innerHTML = `<b>Graphics benchmark</b> — step ${i + 1}/${steps.length}: ${st.name}<br><span style="opacity:.6">${duration} Keep this tab visible. Press Esc to cancel.</span>`;
      tourFrame = 0;
      R.bench = { ...st.o };
      R.applySettings();
      // Three can keep polling a shader after the tab hides. Stop waiting
      // immediately and leave late results detached from the tour.
      try {
        const interrupted = new Promise(resolve => { cancelWait = resolve; });
        await Promise.race([interrupted, compileTour(R)]);
      } catch { /* older drivers */ }
      finally { cancelWait = null; }
      checkFrame();
      tourT0 = performance.now();
      if (!fixed) await sleep(settleMs);
      checkFrame();
      const prog0 = rr.info.programs?.length ?? 0;
      samples = [];
      sampledInternal = null;
      timer.reset();
      tourT0 = performance.now();
      measuring = true;
      while (fixed ? tourFrame < totalFrames : performance.now() - tourT0 < stepMs) await raf();
      measuring = false;
      // Finish the final wall interval, then drain GPU work without issuing extra timed queries.
      while (previous) await raf();
      for (let k = 0; k < 6 && timer.pending.length; k++) { await raf(); timer.poll(); }
      if (frameError) throw frameError;
      const gw = timer.window();
      // Never compare all wall intervals with only the GPU queries that finished first.
      const gpuValid = timer.available && !gw.disjoint && !timer.pending.length && gw.frames > 0
        && gw.frames === samples.length && Number.isFinite(gw.total) && gw.total > 0
        && Object.keys(gw.ms).length > 0 && Object.values(gw.ms).every(ms => Number.isFinite(ms) && ms >= 0);
      const internal = sampledInternal ?? size(R.internalSize);
      if (st === BENCH_STEPS[0]) out.env.internal = internal; // Dynamic resolution has settled by now.
      out.steps.push({
        name: st.name, ...summarize(samples, true),
        views: VIEWS.map(({ name }, i) => ({ name, ...summarize(samples.filter(s => s.vi === i)) })),
        gpuValid, gpuPending: timer.pending.length,
        gpuMs: gpuValid ? gw.total : null, gpuPasses: gpuValid ? gw.ms : null, gpuFrames: gw.frames, gpuDisjoint: gw.disjoint,
        programs: rr.info.programs?.length ?? 0, newPrograms: (rr.info.programs?.length ?? 0) - prog0,
        internal,
      });
    }
  } catch (e) {
    out.error = String(e?.message || e);
    if (e !== hiddenError && e !== lostError && e !== cancelledError && e !== interruptedError) console.error('benchmark', e);
  } finally {
    document.removeEventListener('visibilitychange', interrupt);
    document.removeEventListener('keydown', interrupt);
    document.removeEventListener('resume', interrupted);
    window.removeEventListener?.('pageshow', restored);
    g.canvas?.removeEventListener?.('webglcontextlost', interrupt);
    timer.enabled = wasTiming;
    if (wasSkipping) window.__qaSkipRender = wasSkipping;
    restoreUpdate?.();
    const restoreLoadout = g.settings.loadout.primary !== s.loadout.primary;
    g.settings = s;
    R.bench = {};
    R.benchRunning = false;
    R.dynScale = priorScale;
    R.resetFrameTiming?.();
    if (lost) {
      // FrameRecovery owns the reload dialog. Never rebuild a rig or render
      // target, reopen the menu, or resume a turn on a lost context.
      g.paused = true;
      ui.remove?.();
    } else {
      R.applySettings();
      if (restoreLoadout) g.applyLoadoutChange();
    }
    if (!wasStarted) {
      g.started = false; g.match.state = 'idle'; g.hud?.show(false); g.paused = true;
      if (!lost) menu?.open?.(false, 'settings');
    } else if (!lost) {
      if (savedPlayer && g.player) { g.player.position.copy(savedPlayer.pos); g.player.velocity.set(0, 0, 0); g.player._syncBody?.(); g.player.yaw = savedPlayer.yaw; g.player.pitch = savedPlayer.pitch; }
      g.hud?.show(true); g.paused = wasPaused; if (wasPaused) menu?.open?.(true, 'settings');
    }
    g._benchRunning = false;
  }
  if (!lost) {
    if (!out.error) {
      out.recommendation = analyzeBenchmark(out, {
        quality: Math.max(0, PRESET_NAMES.indexOf(out.env.quality)),
        upscaling: out.env.upscaling || 'off',
        renderScale: s.renderScale,
        gfxOverrides: s.gfxOverrides || null,
      });
    }
    out._game = g;
    showResults(ui, out, opts);
  }
  window.__benchResults = out;
  return out;
}

// Keep the on-screen details and clipboard report in sync. A time-limited step
// can miss entire views on a slow device, so only compare complete tours.
function report(out) {
  const { env: e, steps } = out, base = steps[0];
  const warnings = out.error ? [tr(out.error)] : [];
  const info = [];
  if (e.output) {
    info.push(`${e.gpu || 'Unknown GPU'} · Tier ${e.tier ?? 'unknown'} · DPR ${e.dpr}`,
      `${e.quality} · Upscaling ${e.upscaling || 'off'} · ${e.internal} → ${e.output} · Adaptive level ${e.adaptiveLevel}`,
      `Parallel compile ${e.parallelCompile ? 'on' : 'off'} · GPU timer ${e.timerQuery ? 'available' : 'unavailable'}`);
    if (e.framesPerView) info.push(`Per view · ${e.warmupFramesPerView} warm-up frames · ${e.framesPerView} timed frames · ${round(e.fixedDt * 1000)} ms simulation step`);
    if (e.ua) info.push(e.ua);
  }
  const complete = r => r.frames > 0 && r.views.every(v => v.frames > 0);
  if (steps.some(r => !complete(r))) warnings.push(tr('Some steps missed views. Their frame times are excluded from comparisons.'));
  if (steps.some(r => r.frames > 0 && r.frames <= 100)) {
    warnings.push(tr('With 100 or fewer samples, p99 is the longest frame. With 20 or fewer, p95 is too.'));
  }
  if (e.timerQuery && steps.some(r => !r.gpuValid)) warnings.push(tr('GPU times are hidden where queries failed or omitted frames.'));
  const rows = steps.map((r, i) => {
    const title = `${i + 1}. ${tr(r.name)}${complete(r) ? '' : tr(' (partial)')}`;
    const notes = [], lines = [];
    if (!r.frames) return { title, summary: [tr('No samples')], notes, lines };
    const missing = r.views.filter(v => !v.frames);
    if (missing.length) notes.push(tr('Missed ') + missing.map(v => tr(v.name)).join(', '));
    const delta = i && complete(base) && complete(r) ? ` · Δ ${(r.ms - base.ms).toFixed(2)} ms` : '';
    const summary = [`${r.fps ?? '–'} fps`, `${r.medianMs} ms ${tr('median')}`, `${r.maxMs} ms ${tr('max')}`];
    if (r.p10Fps != null) summary.push(`${r.p10Fps} fps P10`);
    lines.push(`${r.frames} frames · ${r.ms} ms mean${delta} · ${r.p90} ms p90 · ${r.p95} ms p95 · ${r.p99} ms p99`,
      `${r.over50} over 50 ms · ${r.over250} over 250 ms`);
    let gpu = tr('GPU timing unavailable');
    if (e.timerQuery) {
      const coverage = `${r.gpuFrames}/${r.frames}`;
      if (r.gpuValid) gpu = `GPU ${r.gpuMs} ms (${coverage} ${tr('samples')})`;
      else {
        const reason = r.gpuDisjoint ? tr('timer reset') : r.gpuPending ? `${r.gpuPending} ${tr('pending')}` : tr('invalid or incomplete');
        gpu = `GPU ${coverage} ${tr('samples')}`;
        notes.push(`${tr('GPU timing omitted')} (${coverage}, ${reason})`);
      }
    }
    lines.push(`${tr('Game update')} ${r.cpuMs} ms · ${gpu} · ${r.calls} ${tr('draws')} · ${r.programs} ${tr('programs')} (+${r.newPrograms})`,
      tr('Mean ms (frames)') + ' · ' + r.views.map(v => `${tr(v.name)} ${v.ms ?? '–'} (${v.frames})`).join(' · '),
      tr('Slowest frames · interval / game update / wait for next callback'));
    for (const f of r.worstFrames) lines.push(`#${f.frame} ${tr(f.view)}   ${f.ms} / ${f.cpuMs} / ${f.gapMs} ms`);
    if (!i && r.gpuPasses) {
      lines.push(tr('GPU time per pass'));
      for (const [pass, ms] of Object.entries(r.gpuPasses).sort((a, b) => b[1] - a[1])) lines.push(`${pass}   ${ms.toFixed(2)} ms`);
    }
    return { title, summary, notes, lines };
  });
  return { warnings, info, rows };
}

function formatReport({ warnings, info, rows }) {
  const lines = [tr('Call of Forces graphics benchmark'), ...warnings, ...info];
  for (const row of rows) {
    lines.push('', row.title, row.summary.join(' · '), ...row.notes, ...row.lines);
  }
  return lines.join('\n');
}

export function benchText(out) {
  return formatReport(report(out));
}

function recommendationHtml(rec) {
  if (!rec) return '';
  const esc = t => String(t ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const t = rec.toggles;
  const toggle = (label, value) => `<div class="bg-tog"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const gainText = rec.gainFps === 0 ? 'Already optimal'
    : `${rec.fromFps} FPS → ${rec.toFps} FPS (+${rec.gainFps} FPS)`;
  return `<section class="bg-rec" data-brec role="status" aria-label="${tr('Best High FPS recommendation')}">
    <div class="bg-rec-top"><span class="bg-rec-kicker">${tr('SMART BENCHMARK · BEST HIGH FPS')}</span>${rec.predicted ? `<span class="bg-rec-flag">${tr('Predicted from measured passes')}</span>` : `<span class="bg-rec-flag measured">${tr('Measured on this device')}</span>`}</div>
    <h2>${esc(rec.label)}</h2>
    <p class="bg-rec-sum">${esc(rec.summary)}</p>
    <div class="bg-gain"><b>${esc(gainText)}</b><span>${rec.fromFps ? `${rec.baselineFps} → ${rec.recommendedFps} FPS sustained estimate · ${Math.round(rec.clarity * 100)}% visual clarity` : ''}</span></div>
    <div class="bg-toggles">
      ${toggle(tr('Quality'), t.quality)}${toggle(tr('FSR mode'), t.fsr)}${toggle(tr('Render scale'), t.renderScale + '%')}
      ${toggle(tr('Shadows'), t.shadows)}${toggle(tr('Ambient occlusion'), t.ao)}${toggle(tr('Bloom'), t.bloom)}${toggle(tr('Target FPS'), String(t.targetFps))}
    </div>
    <ul class="bg-reasons">${rec.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
    <div class="bg-actions">
      <button type="button" data-bapply>${tr('APPLY BEST SETTINGS')}</button>
      <button type="button" data-bkeep>${tr('KEEP CURRENT')}</button>
    </div>
  </section>`;
}

function showResults(ui, out, opts = {}) {
  const details = report(out), text = formatReport(details);
  const esc = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const lines = items => items.map(esc).join('<br>');
  const rec = !out.error && !out.lost ? out.recommendation : null;
  ui.innerHTML = `<style>
    #gfxBench header { display:flex; align-items:center; flex-wrap:wrap; gap:8px; position:sticky; top:-10px;
      padding:8px 0; background:#0a0d10; border-bottom:1px solid #414449; }
    #gfxBench header b { margin-right:auto; font:700 18px var(--font,sans-serif); }
    #gfxBench header div { display:flex; gap:8px; flex-wrap:wrap; }
    #gfxBench button { cursor:pointer; font:inherit; color:#eef2f5; background:#33383c; border:0; padding:6px 12px; }
    #gfxBench [data-bcopy] { background:#ffc83d; color:#111; }
    #gfxBench section { user-select:text; }
    #gfxBench aside { color:#ffda83; margin:6px 0; }
    #gfxBench details { border-bottom:1px solid #33383c; padding:8px 0; }
    #gfxBench summary { cursor:pointer; color:#eef2f5; }
    #gfxBench summary::marker { color:#ffc83d; }
    #gfxBench summary span { display:inline-flex; width:calc(100% - 20px); flex-wrap:wrap; justify-content:space-between; column-gap:10px; vertical-align:top; }
    #gfxBench summary em { display:flex; flex-wrap:wrap; column-gap:16px; font-style:normal; }
    #gfxBench summary small { font:inherit; }
    #gfxBench summary b { color:#ffda83; }
    #gfxBench article { margin:6px 0 0 16px; color:#ccd3da; text-wrap:pretty; }
    #gfxBench .bg-rec { margin:10px 0 6px; padding:14px 16px 12px; border:1px solid rgba(255,200,61,.55); border-left:4px solid #ffc83d;
      background:linear-gradient(135deg, rgba(255,200,61,.12), rgba(18,23,30,.92) 52%, rgba(53,224,255,.08)); font-family:var(--font,sans-serif); }
    #gfxBench .bg-rec-top { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
    #gfxBench .bg-rec-kicker { color:#ffc83d; font:700 11px/1.2 var(--font,sans-serif); letter-spacing:.16em; }
    #gfxBench .bg-rec-flag { border:1px solid rgba(255,255,255,.22); padding:2px 7px; border-radius:999px; font-size:10px; letter-spacing:.08em; color:#cfd6dd; text-transform:uppercase; }
    #gfxBench .bg-rec-flag.measured { border-color:rgba(70,230,170,.5); color:#8ff5cf; }
    #gfxBench .bg-rec h2 { margin:6px 0 2px; font:700 24px/1.1 var(--font2,sans-serif); color:#fff; letter-spacing:.02em; }
    #gfxBench .bg-rec-sum { margin:0 0 8px; color:#c4ccd4; font-size:12px; }
    #gfxBench .bg-gain { display:flex; flex-direction:column; gap:2px; margin:8px 0 10px; padding:8px 10px; background:rgba(0,0,0,.3); border-left:2px solid #3fe0ff; }
    #gfxBench .bg-gain b { color:#fff; font:700 22px/1.1 var(--font2,sans-serif); letter-spacing:.02em; }
    #gfxBench .bg-gain span { color:#9fb0be; font-size:11px; }
    #gfxBench .bg-toggles { display:grid; grid-template-columns:repeat(auto-fit,minmax(130px,1fr)); gap:5px; margin:8px 0; }
    #gfxBench .bg-tog { display:flex; flex-direction:column; gap:1px; padding:5px 7px; border:1px solid rgba(255,255,255,.09); background:rgba(255,255,255,.03); }
    #gfxBench .bg-tog span { font-size:9px; letter-spacing:.12em; text-transform:uppercase; color:#8d9aa6; }
    #gfxBench .bg-tog b { font-size:12px; color:#f2f6f9; font-weight:600; }
    #gfxBench .bg-reasons { margin:8px 0 10px; padding-left:18px; color:#dfe6ec; font-size:12px; }
    #gfxBench .bg-reasons li { margin:3px 0; }
    #gfxBench .bg-actions { display:flex; gap:8px; flex-wrap:wrap; }
    #gfxBench .bg-actions button { font:700 12px/1 var(--font,sans-serif); letter-spacing:.08em; padding:11px 14px; min-height:42px; }
    #gfxBench [data-bapply] { background:linear-gradient(180deg,#ffd45c,#ffb300); color:#141008; border:1px solid #ffe39a; box-shadow:0 0 18px rgba(255,200,61,.3); }
    #gfxBench [data-bkeep] { background:rgba(255,255,255,.08); color:#e8edf1; border:1px solid rgba(255,255,255,.2); }
  </style>
  <header><b>${tr('Graphics benchmark')}</b>
    <div>${rec ? `<button type="button" data-bapply-top>${tr('APPLY BEST SETTINGS')}</button>` : ''}<button data-bcopy>${tr('Copy results')}</button><button data-bclose>${tr('Close')}</button></div>
  </header>
  ${recommendationHtml(rec)}
  <section>
    ${details.warnings.length ? '<aside>' + lines(details.warnings) + '</aside>' : ''}
    ${details.rows.map(({title, summary, notes, lines: content}, i) => `
      <details ${i ? '' : 'open'}>
        <summary><span><b>${esc(title)}</b><em>${summary.map(s => '<small>' + esc(s) + '</small>').join('')}</em></span></summary>
        ${notes.length ? '<aside>' + lines(notes) + '</aside>' : ''}
        <article>${lines(content)}</article>
      </details>`).join('')}
    ${details.info.length ? `<details><summary>${tr('Device and settings')}</summary><article>` + lines(details.info) + '</article></details>' : ''}
  </section>`;
  ui.scrollTop = 0;
  ui.querySelector('[data-bcopy]').onclick = async (ev) => {
    try { await navigator.clipboard.writeText(text); ev.target.textContent = tr('Copied'); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { ev.target.textContent = document.execCommand('copy') ? tr('Copied') : tr('Copy failed'); } catch { ev.target.textContent = tr('Copy failed'); }
      ta.remove();
    }
  };
  ui.querySelector('[data-bclose]').onclick = () => ui.remove();
  if (rec && !out.error) {
    const apply = () => {
      const g = out._game;
      if (!g || !applyRecommendation(g, rec)) return;
      try { opts.onApply?.(rec); } catch (error) { console.warn('Benchmark apply failed', error); }
      // Standalone/QA use without a Menu callback still persists the resulting settings.
      if (!opts.onApply) {
        try { globalThis.localStorage?.setItem('ironline.settings', JSON.stringify(g.settings)); } catch { /* ignore */ }
      }
      ui.remove?.();
    };
    const applyBtn = ui.querySelector?.('[data-bapply]');
    if (applyBtn) applyBtn.onclick = apply;
    const applyTop = ui.querySelector?.('[data-bapply-top]');
    if (applyTop) applyTop.onclick = apply;
    const keepBtn = ui.querySelector?.('[data-bkeep]');
    if (keepBtn) keepBtn.onclick = () => ui.remove?.();
  }
}

// QA / console access: await __bench.run(__game, { framesPerView: 30, steps: [0, 3] }); __bench.text(__benchResults)
window.__bench = { run: runBenchmark, text: benchText, steps: BENCH_STEPS };
