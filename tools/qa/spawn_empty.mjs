// Empty or temporarily unavailable spawn tables must not break deployment.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Match } from '../../src/game/Match.js';

const actor = { team: 0, position: new THREE.Vector3(4, 5, 6), yaw: 1.25 };
const game = {
  mode: { teams: true, control: null },
  level: { spawns: { 0: [], 1: [] } },
  actors: [], time: 12,
  physics: { lineOfSight: () => false },
};
const match = new Match(game);
const spawn = match.pickSpawn(actor);
assert(spawn.pos.equals(actor.position));
assert.notStrictEqual(spawn.pos, actor.position, 'callers must not receive the actor position by reference');
assert.equal(spawn.yaw, actor.yaw);
assert.equal(actor.spawnTime, game.time);

// Filtering every pad has the same safe fallback, even when a table exists.
game.level.spawns = {
  0: [{ pos: new THREE.Vector3(), yaw: 0, lastUsed: -Infinity }],
  1: [], ffa: [],
};
game.mode.control = { center: new THREE.Vector3(), radius: 2 };
const filtered = match.pickSpawn(actor);
assert(filtered.pos.equals(actor.position));
assert.equal(filtered.yaw, actor.yaw);
console.log('Empty and fully filtered spawn tables use a safe deployment fallback.');
