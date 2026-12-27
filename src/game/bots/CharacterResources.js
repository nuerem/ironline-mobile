/**
 * Release resources owned by one Character instance.
 *
 * Character templates, operator material sets, weapon geometry and their maps are shared and
 * remain alive for later actors. Skeletons (including shadow-proxy skeletons), the two armband
 * meshes' shared geometry and optional debug resources belong to this instance.
 */
export function disposeCharacterModel(model) {
  if (!model) return;
  model.weaponObj?.removeFromParent?.();
  for (const drop of model.magsDropped ?? []) drop?.obj?.removeFromParent?.();
  model.root?.removeFromParent?.();

  const owned = new Set();
  model.root?.traverse?.((object) => {
    if (object.isSkinnedMesh && object.skeleton) owned.add(object.skeleton);
    if (object === model.lArmBand || object === model.rArmBand) owned.add(object.geometry);
  });
  if (model._dbg) {
    model._dbg.removeFromParent?.();
    for (const mesh of model._dbg.children ?? []) {
      if (mesh.geometry) owned.add(mesh.geometry);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (material) owned.add(material);
      }
    }
  }
  for (const resource of owned) {
    try { resource?.dispose?.(); } catch { /* continue releasing the remaining instance resources */ }
  }
  try { model.mixer?.stopAllAction?.(); } catch { /* the mixer may already be torn down */ }
}
