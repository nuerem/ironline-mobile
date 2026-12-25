import assert from 'node:assert/strict';
import test from 'node:test';
import { HalfFloatType, WebGLRenderTarget } from 'three';
import { inputFixture } from '../qa/input_fixture.mjs';
import { Effects } from '../../src/render/Effects.js';
import { FrameStalls } from '../../src/render/FrameStalls.js';
import { drawFirstEffects } from '../../src/render/PrepareFrame.js';

test('the foreground pass follows the full-screen transition in both directions', async () => {
  const { g, equip, mouse } = await inputFixture(['awm']);
  equip();
  const vm = g.viewmodel, v = g.renderer;
  let hidden = 0, restored = false;
  v.renderer.info.reset = () => {};
  v.render = (dt, health, show) => {
    v.renderer.info.render.frame++;
    assert.equal(show, vm.rig.root.visible);
    if (!show) hidden++;
    else if (hidden) restored = true;
  };
  window.__qaSkipRender = false;
  const tick = n => { for (let i = 0; i < n; i++) g.update(1 / 60); };
  tick(90);
  mouse(2, true);
  tick(90);
  const settled = hidden;
  tick(120);
  assert.equal(hidden - settled, 120);
  mouse(2, false);
  tick(60);
  assert.ok(restored && vm.holder.visible);
});

test('only the magnified inset allocates a target, then refreshes from the live view on first zoom', async t => {
  const { g, equip } = await inputFixture(['m24', 'awm']);
  g.settings.scopeMode = 'pip';
  const { HUD } = await import('../../src/ui/HUD.js');
  const v = g.renderer, r = v.renderer, vm = g.viewmodel;
  v.outputSize = { w: 478, h: 269 };
  v.internalSize = { w: 320, h: 180 };
  v.composer = { inputBuffer: new WebGLRenderTarget(320, 180, { type: HalfFloatType }) };
  g.effects = new Effects(g);
  let bound = [null, 0, 0], prepared = 0, sampled = 0, captures = 0, resizes = 0;
  Object.assign(r, {
    getRenderTarget: () => bound[0], getActiveCubeFace: () => bound[1], getActiveMipmapLevel: () => bound[2],
    setRenderTarget(...next) { bound = next; },
    shadowMap: { autoUpdate: false, needsUpdate: false },
    initRenderTarget(target) {
      assert.equal(target, vm.scopeRT);
      assert.equal(target.width, 160);
      prepared++;
    },
    clear() {},
    render(scene, camera) {
      if (camera === vm.scopeCam) {
        assert.equal(scene, v.scene);
        assert.equal(bound[0], vm.scopeRT);
        captures++;
      }
      if (scene.children.some(m => m.material === vm.scopeLensMat)) {
        assert.notEqual(bound[0], vm.scopeRT, 'the lens cannot sample its own framebuffer');
        assert.equal(vm.scopeLensMat.uniforms.fade.value, 1, 'exercise the sampled image branch');
        sampled++;
      }
    },
  });
  equip(1);
  drawFirstEffects(g);
  assert.equal(prepared, 0, 'overlay does not need a second world image');
  equip(0);
  vm.scopeRT.addEventListener('dispose', () => resizes++);
  drawFirstEffects(g);
  assert.equal(vm.scopeLensMat.uniforms.fade.value, 0, 'the preview must not leak into the idle pose');
  assert.deepEqual([prepared, sampled, captures, resizes], [1, 1, 0, 1]);
  assert.equal(vm._scopeFresh, false);
  assert.equal(bound[0], null);
  const el = () => ({ style: { setProperty() {} }, classList: { toggle() {} } });
  g.hud = Object.assign(Object.create(HUD.prototype), { game: g, _cache: {},
    el: { scope: el(), scopeZoom: el(), breath: el(), scopeGlare: el() } });
  window.__qaSkipRender = false;
  let now = 253543.8;
  t.mock.method(performance, 'now', () => now);
  const timing = new FrameStalls(g);
  g.perf = { timing };
  g.frame = 2870;
  const step = (progress, gap = 12) => {
    timing.begin();
    g.frame++;
    g.currentWeapon.adsT = progress;
    vm._presented = true;
    vm._updateOptic(vm.rig, { weapon: g.currentWeapon, player: g.player }, 1 / 60);
    g.hud._updateScope();
    now += 1.4; timing.render();
    now += 3.4; timing.finish();
    now += gap;
  };
  step(.35, 1342.6);
  assert.equal(captures, 1, 'first live image must not reuse a blank frame');
  assert.equal(resizes, 1, 'no live allocation when the screen size is unchanged');
  step(.45);
  const report = timing.report();
  assert.equal(report.firstScope.frame, 2871);
  assert.equal(report.worst.frameMs, 1347.4);
  assert.deepEqual(report.worst.scope, { type: 'lens', progress: .35, overlayVisible: false,
    lensDrawn: true, lensResized: false, lensSize: 160 });
  assert.equal(report.firstShot, null);
  step(0);
  assert.equal(vm._scopeFresh, false);
  v.outputSize.h = 380;
  step(.5, 100);
  step(0);
  assert.equal(timing.report().recent.at(-1).scope.lensResized, true);
  assert.equal(report.firstScope.frames.length, 1);
  timing.newMatch();
  equip(1);
  const before = captures;
  step(.4);
  assert.equal(timing.report().firstScope, null);
  step(.86, 230);
  for (let i = 0; i < 12; i++) step(1);
  const overlay = timing.report();
  assert.equal(captures, before);
  assert.equal(overlay.firstScope.type, 'overlay');
  assert.equal(overlay.firstScope.frames.length, 8);
  assert.deepEqual(overlay.worst.scope, { type: 'overlay', progress: .86, overlayVisible: true,
    lensDrawn: false, lensResized: false, lensSize: null });
});

test('boot submits populated effect draws offscreen and releases scratch state even on failure', async () => {
  const { g, equip, events } = await inputFixture(['m4']);
  equip();
  const fx = g.effects = new Effects(g), flash = g.viewmodel.flash;
  const v = g.renderer, r = v.renderer, previous = {};
  const meshes = [fx.shells.mesh, fx.tracerMesh, fx.decals.concrete.mesh, fx.decals.blood.mesh];
  const parents = [...meshes, flash.front, flash.side].map(m => m.parent);
  const original = v.scene.children.slice();
  v.composer = { inputBuffer: new WebGLRenderTarget(640, 360, { type: HalfFloatType }) };
  for (const fail of [false, true]) {
    let bound = [previous, 2, 1], draws = 0, disposed = 0;
    Object.assign(r, {
      getRenderTarget: () => bound[0], getActiveCubeFace: () => bound[1], getActiveMipmapLevel: () => bound[2],
      setRenderTarget(...next) { bound = next; },
      shadowMap: { autoUpdate: true, needsUpdate: true },
      clear() { assert.equal(bound[0].width, 24); },
      render(scene) {
        assert.equal(bound[0].texture.type, HalfFloatType);
        assert.deepEqual(r.shadowMap, { autoUpdate: false, needsUpdate: false });
        const visible = scene.children.filter(o => o.isMesh);
        if (draws++ === 0) {
          bound[0].addEventListener('dispose', () => disposed++);
          for (const mesh of meshes) {
            assert.ok(visible.includes(mesh));
            assert.equal(mesh.count, 1);
          }
          const scratch = new Set(visible.filter(o => !o.isInstancedMesh).map(o => o.geometry));
          assert.equal(scratch.size, 2);
          for (const geo of scratch) {
            assert.equal(geo.instanceCount, 1);
            assert.ok(geo.attributes.iMisc.getX(0) > 0 && geo.attributes.iCol.getW(0) > 0);
            geo.addEventListener('dispose', () => disposed++);
          }
          if (fail) throw Error('interrupted');
        } else {
          assert.deepEqual(visible.map(o => o.material), [flash.front.material, flash.side.material]);
          assert.equal(flash.visible, false);
        }
      },
    });
    if (fail) assert.throws(() => drawFirstEffects(g), /interrupted/);
    else drawFirstEffects(g);
    assert.equal(draws, fail ? 1 : 2);
    assert.equal(disposed, 3);
    assert.deepEqual(bound, [previous, 2, 1]);
    assert.deepEqual(r.shadowMap, { autoUpdate: true, needsUpdate: true });
    assert.ok(meshes.every(mesh => mesh.count === 0));
    assert.deepEqual([...meshes, flash.front, flash.side].map(m => m.parent), parents);
    assert.deepEqual(v.scene.children, original);
    assert.deepEqual([fx.shells.next, fx.flashes.count, fx.tracers.length, flash.life, events.actions], [0, 0, 0, 0, 0]);
  }
});

test('first local shot and three following frames stay in a report across later actions', async t => {
  const { g, equip, mouse, events } = await inputFixture(['m4']);
  equip();
  for (let i = 0; i < 90; i++) g.update(1 / 60);
  window.__qaSkipRender = false;
  let now = 33589.9;
  t.mock.method(performance, 'now', () => now);
  g.renderer.renderer.info.reset = () => {};
  g.renderer.internalSize = { w: 640, h: 360 };
  g.renderer.render = () => { now += 2.9; };
  g.adaptive = { update() { now += 3; } };
  const timing = new FrameStalls(g);
  g.perf = { timing };
  g.frame = 1359;
  assert.equal(timing.report().firstShot, null);
  mouse(0, true);
  for (let i = 0; i < 21; i++) {
    timing.begin();
    g.update(1 / 60);
    timing.finish();
    now += i === 0 ? 820.3 : 10.7;
  }
  mouse(0, false);
  assert.ok(events.actions > 1);
  const report = timing.report();
  assert.equal(report.firstShot.frame, 1360);
  assert.equal(report.firstShot.frame, report.worst.frame);
  assert.deepEqual(report.firstShot.frames.map(s => s.frame), [1360, 1361, 1362, 1363]);
  assert.equal(report.firstShot.frames[0].frameMs, 826.2);
  assert.equal(report.firstShot.frames[0].gapMs, 820.3);
  assert.equal(report.gpuTiming.firstShotMs, null);
  timing.newMatch();
  assert.equal(timing.report().firstShot, null);
});
