import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { characterTemplate } from './character_fixture.mjs';
import { disposeCharacterModel } from '../../src/game/bots/CharacterResources.js';

test('character cleanup releases instance-owned resources without disposing shared template assets', async () => {
  const template = await characterTemplate();
  const first = template.instance(0);
  const second = template.instance(0);
  const scene = new THREE.Scene();
  scene.add(first.root, second.root);
  const firstSkeleton = first.root.getObjectByProperty('isSkinnedMesh', true).skeleton;
  const firstBands = new Set([first.lArmBand, first.rArmBand].filter(Boolean).map((mesh) => mesh.geometry));
  const secondSkeleton = second.root.getObjectByProperty('isSkinnedMesh', true).skeleton;
  const secondBand = second.lArmBand?.geometry;
  assert.notEqual(firstSkeleton, secondSkeleton);
  assert.notEqual(firstBands.values().next().value, secondBand);
  const sharedTemplateMaterial = Object.values(template.materials.friendly).find((material) => material?.isMaterial);
  let skeletonDisposals = 0;
  let bandDisposals = 0;
  let templateDisposals = 0;
  const disposeSkeleton = firstSkeleton.dispose.bind(firstSkeleton);
  firstSkeleton.dispose = () => { skeletonDisposals++; disposeSkeleton(); };
  for (const geometry of firstBands) geometry.addEventListener('dispose', () => bandDisposals++);
  sharedTemplateMaterial?.addEventListener?.('dispose', () => templateDisposals++);
  disposeCharacterModel(first);
  assert.equal(first.root.parent, null);
  assert.equal(skeletonDisposals, 1);
  assert.equal(bandDisposals, firstBands.size);
  assert.equal(templateDisposals, 0);
  assert.equal(second.root.parent, scene);
  assert.equal(second.root.getObjectByProperty('isSkinnedMesh', true).skeleton, secondSkeleton);
  disposeCharacterModel(second);
  assert.equal(second.root.parent, null);
});

test('lobby stage disposal releases preview resources and its WebGL context', async () => {
  const { LobbyStage } = await import('../../src/ui/LobbyStage.js');
  const stage = Object.create(LobbyStage.prototype);
  let skeletonDisposals = 0, bandDisposals = 0, rendererDisposals = 0, contextLosses = 0, removed = false;
  const skeleton = new THREE.Skeleton([new THREE.Bone()]);
  const geometry = new THREE.BoxGeometry();
  const disposeSkeleton = skeleton.dispose.bind(skeleton);
  skeleton.dispose = () => { skeletonDisposals++; disposeSkeleton(); };
  geometry.addEventListener('dispose', () => bandDisposals++);
  const mesh = new THREE.Mesh(geometry);
  mesh.isSkinnedMesh = true;
  mesh.skeleton = skeleton;
  const root = new THREE.Group();
  root.add(mesh);
  Object.assign(stage, {
    _destroyed: false,
    hide() {},
    _characters: [{ root, lArmBand: mesh, rArmBand: mesh, weaponObj: new THREE.Group() }],
    _mixers: [], _ownedMats: [], _stageMats: [], _listeners: [],
    slots: null, renderer: { dispose: () => rendererDisposals++, forceContextLoss: () => contextLosses++ },
    canvas: { remove: () => { removed = true; }, style: {} },
  });
  stage.dispose();
  assert.equal(skeletonDisposals, 1);
  assert.equal(bandDisposals, 1);
  assert.equal(rendererDisposals, 1);
  assert.equal(contextLosses, 1);
  assert.equal(removed, true);
  assert.equal(stage.renderer, null);
});
