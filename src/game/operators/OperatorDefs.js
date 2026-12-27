import { RARITY_META } from '../weapons/SkinDefs.js';

/**
 * Call of Forces v2 Operators.
 *
 * Operators are material kits applied to the existing rigged soldier models
 * (public/assets/models/characters/soldier_tac.glb and soldier.glb) for bots, the lobby stage, the
 * match room, the first-person sleeves and the MVP podium. `modelPath` optionally swaps in a rigged
 * special-forces soldier (mint.gg free 3D models, see docs/CODM_ASSETS_GUIDE.md); null keeps the
 * shipped rigs.
 *
 * Colour values are linear RGB triples consumed by Character.js PALETTES; sleeve is a hex tint used
 * for the first-person glove/forearm materials.
 */
export const OPERATORS = [
  {
    id: 'vanguard', name: 'Vanguard', rarity: 'common', role: 'Assault',
    desc: 'Urban olive fatigues with a worn plate carrier.',
    colors: {
      clothes: [0.075, 0.095, 0.058], fabric: [0.16, 0.14, 0.09], armor: [0.125, 0.11, 0.075], elements: [0.04, 0.045, 0.038],
      camoA: [0.13, 0.1, 0.06], camoB: [0.03, 0.036, 0.024],
    },
    accent: '#b9c46a', sleeve: [0.55, 0.58, 0.4], glow: null, modelPath: null, swatch: ['#4a513c', '#7a6a4a', '#1b1d17'],
  },
  {
    id: 'dune', name: 'Dune', rarity: 'common', role: 'Support',
    desc: 'Desert tan kit built for open ground.',
    colors: {
      clothes: [0.2, 0.16, 0.1], fabric: [0.3, 0.24, 0.15], armor: [0.24, 0.19, 0.12], elements: [0.12, 0.095, 0.06],
      camoA: [0.24, 0.18, 0.1], camoB: [0.08, 0.065, 0.04],
    },
    accent: '#e0b56a', sleeve: [0.72, 0.58, 0.38], glow: null, modelPath: null, swatch: ['#b08f5a', '#7a613c', '#2c2418'],
  },
  {
    id: 'frostbite', name: 'Frostbite', rarity: 'rare', role: 'Recon',
    desc: 'Arctic white over slate grey with a frost visor.',
    colors: {
      clothes: [0.42, 0.47, 0.52], fabric: [0.55, 0.6, 0.66], armor: [0.36, 0.42, 0.48], elements: [0.2, 0.26, 0.32],
      camoA: [0.6, 0.68, 0.76], camoB: [0.22, 0.28, 0.35],
    },
    accent: '#9fe6ff', sleeve: [0.8, 0.86, 0.92], glow: { color: '#9fe6ff', intensity: 0.5 }, modelPath: null, swatch: ['#cfdae4', '#5a6672', '#9fe6ff'],
  },
  {
    id: 'spectre', name: 'Spectre', rarity: 'rare', role: 'Stealth',
    desc: 'Matte black stealth shell with a crimson visor.',
    colors: {
      clothes: [0.022, 0.024, 0.03], fabric: [0.045, 0.048, 0.055], armor: [0.032, 0.034, 0.04], elements: [0.014, 0.014, 0.016],
      camoA: [0.04, 0.04, 0.045], camoB: [0.09, 0.09, 0.1],
    },
    accent: '#ff3344', sleeve: [0.1, 0.1, 0.12], glow: { color: '#ff2a3a', intensity: 0.8 }, modelPath: null, swatch: ['#15171c', '#2b2e36', '#ff3344'],
  },
  {
    id: 'jackal', name: 'Jackal', rarity: 'epic', role: 'Flanker',
    desc: 'Digital woodland plates with amber optics.',
    colors: {
      clothes: [0.1, 0.14, 0.065], fabric: [0.18, 0.17, 0.09], armor: [0.12, 0.15, 0.08], elements: [0.05, 0.06, 0.035],
      camoA: [0.2, 0.22, 0.09], camoB: [0.04, 0.07, 0.025],
    },
    accent: '#ffb03a', sleeve: [0.5, 0.55, 0.36], glow: { color: '#ffb03a', intensity: 0.7 }, modelPath: null, swatch: ['#4b5a2e', '#2a3519', '#ffb03a'],
  },
  {
    id: 'carbon', name: 'Carbon', rarity: 'epic', role: 'Breacher',
    desc: 'Dark carbon weave trimmed in gold.',
    colors: {
      clothes: [0.04, 0.042, 0.048], fabric: [0.065, 0.065, 0.07], armor: [0.055, 0.055, 0.06], elements: [0.028, 0.028, 0.032],
      camoA: [0.07, 0.07, 0.075], camoB: [0.02, 0.02, 0.025],
    },
    accent: '#ffc83d', sleeve: [0.16, 0.16, 0.18], glow: { color: '#ffc83d', intensity: 0.75 }, modelPath: null, swatch: ['#26282c', '#111214', '#ffc83d'],
  },
  {
    id: 'crimson', name: 'Crimson', rarity: 'legendary', role: 'Black Ops',
    desc: 'Black operations rig with blood-red ceramic plates.',
    colors: {
      clothes: [0.03, 0.028, 0.032], fabric: [0.055, 0.045, 0.05], armor: [0.42, 0.045, 0.05], elements: [0.02, 0.018, 0.02],
      camoA: [0.5, 0.05, 0.06], camoB: [0.05, 0.02, 0.025],
    },
    accent: '#ff2a3a', sleeve: [0.22, 0.08, 0.09], glow: { color: '#ff2030', intensity: 1.15 }, modelPath: null, swatch: ['#4a0b10', '#141014', '#ff2a3a'],
  },
  {
    id: 'phantom', name: 'Phantom', rarity: 'mythic', role: 'Specter',
    desc: 'Obsidian shell veined with cold cyan energy.',
    colors: {
      clothes: [0.018, 0.022, 0.034], fabric: [0.03, 0.04, 0.06], armor: [0.02, 0.055, 0.085], elements: [0.012, 0.018, 0.03],
      camoA: [0.05, 0.35, 0.5], camoB: [0.014, 0.018, 0.03],
    },
    accent: '#35f2ff', sleeve: [0.07, 0.14, 0.2], glow: { color: '#35f2ff', intensity: 1.5 }, modelPath: null, swatch: ['#0b1622', '#123c52', '#35f2ff'],
  },
];

export const OPERATOR_BY_ID = Object.fromEntries(OPERATORS.map((o) => [o.id, o]));
export const DEFAULT_OPERATOR_ID = 'vanguard';

export function operatorById(id) {
  return (typeof id === 'string' && Object.hasOwn(OPERATOR_BY_ID, id) && OPERATOR_BY_ID[id]) || OPERATOR_BY_ID[DEFAULT_OPERATOR_ID];
}

export function operatorRarity(op) {
  return RARITY_META[op?.rarity] || RARITY_META.common;
}

/** Deterministic varied operator for the nth bot on a team (avoids identical squads). */
export function operatorForBot(team, index) {
  const order = team === 0
    ? ['vanguard', 'frostbite', 'carbon', 'jackal', 'dune', 'spectre', 'crimson', 'phantom']
    : ['dune', 'spectre', 'jackal', 'crimson', 'frostbite', 'vanguard', 'phantom', 'carbon'];
  return order[((index % order.length) + order.length) % order.length];
}

/** Operator ids the player can equip. */
export const OPERATOR_IDS = OPERATORS.map((o) => o.id);
