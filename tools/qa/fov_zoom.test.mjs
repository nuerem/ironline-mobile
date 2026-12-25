import assert from 'node:assert/strict';
import test from 'node:test';
import { CustomBlending, Raycaster, Vector3 } from 'three';
import { inputFixture } from './input_fixture.mjs';
import { GunModels } from '../../src/game/weapons/GunModels.js';
import { WEAPONS } from '../../src/game/weapons/WeaponDefs.js';
import { FrameStalls } from '../../src/render/FrameStalls.js';
import { SCOPE_DIAMETER_VMIN } from '../../src/render/Zoom.js';

async function fixture() {
  const f = await inputFixture(['m4', 'm24', 'awm', 'vss', 'scar']);
  const { HUD } = await import('../../src/ui/HUD.js');
  const { g } = f, view = g.renderer, r = view.renderer;
  // Apply the live loader's metadata so integrated panes use their own
  // diameters instead of falling back to the shared attachment.
  const models = new GunModels({});
  for (const [key, mesh] of Object.entries(g.viewmodel.models.src)) models._prepGun(key, mesh);
  const calls = { captures: 0, frames: 0, foreground: 0 };
  let target;
  r.info.reset = () => {};
  r.shadowMap = {};
  r.getRenderTarget = () => target;
  r.setRenderTarget = value => { target = value; };
  r.render = (scene, camera) => {
    assert.equal(camera, g.viewmodel.scopeCam);
    assert.equal(target, g.viewmodel.scopeRT);
    calls.captures++;
  };
  view.internalSize = { w: 1280, h: 720 };
  view.render = (dt, health, foreground) => {
    r.info.render.frame++;
    calls.frames++;
    if (foreground) calls.foreground++;
  };
  const el = () => ({ style: { setProperty(k, value) { this[k] = value; } }, classList: { toggle() {} } });
  const hud = Object.assign(Object.create(HUD.prototype), { game: g, _cache: {},
    el: { scope: el(), scopeZoom: el(), breath: el(), scopeGlare: el() } });
  g.hud.update = () => hud._updateScope();
  window.__qaSkipRender = false;
  function tick(n, hz = 60) {
    for (let i = 0; i < n; i++) g.update(1 / hz);
  }
  return { ...f, tick, calls, hud };
}

test('default zoom uses the main projection at each power and preserves screen-space mouse response', async () => {
  const { g, p, camera, mouse, move, equip, tick, calls, hud } = await fixture();
  const vm = g.viewmodel;
  // Measure the input delta before the independent breathing animation.
  const look = p.look.bind(p);
  let delta;
  p.look = (...args) => {
    const start = p.yaw;
    look(...args);
    delta = start - p.yaw;
  };
  const select = (slot, optic) => {
    const w = g.inventory[slot];
    w.setLoadout({ ...WEAPONS[w.id].defaults, optic });
    equip(slot);
    g.fpcam.resetForSpawn();
    return w;
  };
  for (const [slot, optic, power, hz, aspect] of [
    [0, 'scope15', 1.5, 60, 16 / 9], [0, 'scope2', 2, 120, 9 / 16],
    [4, 'scope25', 2.5, 30, 21 / 9], [4, 'acog', 3.5, 60, 16 / 9],
    [1, 'scope25', 2.5, 30, 21 / 9], [1, 'acog', 3.5, 60, 16 / 9],
    [2, 'sniper', 8, 60, 16 / 9], [2, 'sniper', 4, 60, 4 / 3],
  ]) {
    camera.aspect = vm.viewCam.aspect = aspect;
    camera.updateProjectionMatrix();
    vm.viewCam.updateProjectionMatrix();
    const w = select(slot, optic);
    if (power === 4 && w.zoom() !== 4) w.toggleZoom();
    tick(hz * 2, hz);
    const base = camera.projectionMatrix.elements[5];
    const turn = () => {
      move(4, 0);
      tick(1, hz);
      return delta;
    };
    const normal = turn();
    mouse(2, true);
    tick(hz * 2, hz);
    const measured = camera.projectionMatrix.elements[5] / base;
    assert.equal(w.zoom(), power);
    const framed = slot === 0 || slot === 4;
    if (optic === 'sniper' || framed) assert.ok(Math.abs(measured / power - 1) < .003);
    else assert.ok(measured > power, optic + ' failed to enlarge the inset');
    assert.equal(hud._scopeReady, !framed);
    if (framed) {
      assert.equal(vm.framedGlassMat.uniforms.marker.value, 1);
      assert.equal(vm.framedGlassMat.uniforms.clearGlass.value, 1);
      assert.ok(vm.rig.root.visible && !vm.hidden);
    } else {
      assert.equal(hud.el.scopeZoom.textContent, power + '×');
      assert.equal(hud.el.scope.style.opacity, '1.000');
      assert.equal(hud.el.scope.style['--breath-display'], optic === 'sniper' ? 'block' : 'none');
    }
    assert.equal(vm.rig.aim.pane.visible, framed);
    assert.equal(vm.holder.visible, framed);
    assert.equal(vm.scopeCam, null);
    assert.equal(vm.scopeRT, null);
    const count = calls.foreground;
    assert.ok(Math.abs(turn() * measured / normal - 1) < .003);
    assert.equal(calls.foreground, count + Number(framed));
    if (!framed && power === 3.5) {
      vm.onFire();
      tick(1, hz);
      assert.ok(vm.zoomPulse > 0 && Number(hud.el.scopeGlare.style.opacity) > 0);
      assert.equal(vm.flash.visible, false);
    }
    mouse(2, false);
    tick(hz * 2, hz);
    assert.equal(hud._scopeReady, false);
    assert.equal(vm.holder.visible, true);
    assert.ok(Math.abs(camera.projectionMatrix.elements[5] / base - 1) < .002);
  }
  for (const optic of ['irons', 'reddot', 'holo']) {
    select(0, optic);
    tick(90);
    mouse(2, true);
    tick(90);
    assert.equal(hud._scopeReady, false);
    assert.equal(vm.holder.visible, true);
    mouse(2, false);
    tick(60);
  }
  assert.equal(calls.captures, 0);
});

test('a projected object fills the same fraction of the circle as in the original inset', async () => {
  const { g, camera, mouse, equip, tick, calls } = await fixture();
  const vm = g.viewmodel;
  // The same camera-relative segment projected into each image. The square
  // inset texture spans one lens diameter. Measure the actual framed mesh
  // or the HUD diameter depending on the housing.
  function fraction(cam, diameter) {
    const top = new Vector3(0, 0.5, -40).applyMatrix4(cam.projectionMatrix);
    const bottom = new Vector3(0, -0.5, -40).applyMatrix4(cam.projectionMatrix);
    return (top.y - bottom.y) / (2 * diameter);
  }
  for (const [slot, optic, aspect, fov, viewmodelFov, hz] of [
    [0, 'scope15', 16 / 9, 100, 52, 30],
    [0, 'scope2', 9 / 16, 90, 52, 60],
    [4, 'acog', 16 / 9, 100, 52, 60],
    [3, 'scope25', 21 / 9, 120, 40, 120],
    [1, 'acog', 16 / 9, 100, 52, 60],
    [2, 'acog', 16 / 9, 100, 52, 60],
    [0, 'acog', 4 / 3, 70, 70, 120],
  ]) {
    Object.assign(g.settings, { fov, viewmodelFov, scopeMode: 'pip' });
    g.applyScopeMode();
    for (const cam of [camera, vm.viewCam]) {
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }
    const w = g.inventory[slot], label = w.id + '/' + optic;
    w.setLoadout({ ...WEAPONS[w.id].defaults, optic });
    equip(slot);
    g.fpcam.resetForSpawn();
    tick(hz, hz);
    mouse(2, true);
    const start = calls.captures;
    tick(hz, hz);
    assert.ok(calls.captures > start && w.adsT === 1, label);
    assert.equal(!!vm.rig.aim.integrated, !!WEAPONS[w.id].fixedOptic, label);
    const inset = fraction(vm.scopeCam, 1);
    const oldDiameter = projectedDiameter(vm);
    mouse(2, false);
    tick(hz, hz);
    const captures = calls.captures;
    g.settings.scopeMode = 'fov';
    g.applyScopeMode();
    mouse(2, true);
    const diameter = vm.rig.aim.framed ? oldDiameter
      : SCOPE_DIAMETER_VMIN / 100 * Math.min(1, aspect);
    let previous = 0;
    for (let i = 0; i < hz && w.adsT < 1; i++) {
      tick(1, hz);
      const current = fraction(camera, diameter);
      assert.ok(current >= previous, label + ' reversed the zoom');
      previous = current;
    }
    assert.ok(Math.abs(previous / inset - 1) < .04, label + ' late zoom ' + previous / inset);
    tick(hz, hz);
    const actual = vm.rig.aim.framed ? projectedDiameter(vm) : diameter;
    const ratio = fraction(camera, actual) / inset;
    assert.ok(Math.abs(ratio - 1) < .003, label + ' framing ratio ' + ratio);
    assert.equal(calls.captures, captures);
    assert.equal(vm.scopeRT, null);
    mouse(2, false);
    tick(hz, hz);
  }
});

function projectedDiameter(vm) {
  vm.viewCam.updateMatrixWorld(true);
  const pane = vm.rig.aim.pane, vertex = new Vector3();
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pane.geometry.attributes.position.count; i++) {
    pane.getVertexPosition(i, vertex).applyMatrix4(pane.matrixWorld).project(vm.viewCam);
    lo = Math.min(lo, vertex.y);
    hi = Math.max(hi, vertex.y);
  }
  return (hi - lo) / 2;
}

test('default SCAR keeps a clear foreground aperture and never activates the full-screen mask', async () => {
  const { g, equip, tick, mouse, hud, calls, camera } = await fixture();
  const w = equip(4), vm = g.viewmodel, { pane } = vm.rig.aim;
  assert.equal(w.id, 'scar');
  assert.equal(w.stats.att.optic, 'acog');
  tick(90);
  const base = camera.projectionMatrix.elements[5];
  const timing = new FrameStalls(g);
  g.perf = { timing };
  mouse(2, true);
  for (let i = 0; i < 90; i++) {
    timing.begin(); tick(1); timing.finish();
    assert.ok(!hud._scopeReady && !hud._scopeOn && vm.holder.visible);
  }
  const entry = timing.report().firstScope;
  assert.equal(entry.type, 'framed');
  assert.ok(entry.frames.every(f => !f.scope.lensDrawn && !f.scope.overlayVisible && f.scope.lensSize === null));
  assert.equal(calls.captures, 0);
  assert.ok(Math.abs(camera.projectionMatrix.elements[5] / base - 3.5) < .01);
  assert.ok(Math.abs(projectedDiameter(vm) - .25) < .003);
  assert.equal(pane.material, vm.framedGlassMat);
  assert.equal(pane.material.blending, CustomBlending);
  assert.ok(pane.material.depthWrite && !pane.material.transparent);
  assert.ok(pane.renderOrder > -1000 && pane.renderOrder < 0);
  const ray = new Raycaster();
  for (const [x, y] of [[0, 0], [.04, .04], [-.04, -.04]]) {
    ray.setFromCamera({ x, y }, vm.viewCam);
    const hits = ray.intersectObject(vm.rig.gun).filter(hit => hit.object.visible &&
      hit.object.material.visible && hit.point.project(vm.viewCam).z >= -1);
    assert.ok(hits[0]?.object === pane, 'opaque model blocks the aperture');
  }
  g.settings.scopeMode = 'pip'; g.applyScopeMode(); tick(30);
  assert.ok(calls.captures > 0 && pane.material === vm.scopeLensMat && pane.renderOrder === 0);
  g.settings.scopeMode = 'fov'; g.applyScopeMode(); tick(60);
  assert.ok(!vm.scopeRT && pane.material === vm.framedGlassMat && pane.renderOrder < 0);
  mouse(2, false); tick(60);
  assert.equal(pane.material.uniforms.marker.value, 0);
  mouse(2, true); tick(6); mouse(2, false); tick(60);
  assert.equal(pane.material.uniforms.clearGlass.value, 0);
  assert.ok(!hud._scopeReady && !vm.hidden);
});

test('changing the mode reuses the current animation, releases the inset and records the new path', async () => {
  const { g, mouse, equip, tick, calls, hud } = await fixture();
  const vm = g.viewmodel, w = equip(1), rig = vm.rig;
  tick(90);
  mouse(2, true);
  tick(60);
  assert.equal(hud._scopeOn, true);
  g.settings.scopeMode = 'pip';
  g.applyScopeMode();
  assert.equal(vm.rig, rig);
  assert.equal(w.adsT, 1);
  tick(20);
  assert.ok(calls.captures > 0);
  assert.equal(hud._scopeReady, false);
  let disposed = 0;
  vm.scopeRT.addEventListener('dispose', () => disposed++);
  g.settings.scopeMode = 'fov';
  g.applyScopeMode();
  assert.equal(disposed, 1);
  assert.equal(vm.scopeLensMat.uniforms.map.value, null);
  assert.equal(vm.scopeRT, null);
  const timing = new FrameStalls(g), captures = calls.captures;
  g.perf = { timing };
  for (let i = 0; i < 12; i++) { timing.begin(); tick(1); timing.finish(); }
  const entry = timing.report().firstScope;
  assert.equal(entry.type, 'overlay');
  assert.ok(entry.frames.every(f => !f.scope.lensDrawn && f.scope.lensSize === null));
  assert.equal(calls.captures, captures);
  assert.equal(hud._scopeOn, true);
  mouse(2, false);
  tick(60);
  mouse(2, true);
  tick(6);
  assert.ok(w.adsT > 0 && w.adsT < .8);
  mouse(2, false);
  tick(60);
  assert.ok(!vm.hidden && !hud._scopeReady && vm.rig.aim.pane.visible);
});
