import test from 'node:test';
import assert from 'node:assert/strict';
import { inputFixture } from './input_fixture.mjs';

test('a 50 ms direction tap survives a 76.3 ms frame without affecting the next frame', async () => {
  const {g, key, p, equip, input, blur} = await inputFixture(['m4']);
  function reset() {
    equip();
    for (let i = 0; i < 90; i++) g.update(1/60);
  }
  function move(first) {
    reset();
    const start = p.position.z;
    key('KeyW', true, 5);
    if (first > 55) key('KeyW', false, 55);
    g.update(first/1000);
    if (first < 55) {
      g.update(1/60); g.update(1/60);
      key('KeyW', false, 55);
    }
    assert.equal(input.movementTaps(), null);
    for (let i = 0; i < 60; i++) g.update(1/60);
    assert.ok(Math.abs(p.velocity.z) < .001);
    return start-p.position.z;
  }
  const regular = move(1000/60), slow = move(76.3);
  assert.ok(regular > .10 && Math.abs(regular-slow) < .005);
  reset();
  key('KeyA', true, 0); key('KeyA', false, 35);
  assert.deepEqual(input.movementTaps(), {x: -.035, y: 0});
  key('KeyD', true, 36);
  assert.equal(input.movementTaps(), null, 'held direction wins over a previous tap');
  key('KeyD', false, 55);
  blur();
  assert.equal(input.movementTaps(), null);
  assert.equal(input.is('right'), false);
});
