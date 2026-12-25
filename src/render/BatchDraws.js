// The composer alternates buffers. Reuse one filter per target until the
// camera, scene or underlying renderer hook changes.
const filters = new WeakMap();

// Three r186 culls batches in onBeforeRender, but still sets up textures,
// programs and vertex bindings for empty draws. Read the final count, so
// culling, per-camera detail history and later reactivation remain intact.
export function skipEmptyBatches(direct, scene, camera, target) {
  const cached = filters.get(target);
  if (cached && cached.direct === direct && cached.scene === scene && cached.camera === camera) return cached.draw;
  const draw = function (eye, world, geometry, material, object, group) {
    if (eye === camera && world === scene) {
      const count = object.isBatchedMesh ? object._multiDrawCount
        : object.isInstancedMesh ? object.count
        : geometry.isInstancedBufferGeometry ? geometry.instanceCount : undefined;
      if (count === 0 && this.getRenderTarget() === target) return;
    }
    return direct.call(this, eye, world, geometry, material, object, group);
  };
  filters.set(target, { direct, scene, camera, draw });
  return draw;
}
