/**
 * Call of Forces v2 weapon finishes.
 *
 * Every finish is a material recipe applied at runtime to all 11 weapons by cloning the
 * weapon's existing PBR materials: the authored normal / AO / roughness maps stay intact and
 * only the finish look (tint, metalness, roughness, emissive, animated surface shader) changes.
 * `modelPath` is an optional swapped GLB (CuiGames free FPS weapon packs, see
 * docs/CODM_ASSETS_GUIDE.md). When present it overrides the base weapon model path for that
 * finish; when null the existing model is re-skinned in place.
 *
 * `reactive` finishes (Mythic) escalate at 1 kill (stage 1), 3 kills (stage 2) and 5+ kills
 * (stage 3) within one life: emissive energy, shader energy and elimination VFX intensity rise.
 */

export const RARITIES = ['common', 'rare', 'epic', 'legendary', 'mythic'];

export const RARITY_META = {
  common: { id: 'common', name: 'Common', color: '#9aa6b2', glow: '#cfd8e0', tier: 0 },
  rare: { id: 'rare', name: 'Rare', color: '#3f8cff', glow: '#7fc4ff', tier: 1 },
  epic: { id: 'epic', name: 'Epic', color: '#b56bff', glow: '#d9b3ff', tier: 2 },
  legendary: { id: 'legendary', name: 'Legendary', color: '#ff9d2e', glow: '#ffd166', tier: 3 },
  mythic: { id: 'mythic', name: 'Mythic', color: '#ff3d6e', glow: '#ff8fd6', tier: 4 },
};

/**
 * tint: linear multipliers over the source albedo (near 1 keeps original colour).
 * shader: 'none' | 'damascus' | 'digital' | 'stripes' | 'magma' | 'cyber' | 'prism' | 'void' | 'diamond'
 * fx: palette handed to Effects.eliminationBurst for this finish's rarity.
 */
export const SKINS = [
  // ---------------------------------------------------------------- Common
  { id: 'factory', name: 'Factory', rarity: 'common', desc: 'Stock parkerized finish.', tint: null, shader: 'none', metalness: 0, roughness: 0, emissive: '#000000', emissiveStrength: 0, swatch: ['#2b2d30', '#3a3c3f', '#17181a'] },
  { id: 'coyote', name: 'Coyote Tan', rarity: 'common', desc: 'Field-worn desert polymer.', tint: [1.65, 1.28, 0.82], shader: 'none', metalness: 0.05, roughness: 0.6, emissive: '#000000', emissiveStrength: 0, swatch: ['#8a7a5c', '#a38f6c', '#3a352a'] },
  { id: 'olive', name: 'Olive Drab', rarity: 'common', desc: 'Classic woodland ordnance paint.', tint: [0.62, 0.78, 0.44], shader: 'none', metalness: 0.08, roughness: 0.62, emissive: '#000000', emissiveStrength: 0, swatch: ['#3f4535', '#596245', '#1e2218'] },
  { id: 'arctic', name: 'Arctic Snow', rarity: 'common', desc: 'High-visibility winter camo.', tint: [2.15, 2.25, 2.4], shader: 'none', metalness: 0.04, roughness: 0.5, emissive: '#000000', emissiveStrength: 0, swatch: ['#dfe8ef', '#aebfcc', '#5a6a76'] },
  { id: 'woodland', name: 'Woodland Digital', rarity: 'common', desc: 'Pixelated forest camouflage.', tint: [0.72, 0.86, 0.58], shader: 'digital', shaderA: '#2f3d22', shaderB: '#6b5b3a', metalness: 0.04, roughness: 0.66, emissive: '#000000', emissiveStrength: 0, swatch: ['#3b4a2a', '#6b5b3a', '#1d2416'] },

  // ---------------------------------------------------------------- Rare
  { id: 'tiger', name: 'Tiger Stripe', rarity: 'rare', desc: 'High-contrast amber and black stripes.', tint: [1.55, 1.08, 0.5], shader: 'stripes', shaderA: '#1a1208', shaderB: '#f0a030', metalness: 0.1, roughness: 0.52, emissive: '#000000', emissiveStrength: 0, swatch: ['#f0a030', '#1a1208', '#7a4a14'] },
  { id: 'urban', name: 'Urban Digital', rarity: 'rare', desc: 'Concrete grey pixel camouflage.', tint: [1.12, 1.2, 1.34], shader: 'digital', shaderA: '#30363e', shaderB: '#8d98a6', metalness: 0.12, roughness: 0.5, emissive: '#000000', emissiveStrength: 0, swatch: ['#8d98a6', '#30363e', '#c8d2dd'] },
  { id: 'bloodhound', name: 'Bloodhound Red', rarity: 'rare', desc: 'Aggressive crimson enamel.', tint: [1.75, 0.34, 0.3], shader: 'none', metalness: 0.25, roughness: 0.42, emissive: '#2a0402', emissiveStrength: 0.25, swatch: ['#b3261f', '#5e0f0c', '#2a0402'] },
  { id: 'cobalt', name: 'Cobalt Blue', rarity: 'rare', desc: 'Anodized cobalt alloy.', tint: [0.34, 0.62, 1.72], shader: 'none', metalness: 0.6, roughness: 0.32, emissive: '#04122e', emissiveStrength: 0.2, swatch: ['#1e57c8', '#0d2f74', '#63a1ff'] },

  // ---------------------------------------------------------------- Epic
  { id: 'gold', name: 'Gold', rarity: 'epic', desc: 'Mirror-polished 24k plating.', tint: [2.45, 1.82, 0.5], shader: 'none', metalness: 0.96, roughness: 0.2, emissive: '#3a2600', emissiveStrength: 0.45, swatch: ['#ffcf4a', '#a46f12', '#fff0b0'] },
  { id: 'platinum', name: 'Platinum', rarity: 'epic', desc: 'Brushed platinum with silver luster.', tint: [2.05, 2.12, 2.22], shader: 'none', metalness: 0.9, roughness: 0.22, emissive: '#2a3038', emissiveStrength: 0.3, swatch: ['#e4ecf2', '#98a6b3', '#f8fcff'] },
  { id: 'damascus', name: 'Damascus', rarity: 'epic', desc: 'Swirling iridescent steel.', tint: [1.5, 1.6, 1.85], shader: 'damascus', shaderA: '#c8dcff', shaderB: '#5a3c8a', metalness: 0.86, roughness: 0.24, emissive: '#3a2a66', emissiveStrength: 0.5, swatch: ['#c8dcff', '#5a3c8a', '#8ff0ff'] },

  // ---------------------------------------------------------------- Legendary
  { id: 'diamond', name: 'Diamond', rarity: 'legendary', desc: 'Faceted crystal plating with cold fire.', tint: [1.9, 2.2, 2.6], shader: 'diamond', shaderA: '#d8f4ff', shaderB: '#58b8ff', metalness: 0.78, roughness: 0.12, emissive: '#78c8ff', emissiveStrength: 0.75, animated: true, swatch: ['#e8fbff', '#58b8ff', '#b388ff'] },
  { id: 'magma', name: 'Magma Pulse', rarity: 'legendary', desc: 'Molten veins pulse beneath scorched steel.', tint: [1.85, 0.52, 0.24], shader: 'magma', shaderA: '#ff7a1a', shaderB: '#3a0d04', metalness: 0.5, roughness: 0.4, emissive: '#ff5a1a', emissiveStrength: 1.15, animated: true, swatch: ['#ff7a1a', '#ffd23f', '#3a0d04'] },
  { id: 'cyber', name: 'Cyber Grid', rarity: 'legendary', desc: 'Live neon circuitry crawling across the frame.', tint: [0.42, 0.88, 1.5], shader: 'cyber', shaderA: '#19e6ff', shaderB: '#0a3c8a', metalness: 0.62, roughness: 0.3, emissive: '#19e6ff', emissiveStrength: 1.1, animated: true, swatch: ['#19e6ff', '#0a3c8a', '#b8fbff'] },

  // ---------------------------------------------------------------- Mythic
  {
    id: 'prism', name: 'Prism Shatter', rarity: 'mythic', desc: 'Shattered light refracted through reactive crystal. Grows deadlier at 1 / 3 / 5 kills.',
    tint: [1.8, 1.8, 2.2], shader: 'prism', shaderA: '#ff7ad9', shaderB: '#6fe6ff', metalness: 0.85, roughness: 0.15,
    emissive: '#b78cff', emissiveStrength: 0.9, animated: true, reactive: [1, 3, 5], stages: ['Dormant', 'Refracting', 'Prismatic', 'Shatterstorm'],
    reactiveBoost: [0, 0.45, 0.85, 1.35], swatch: ['#ff7ad9', '#6fe6ff', '#fff07a'],
  },
  {
    id: 'void', name: 'Void Matter', rarity: 'mythic', desc: 'A singularity bound in alloy. Devours light faster at 1 / 3 / 5 kills.',
    tint: [0.36, 0.26, 0.68], shader: 'void', shaderA: '#8a4dff', shaderB: '#05010f', metalness: 0.7, roughness: 0.25,
    emissive: '#7a3cff', emissiveStrength: 1.1, animated: true, reactive: [1, 3, 5], stages: ['Dormant', 'Event Horizon', 'Singularity', 'Devourer'],
    reactiveBoost: [0, 0.5, 0.95, 1.5], swatch: ['#8a4dff', '#1a0b3a', '#39f0ff'],
  },
];

export const SKIN_BY_ID = Object.fromEntries(SKINS.map((s) => [s.id, s]));
export const DEFAULT_SKIN_ID = 'factory';

/** Rarity elimination VFX palette shared with render/Effects.js. */
export const RARITY_FX = {
  common: { kind: 'dust', colors: [[1.6, 1.45, 1.2], [0.9, 0.86, 0.78]], count: 10, ring: 1.0, shake: 0, light: 0xffd9a0, lightI: 0 },
  rare: { kind: 'sparkdust', colors: [[1.4, 2.2, 3.4], [1.2, 2.2, 3.0]], count: 16, ring: 3.2, shake: 1, light: 0x6fb4ff, lightI: 6 },
  epic: { kind: 'shimmer', colors: [[3.6, 2.6, 0.8], [2.6, 3.2, 4.4]], count: 24, ring: 17.2, shake: 2, light: 0xffd36b, lightI: 10 },
  legendary: { kind: 'legendary', colors: [[3.6, 1.4, 0.4], [1.2, 3.2, 4.4]], count: 34, ring: 19.6, shake: 3, light: 0xff8a3d, lightI: 14 },
  mythic: { kind: 'mythic', colors: [[4.0, 1.2, 2.6], [0.8, 3.4, 4.0], [4.0, 3.6, 0.6]], count: 46, ring: 21.6, shake: 4, light: 0xff5ab4, lightI: 18 },
};

/** Optional swapped model per finish (CuiGames free FPS weapon packs). Null = reskin the base mesh. */
export const SKIN_MODEL_PATHS = {
  prism: { m4: 'models/weapons/cuigames/m4_prism.glb', ak: 'models/weapons/cuigames/ak_prism.glb' },
  void: { m4: 'models/weapons/cuigames/m4_void.glb', awm: 'models/weapons/cuigames/awm_void.glb' },
};

export function skinById(id) {
  return (typeof id === 'string' && Object.hasOwn(SKIN_BY_ID, id) && SKIN_BY_ID[id]) || SKIN_BY_ID[DEFAULT_SKIN_ID];
}

/** Every finish is available on every weapon, with an optional modelPath override. */
export function skinsFor(weaponId) {
  return SKINS.map((skin) => ({ ...skin, modelPath: skin.modelPath ?? SKIN_MODEL_PATHS[skin.id]?.[weaponId] ?? null }));
}

export function skinModelPath(weaponId, skinId) {
  return SKIN_MODEL_PATHS[skinId]?.[weaponId] ?? null;
}

/** Reactive stage index (0..3) for a Mythic finish at `kills` in the current life. */
export function reactiveStage(skin, kills) {
  if (!skin?.reactive) return 0;
  let stage = 0;
  for (let i = 0; i < skin.reactive.length; i++) if (kills >= skin.reactive[i]) stage = i + 1;
  return Math.min(3, stage);
}

export function reactiveBoost(skin, stage) {
  return skin?.reactiveBoost ? skin.reactiveBoost[Math.max(0, Math.min(3, stage))] : 0;
}
