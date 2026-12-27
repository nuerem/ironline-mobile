import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Effects } from '../../src/render/Effects.js';
import { RARITY_FX } from '../../src/game/weapons/SkinDefs.js';

function stubCanvas(t) {
  const gradient = () => ({ addColorStop() {} });
  const context = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: gradient, createRadialGradient: gradient, putImageData() {}, fillRect() {},
  };
  const original = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => {
    if (original) globalThis.document = original;
    else delete globalThis.document;
  });
}

test('every elimination rarity creates finite, active effect particles', (t) => {
  stubCanvas(t);
  const fx = new Effects({
    renderer: { scene: new THREE.Scene() },
    physics: { raycast: () => null },
    settings: { quality: 0 },
  });
  const pools = [fx.dust, fx.sparks, fx.flashes, fx.fire, fx.fx];
  const camera = new THREE.PerspectiveCamera();
  for (const [rarity, meta] of Object.entries(RARITY_FX)) {
    fx.reset();
    fx.eliminationBurst(new THREE.Vector3(0, 1, 0), rarity, 3, rarity === 'mythic' ? 'void' : '');
    fx.update(0, camera);
    const active = pools.reduce((sum, pool) => sum + pool.count, 0);
    assert(active > 0, `${rarity} produced no particles`);
    for (const pool of pools) {
      assert.equal(pool.geo.instanceCount, pool.count);
      for (let i = 0; i < pool.count; i++) {
        assert(Number.isFinite(pool.geo.attributes.iPos.getX(i)));
        assert(Number.isFinite(pool.geo.attributes.iMisc.getX(i)));
        assert(Number.isFinite(pool.geo.attributes.iCol.getW(i)));
      }
    }
    assert(meta.colors.length > 0);
  }
});
