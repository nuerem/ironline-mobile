/**
 * GPU time per pass via EXT_disjoint_timer_query_webgl2 (render owner). TIME_ELAPSED queries can't nest, so labels
 * form a stack: push() ends the running query and starts one for the new label, pop() resumes the outer label.
 * Results arrive a few frames later (poll() never blocks: it stops at the first unavailable query).
 *
 *   timer.enabled = true;   // off by default: zero overhead
 *   timer.window()          // { frames, ms: { label: avg ms/frame }, total }
 */
export class GpuTimer {
  constructor(gl) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.available = !!this.ext;
    this.enabled = false;
    this.stack = [];
    this.cur = null;
    this.passes = [];
    this.pending = [];
    this.pool = [];
    this.reset();
  }

  reset() {
    this._end();
    this.stack.length = 0;
    this._discardPending();
    this.sum = {};
    this.framesDone = 0;
    this.disjoint = 0;
  }

  // A new beginQuery replaces the old result. Recycle even queries that haven't landed yet.
  _discardPending() {
    for (const frame of this.pending) for (const pass of frame) this.pool.push(pass.q);
    for (const pass of this.passes) this.pool.push(pass.q);
    this.pending.length = this.passes.length = 0;
  }

  get on() { return this.enabled && this.available; }

  push(label) {
    if (!this.on) return;
    this._end();
    this.stack.push(label);
    this._begin(label);
  }

  pop() {
    if (!this.on) return;
    this._end();
    this.stack.pop();
    if (this.stack.length) this._begin(this.stack[this.stack.length - 1]);
  }

  _begin(label) {
    const gl = this.gl, q = this.pool.pop() || gl.createQuery();
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.cur = { q, label };
  }

  _end() {
    if (!this.cur) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.passes.push(this.cur);
    this.cur = null;
  }

  /** Call once per frame after all rendering. */
  endFrame() {
    if (!this.available) return;
    if (this.cur) { this._end(); this.stack.length = 0; }
    if (this.passes.length) { this.pending.push(this.passes); this.passes = []; }
    this.poll();
  }

  poll() {
    const gl = this.gl;
    if (!this.pending.length) return;
    if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      this.disjoint++;
      this._discardPending();
      return;
    }
    let i = 0;
    for (; i < this.pending.length; i++) {
      // A partially available frame would bias both the denominator and the pass breakdown.
      const frame = this.pending[i];
      if (frame.some((p) => !gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE))) break;
      for (const p of frame) {
        const ms = gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6;
        this.sum[p.label] = (this.sum[p.label] || 0) + ms;
        this.pool.push(p.q);
      }
      this.framesDone++;
    }
    if (i) this.pending.splice(0, i);
  }

  /** Average GPU ms per frame for each label since reset(). */
  window() {
    const n = Math.max(1, this.framesDone), ms = {};
    let total = 0;
    for (const [k, v] of Object.entries(this.sum)) { ms[k] = +(v / n).toFixed(3); total += v / n; }
    return { frames: this.framesDone, ms, total: +total.toFixed(3), disjoint: this.disjoint };
  }
}

// Optional whole-frame sampling for the local match report. One outstanding
// query at most, no pass instrumentation, no waits for an unavailable result.
// The benchmark owns the same GL target and must never nest with this query.
export class FrameGpuSamples {
  constructor(timer) {
    this.timer = timer;
    this.clear();
  }

  clear() {
    this.interrupt();
    this.count = this.sum = this.peak = this.disjoint = this.tick = 0;
    this.peakFrame = this.queryFrame = null;
    this.firstShotFrame = this.firstShotMs = null;
    this.firstScopeFrame = this.firstScopeMs = null;
    this.requested = false;
  }

  begin(requested, targetFrame = null, action = 'shot') {
    const timer = this.timer;
    if (!requested || !timer?.available || timer.enabled || this.failed) {
      if (this.query) this.interrupt();
      return;
    }
    this.requested = true;
    const { gl, ext } = timer;
    const targeted = targetFrame != null;
    if (targeted) {
      if (action === 'scope') this.firstScopeFrame = targetFrame;
      else this.firstShotFrame = targetFrame;
      // Reuse a periodic sample already in progress. Never wait for a
      // previous frame's result or let the extra sample shift the cadence.
      if (this.active || this.pending) return;
    } else this.tick++;
    try {
      if (this.pending && this.tick % 8 === 0) {
        if (!gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) return;
        if (gl.getParameter(ext.GPU_DISJOINT_EXT)) this.disjoint++;
        else {
          const ms = gl.getQueryParameter(this.query, gl.QUERY_RESULT) / 1e6;
          if (Number.isFinite(ms) && ms >= 0) {
            this.count++;
            this.sum += ms;
            if (this.firstShotFrame != null && this.queryFrame === this.firstShotFrame) {
              this.firstShotMs = +ms.toFixed(2);
            }
            if (this.firstScopeFrame != null && this.queryFrame === this.firstScopeFrame) {
              this.firstScopeMs = +ms.toFixed(2);
            }
            if (this.count === 1 || ms > this.peak) {
              this.peak = ms;
              this.peakFrame = this.queryFrame;
            }
          }
        }
        this.pending = false;
      }
      if (this.pending || (!targeted && this.tick % 30 !== 1)) return;
      this.query ??= gl.createQuery();
      if (!this.query) return;
      // Avoid an extra synchronous driver query on the first action. A
      // prior reset may discard this one sample when polling later.
      if (!targeted) gl.getParameter(ext.GPU_DISJOINT_EXT);
      gl.beginQuery(ext.TIME_ELAPSED_EXT, this.query);
      this.active = true;
    } catch {
      this.failed = true;
      this.interrupt();
    }
  }

  end(frame = null) {
    if (!this.active) return;
    this.active = false;
    try {
      this.timer.gl.endQuery(this.timer.ext.TIME_ELAPSED_EXT);
      this.queryFrame = frame;
      this.pending = true;
    } catch { this.failed = true; }
  }

  interrupt() {
    this.end();
    if (this.query) {
      try { this.timer.gl.deleteQuery(this.query); } catch { this.failed = true; }
      this.query = null;
    }
    this.pending = false;
  }

  summary() {
    return {
      available: !!this.timer?.available && !this.failed, requested: this.requested,
      samples: this.count, disjoint: this.disjoint,
      peakFrame: this.peakFrame, firstShotMs: this.firstShotMs, firstScopeMs: this.firstScopeMs,
      meanMs: this.count ? +(this.sum / this.count).toFixed(2) : null,
      peakMs: this.count ? +this.peak.toFixed(2) : null,
    };
  }
}
