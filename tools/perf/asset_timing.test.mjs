import test from 'node:test';
import assert from 'node:assert/strict';
import { AssetTiming } from '../../src/render/AssetTiming.js';
import { FrameStalls } from '../../src/render/FrameStalls.js';
import { Assets } from '../../src/core/Assets.js';
import { Audio } from '../../src/core/Audio.js';

function clock(t, now = 0) {
  globalThis.window = {};
  globalThis.document = { baseURI: 'https://example.invalid/game/' };
  t.mock.method(performance, 'now', () => now);
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  return time => { now = time; };
}

test('a long frame is matched only to activity overlapping its gap, using relative asset paths', t => {
  const set = clock(t, 20000);
  const root = 'https://example.invalid/game/assets/';
  const row = (name, startTime, responseEnd, transferSize = 0) =>
    ({ name, startTime, responseEnd, transferSize, decodedBodySize: 45 });
  const entries = [
    row(root + 'models/early.glb', 10, 35),
    row(root + 'textures/floor.webp?private=1#private', 24000, 24658, 900),
    row(root + 'models/moving.glb', 23000, 24700),
    { ...row(root + 'audio/cue.ogg', 23925, 25000), responseStatus: 304 },
    row(root + 'models/later.glb', 27000, 27500),
    row('https://private.invalid/game/assets/models/private.glb', 24200, 24700),
    row(root + '../private.webp', 24000, 26000),
    row(root + 'other/private.webp', 24000, 25800),
  ];
  const reads = t.mock.method(performance, 'getEntriesByType', () => entries);
  t.mock.method(performance, 'setResourceTimingBufferSize', n => assert(n >= 500));
  globalThis.PerformanceObserver = class {
    static supportedEntryTypes = ['longtask'];
    observe() {}
    takeRecords() { return [{ startTime: 24818, duration: 190, attribution: 'private' }]; }
  };
  t.after(() => { delete globalThis.PerformanceObserver; });
  const g = { started: true, frame: 369,
    renderer: { renderer: { info: { render: {} } }, internalSize: {} } };
  const timing = new FrameStalls(g);
  set(23000);
  const done = timing.assets.begin('modelLoad', 'models/moving.glb?private');
  assert.equal(timing.assets.begin('textureLoad', 'https://private.invalid/assets/textures/f.webp'), undefined);
  set(24653.7); timing.begin(); g.frame++;
  set(24655); timing.render();
  set(24659.1); timing.finish();
  set(24800); done();
  set(24900); timing.assets.begin('audioDecode', 'audio/cue.ogg');
  set(26007.1); timing.begin();
  assert.equal(reads.mock.callCount(), 0, 'no timeline scan in the frame loop');
  const report = timing.report();
  assert.equal(report.worst.gapMs, 1348);
  assert(!JSON.stringify(report).includes('private'));
  assert(!JSON.stringify(report).includes('https:'));
  const a = report.assetTiming;
  assert.equal(a.earlierRequests, 1);
  assert.equal(a.earlierDelivery.likelyCache, 1);
  assert.deepEqual(a.requests.map(r => r.delivery), ['network', 'likelyCache', 'revalidated']);
  assert.equal(a.operations[1].endMs, null);
  assert.deepEqual(a.matches, [{ frame: 370, gapStartMs: 24659.1, gapEndMs: 26007.1,
    requests: [1, 2], operations: [0, 1], longTasks: [0] }]);
  assert.deepEqual(a.longTasks, [{ startMs: 24818, endMs: 25008 }]);
  set(30000); timing.newMatch();
  assert.deepEqual(timing.report().assetTiming.matches, []);
});

test('early menu writes remain visible while only outstanding transactions overlap a gap', t => {
  const set = clock(t);
  const timing = new AssetTiming();
  const read = timing.begin('lodRead');
  set(80); read();
  set(480); const early = timing.begin('lodWrite');
  set(600); early();
  set(9950); const late = timing.begin('lodWrite');
  set(10130); late();
  set(12300); timing.begin('lodWrite');
  const report = timing.report(10000, 12000, [{ frame: 1, atMs: 10000, frameMs: 180, gapMs: 160 }]);
  assert.deepEqual(report.operations.map(e => e.endMs), [80, 600, 10130]);
  assert.deepEqual(report.matches[0].operations, [2]);
});

test('only the first shared texture loads, with distinct audio loading and decoding windows', async t => {
  const set = clock(t);
  const timing = new AssetTiming();
  const assets = new Assets({ capabilities: { getMaxAnisotropy: () => 4 } }, {}, timing);
  assets.tex.loadAsync = async () => { set(100); return {}; };
  await Promise.all([assets.texture('textures/a.webp'), assets.texture('textures/a.webp')]);
  await assets.texture('textures/a.webp');
  assets.gltf.loadAsync = async () => { set(200); return { scene: { traverse() {} } }; };
  await assets.model('one', 'models/one.glb');
  const audio = new Audio(0.5, timing);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, async arrayBuffer() { set(450); return new ArrayBuffer(1); } }));
  audio.ctx = { async decodeAudioData() { set(480); return {}; } };
  await audio.load('step', './assets/audio/step.ogg');
  const data = timing.report(0, 500, []);
  assert.deepEqual(data.operations.map(o => [o.kind, o.path, o.startMs, o.endMs]), [
    ['textureLoad', 'textures/a.webp', 0, 100], ['modelLoad', 'models/one.glb', 100, 200],
    ['audioLoad', 'audio/step.ogg', 200, 480], ['audioDecode', 'audio/step.ogg', 450, 480],
  ]);
});

test('restricted timing APIs and a full event buffer cannot prevent local reports', t => {
  const set = clock(t);
  t.mock.method(performance, 'setResourceTimingBufferSize', () => { throw Error(); });
  t.mock.method(performance, 'getEntriesByType', () => { throw Error(); });
  const timing = new AssetTiming();
  for (let i = 0; i < 1000; i++) {
    set(i);
    const done = timing.begin('textureLoad', 'textures/a.webp');
    done(false);
  }
  const data = timing.report(0, 1000, []);
  assert.equal(data.resourceTimingAvailable, false);
  assert.equal(data.possiblyTruncated, true);
  assert.equal(data.operations.length, 768);
  assert.equal(data.operations.at(-1).failed, true);
});
