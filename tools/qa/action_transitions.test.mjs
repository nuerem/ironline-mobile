import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { FPAnims } from '../../src/game/weapons/FPAnims.js';
import { inputFixture } from './input_fixture.mjs';

const { g, camera, equip, mouse, tap, wheel, blur, lock } = await inputFixture(['awm', 'p226']);
const vm = g.viewmodel;
vm.models.tplAnims = new FPAnims(JSON.parse(await readFile(
  new URL('../../public/assets/anims/fp_rifle_anims.json', import.meta.url), 'utf8')));
let step;
function tick(n = 1) { for (let i = 0; i < n; i++) g.update(step); }
function until(done) {
  for (let n = 0; n < 6 / step && !done(); n++) tick();
  assert(done(), 'action failed to settle');
}
function ready(hz, toggle = false) {
  step = 1 / hz;
  g.settings.toggleAds = toggle;
  g._adsToggle = false;
  for (const w of g.inventory) w.resetForSpawn();
  const current = equip();
  tick(hz);
  current.ammo = 2;
  g.inventory[1].ammo = 4;
  return current;
}

for (const hz of [30, 60, 120, 240]) {
  test(hz + ' Hz zoom releases for the reload and follows the latest aim intent afterwards', () => {
    for (const toggle of [false, true]) for (const resume of [true, false]) {
      const w = ready(hz, toggle);
      mouse(2, true);
      if (toggle) mouse(2, false);
      tick(hz);
      assert(vm.hidden && w.adsT === 1);
      tap('KeyR'); tick();
      assert.equal(w.state, 'reload');
      assert(w.adsT > 0, 'zoom snapped off');
      tick(hz / 2);
      assert.equal(w.adsT, 0);
      assert(!vm.hidden && vm.rig.root.visible && vm.reloading);
      assert.equal(g.fpcam.zoom, 1);
      tick(hz / 3); // Allow the independent camera spring to settle.
      assert(Math.abs(camera.fov - g.fpcam.hipFov) < 0.2);
      if (!resume) {
        if (toggle) mouse(2, true);
        mouse(2, false);
      }
      until(() => w.state !== 'reload');
      assert.equal(w.adsT, 0);
      assert(!vm.reloading);
      tick(hz);
      assert.equal(w.adsT, Number(resume));
      assert.equal(vm.hidden, resume);
    }
  });

  test(hz + ' Hz incoming draw never inherits the outgoing zoom or reload pose', () => {
    for (const reload of [false, true]) {
      const w = ready(hz);
      mouse(2, true); tick(hz);
      if (reload) { tap('KeyR'); tick(hz); }
      tap('Digit2'); tick();
      until(() => g.slot === 1);
      assert.equal(w.adsT, 0);
      assert.equal(g.fpcam.zoom, 1);
      assert(camera.fov > g.fpcam.hipFov * 0.7);
      assert(!vm.hidden && !vm.reloading);
      assert.equal(vm.reloadBlend, 0);
      assert.equal(vm.equipT, 0);
      assert(Math.abs(vm.viewCam.fov - g.settings.viewmodelFov) < 0.01);
      tick(hz);
      assert.equal(g.currentWeapon.adsT, 1);
    }
  });

  test(hz + ' Hz a reload during a switch runs once and only after the new draw', () => {
    for (const phase of ['same frame', 'lower', 'draw', 'reverse draw']) {
      ready(hz);
      tap('Digit2');
      if (phase !== 'same frame') tick();
      if (phase.includes('draw')) {
        until(() => g.slot === 1);
        tick();
        if (phase === 'reverse draw') {
          tap('Digit1'); tick();
          tap('Digit2'); tick();
          assert(!vm.holstering && vm.equipT < 0.5);
          assert.equal(g.currentWeapon.state, 'equip');
        }
      }
      tap('KeyR');
      g.update(0.0763);
      until(() => g.slot === 1 && g.currentWeapon.state !== 'equip');
      const w = g.currentWeapon;
      assert.equal(w.state, 'reload', phase);
      assert(vm.equipT >= 1 - 1e-8 && vm.reloading);
      assert.equal(w.ammo, 4);
      assert.equal(g.inventory[0].ammo, 2);
      until(() => w.state !== 'reload');
      tick(hz);
      assert.equal(w.state, 'idle');
    }
  });
}

test('a deferred reload expires on changing slots, losing control or replacing the action', () => {
  for (const action of ['blur', 'unlock', 'return', 'inspect', 'click', 'death', 'earlier tap']) {
    ready(60);
    if (action === 'earlier tap') tap('KeyR');
    tap('Digit2');
    if (action !== 'earlier tap') { tick(); tap('KeyR'); }
    tick();
    if (action === 'blur') blur();
    if (action === 'unlock') { lock(false); lock(true); }
    if (action === 'return') tap('Digit1');
    if (action === 'death') { g.player.alive = false; tick(); g.player.alive = true; }
    if (action === 'click') { mouse(0, true); mouse(0, false); }
    if (action === 'inspect') { until(() => g.slot === 1); tap('KeyI'); }
    tick(60);
    assert.equal(g.currentWeapon.state, action === 'inspect' ? 'inspect' : 'idle', action);
    if (g.slot === 0) { tap('Digit2'); tick(60); }
    assert.equal(g.inventory[1].ammo, 4, action);
    assert(!vm.reloading);
  }
});

test('wheel and rebound keys respect the final request across a missed frame', () => {
  g.input.bindings.reload = ['KeyH'];
  try {
    for (const sequence of ['HR', 'RH', 'R1', '1R', 'R1R']) {
      ready(60);
      for (const key of sequence) {
        if (key === 'R') wheel(100);
        else tap(key === '1' ? 'Digit1' : 'KeyH');
      }
      g.update(0.0763);
      tick(60);
      assert.equal(g.slot, sequence.endsWith('1') ? 0 : 1, sequence);
      assert.equal(g.currentWeapon.state, sequence.endsWith('H') ? 'reload' : 'idle', sequence);
    }
  } finally { g.input.bindings.reload = ['KeyR']; }
});

test('repeated reversals keep the outgoing pose busy until the handoff', () => {
  const w = ready(60);
  tap('Digit2'); tick(6);
  for (let i = 0; i < 45; i++) {
    tap('Digit1'); tick();
    tap('Digit2'); tick();
    assert(vm.holstering && g.slot === 0);
    assert.equal(w.state, 'equip');
  }
  tap('KeyR'); tick(60);
  assert.equal(g.slot, 1);
  assert.equal(g.currentWeapon.state, 'reload');
});

test('a simultaneous aim and reload never flashes zoom on a long frame', () => {
  for (const slot of [0, 1]) {
    ready(60);
    const w = equip(slot);
    tick(60);
    w.ammo = 2;
    tap('KeyR'); mouse(2, true);
    g.update(0.0763);
    assert.equal(w.state, 'reload');
    assert.equal(w.adsT, 0);
    assert.equal(g.fpcam.zoom, 1);
    tick(15);
    assert.equal(w.adsT, 0);
    until(() => w.state === 'idle');
    tick(60);
    assert.equal(w.adsT, 1);
  }
});
