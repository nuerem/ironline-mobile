import assert from 'node:assert/strict';
import test from 'node:test';
import { FrameGpuSamples } from '../../src/render/GpuTimer.js';

test('first shot requests a single asynchronous sample without disturbing a pending query', () => {
  let issued = 0, active = false, reads = 0, disjoint = false;
  const gl = {
    QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
    createQuery: () => ({}), deleteQuery() {},
    beginQuery() { assert.ok(!active); active = true; issued++; },
    endQuery() { assert.ok(active); active = false; },
    getParameter: () => disjoint,
    getQueryParameter(q, key) { reads++; return key === 1 ? true : 4200000; },
  };
  const sample = new FrameGpuSamples({ gl, ext: {}, available: true });
  function advance(from, to, first) {
    for (let frame = from; frame <= to; frame++) {
      sample.begin(true);
      if (frame === first) sample.begin(true, frame);
      sample.end(frame);
    }
  }
  advance(1, 1, 1); // reuse a periodic query
  assert.deepEqual([issued, reads], [1, 0]);
  advance(2, 8);
  assert.equal(sample.summary().firstShotMs, 4.2);
  sample.clear();
  advance(1, 8, 4); // the previous result is still pending
  assert.equal(sample.summary().firstShotMs, null);
  sample.clear();
  advance(1, 9, 9);
  assert.deepEqual([issued, reads], [4, 6]);
  advance(10, 31);
  assert.equal(sample.summary().firstShotMs, 4.2);
  assert.equal(issued, 5, 'regular sampling continues at frame 31');
  sample.clear();
  advance(1, 10, 10);
  disjoint = true;
  advance(11, 16);
  assert.equal(sample.summary().firstShotMs, null);
  assert.equal(sample.summary().disjoint, 1);
  sample.clear();
  disjoint = false;
  advance(1, 8);
  sample.begin(true);
  sample.begin(true, 9, 'scope');
  sample.end(9);
  advance(10, 16);
  assert.equal(sample.summary().firstScopeMs, 4.2);
  assert.equal(sample.summary().firstShotMs, null);
  sample.clear();
  assert.equal(sample.summary().firstScopeMs, null);
});

test('opt-in GPU samples are bounded, non-blocking and independent of benchmark queries', () => {
  const state = { created: 0, active: false, reads: 0, ended: 0, deleted: 0, ready: false, disjoint: false };
  const gl = {
    QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
    createQuery() { state.created++; return {}; },
    beginQuery() { assert.equal(state.active,false); state.active = true; },
    endQuery() { assert.ok(state.active); state.active = false; state.ended++; },
    getParameter() { return state.disjoint; },
    getQueryParameter(q, key) {
      if (key === 1) return state.ready;
      assert.ok(state.ready && !state.disjoint);
      state.reads++;
      return 5130000;
    },
    deleteQuery() { state.deleted++; },
  };
  const timer = {gl, ext: {}, available:true, enabled:false};
  const sample = new FrameGpuSamples(timer);
  let frame = 100;
  function frames(n, requested=true) {
    for (let i=0;i<n;i++) { sample.begin(requested); sample.end(++frame); }
  }
  frames(70, false);
  timer.enabled=true;
  frames(70);
  assert.equal(state.created,0);
  timer.enabled=false;
  frames(40);
  assert.equal(state.created,1);
  assert.equal(state.ended,1);
  assert.equal(state.reads,0);
  state.ready=true;
  frames(8);
  assert.equal(sample.summary().meanMs,5.13);
  assert.equal(sample.summary().peakFrame, 241, 'use the sampled frame, not the later result poll');
  frames(13);
  state.disjoint=true;
  frames(3);
  assert.equal(sample.summary().disjoint,1);
  assert.equal(state.reads,1);
  sample.clear();
  assert.equal(sample.summary().samples,0);
  assert.equal(sample.summary().peakFrame,null);
  sample.begin(true);
  sample.interrupt();
  assert.equal(state.active,false);
  assert.equal(state.deleted,2);
  const unsupported = new FrameGpuSamples();
  unsupported.begin(true);
  assert.equal(unsupported.summary().available,false);
});
