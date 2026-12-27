/**
 * Player identity + competitive progression definitions (Call of Forces v2).
 * Pure data + helpers shared by the lobby profile card, Profile page, kill cards and MVP podium.
 */

export const DEFAULT_PROFILE = {
  name: 'Gab',
  card: 'midnight',
  avatar: 'vanguard',
  operator: 'vanguard',
  frame: 'tactical',
};

export const CALLING_CARDS = [
  { id: 'midnight', name: 'Midnight Ops', rarity: 'common', motif: 'reticle', colors: ['#0a1220', '#14263f', '#2a4a72'], accent: '#59c2ff' },
  { id: 'gold', name: 'Gold Sovereign', rarity: 'epic', motif: 'crown', colors: ['#2a1d06', '#6b4a10', '#c9952a'], accent: '#ffd45e' },
  { id: 'crimson', name: 'Crimson Wolf', rarity: 'rare', motif: 'wolf', colors: ['#240709', '#5c1016', '#a51c26'], accent: '#ff5a6a' },
  { id: 'cyber', name: 'Cyber Circuit', rarity: 'legendary', motif: 'circuit', colors: ['#031a24', '#073a4a', '#0c6076'], accent: '#2ff0ff' },
  { id: 'arctic', name: 'Arctic Ghost', rarity: 'rare', motif: 'snow', colors: ['#1a2a38', '#4a6a80', '#a8c8dc'], accent: '#d8f4ff' },
  { id: 'magma', name: 'Magma Core', rarity: 'legendary', motif: 'magma', colors: ['#240a02', '#6e2208', '#c94a12'], accent: '#ffb347' },
  { id: 'prism', name: 'Prism Shatter', rarity: 'mythic', motif: 'prism', colors: ['#1a0a2a', '#4a1a6a', '#2a5a8a'], accent: '#ff8fe0' },
  { id: 'void', name: 'Void Reaper', rarity: 'mythic', motif: 'void', colors: ['#08040f', '#22103f', '#3a1a6e'], accent: '#a070ff' },
];

export const CARD_BY_ID = Object.fromEntries(CALLING_CARDS.map((c) => [c.id, c]));

export const AVATARS = [
  { id: 'vanguard', name: 'Vanguard', colors: ['#3f4a2e', '#b9c46a'] },
  { id: 'spectre', name: 'Spectre', colors: ['#14161b', '#ff3344'] },
  { id: 'phantom', name: 'Phantom', colors: ['#0b1622', '#35f2ff'] },
  { id: 'crimson', name: 'Crimson', colors: ['#3a0b10', '#ff2a3a'] },
  { id: 'jackal', name: 'Jackal', colors: ['#4b5a2e', '#ffb03a'] },
  { id: 'frostbite', name: 'Frostbite', colors: ['#5a6672', '#9fe6ff'] },
];

export const AVATAR_BY_ID = Object.fromEntries(AVATARS.map((a) => [a.id, a]));

export const RANK_FRAMES = [
  { id: 'standard', name: 'Standard', colors: ['#39414c', '#8b98a8'], accent: '#c8d2dd' },
  { id: 'tactical', name: 'Tactical', colors: ['#1a2a3a', '#3f7fb0'], accent: '#59c2ff' },
  { id: 'gold', name: 'Gold Aegis', colors: ['#3a2a08', '#b8892a'], accent: '#ffd45e' },
  { id: 'mythic', name: 'Mythic Nova', colors: ['#2a0a3a', '#7a2ab8'], accent: '#ff8fe0' },
];

export const FRAME_BY_ID = Object.fromEntries(RANK_FRAMES.map((f) => [f.id, f]));

/** Competitive ladder: Rookie -> Veteran -> Elite -> Pro -> Master -> Grandmaster -> Legendary. */
export const COMPETITIVE_RANKS = [
  { name: 'Rookie', min: 0, color: '#9aa6b2', glow: '#cfd8e0', tier: 0 },
  { name: 'Veteran', min: 500, color: '#62b0ff', glow: '#a8d4ff', tier: 1 },
  { name: 'Elite', min: 1200, color: '#3fe0a0', glow: '#9ff5d0', tier: 2 },
  { name: 'Pro', min: 2200, color: '#b56bff', glow: '#dcb8ff', tier: 3 },
  { name: 'Master', min: 3500, color: '#ffc83d', glow: '#ffe29a', tier: 4 },
  { name: 'Grandmaster', min: 5000, color: '#ff8a3d', glow: '#ffc59a', tier: 5 },
  { name: 'Legendary', min: 7000, color: '#ff3d6e', glow: '#ff9ab5', tier: 6 },
];

export const RANK_RP_DELTA = { win: 120, draw: 55, loss: -35 };

/** Rank for a given RP total (clamped >= 0). */
export function rankForRp(rp) {
  const points = Math.max(0, Number.isFinite(Number(rp)) ? Number(rp) : 0);
  let index = 0;
  for (let i = 0; i < COMPETITIVE_RANKS.length; i++) if (points >= COMPETITIVE_RANKS[i].min) index = i;
  const rank = COMPETITIVE_RANKS[index];
  const next = COMPETITIVE_RANKS[index + 1] || null;
  const span = next ? next.min - rank.min : 1;
  const into = points - rank.min;
  return {
    index, name: rank.name, color: rank.color, glow: rank.glow, tier: rank.tier, rp: points,
    next: next ? next.name : null, nextAt: next ? next.min : null,
    into: next ? into : 0, need: next ? span : 0,
    frac: next ? Math.min(1, Math.max(0, into / span)) : 1,
    // "Grandmaster I / II / III" style division shown beside the rank name.
    division: Math.min(3, Math.floor((next ? into / span : 0) * 3) + 1),
  };
}

/** Match RP change: result base + small performance bonus, never drops below 0 total. */
export function rpDeltaFor(result, score = 0, kills = 0) {
  const base = result === 'VICTORY' ? RANK_RP_DELTA.win : result === 'DRAW' ? RANK_RP_DELTA.draw : RANK_RP_DELTA.loss;
  if (base < 0) return base;
  return base + Math.min(60, Math.floor(score / 50) * 5 + Math.floor(kills / 3) * 5);
}

export function sanitizeProfile(p) {
  const src = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  const name = typeof src.name === 'string' ? src.name.replace(/[<>]/g, '').trim().slice(0, 16) : '';
  return {
    name: name || DEFAULT_PROFILE.name,
    card: typeof src.card === 'string' && Object.hasOwn(CARD_BY_ID, src.card) ? src.card : DEFAULT_PROFILE.card,
    avatar: typeof src.avatar === 'string' && Object.hasOwn(AVATAR_BY_ID, src.avatar) ? src.avatar : DEFAULT_PROFILE.avatar,
    operator: typeof src.operator === 'string' && /^[a-z]+$/.test(src.operator) ? src.operator : DEFAULT_PROFILE.operator,
    frame: typeof src.frame === 'string' && Object.hasOwn(FRAME_BY_ID, src.frame) ? src.frame : DEFAULT_PROFILE.frame,
  };
}

/** Inline style string for a calling-card background (gradient + motif accent). */
export function cardStyle(cardId) {
  const c = CARD_BY_ID[cardId] || CALLING_CARDS[0];
  return `--cc1:${c.colors[0]};--cc2:${c.colors[1]};--cc3:${c.colors[2]};--cca:${c.accent}`;
}

/** Small decorative SVG motif for calling cards / avatars. */
export function cardMotif(cardId) {
  const c = CARD_BY_ID[cardId] || CALLING_CARDS[0];
  const a = c.accent;
  switch (c.motif) {
    case 'crown': return `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M12 46 L6 18 L28 32 L50 10 L72 32 L94 18 L88 46 Z" fill="none" stroke="${a}" stroke-width="3"/><path d="M16 52 H84" stroke="${a}" stroke-width="3"/></svg>`;
    case 'wolf': return `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M18 52 L22 18 L36 30 L50 14 L64 30 L78 18 L82 52 L62 44 L50 52 L38 44 Z" fill="${a}" opacity=".75"/><circle cx="39" cy="34" r="3" fill="#fff"/><circle cx="61" cy="34" r="3" fill="#fff"/></svg>`;
    case 'circuit': return `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M10 50 H30 V30 H50 V12 H74 V34 H90 M30 50 V42 M50 30 H66 V50 H86" fill="none" stroke="${a}" stroke-width="2.5"/><circle cx="50" cy="12" r="4" fill="${a}"/><circle cx="74" cy="34" r="3" fill="${a}"/></svg>`;
    case 'snow': return `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M50 8 V52 M18 20 L82 40 M82 20 L18 40 M42 14 L50 22 L58 14 M42 46 L50 38 L58 46" fill="none" stroke="${a}" stroke-width="2.5"/></svg>`;
    case 'magma': return `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M10 52 L30 26 L42 38 L56 12 L70 36 L82 24 L92 52 Z" fill="${a}" opacity=".6"/><path d="M26 52 L40 34 L52 44 L62 28 L76 52" fill="none" stroke="#fff3c4" stroke-width="2"/></svg>`;
    case 'prism': return `<svg viewBox="0 0 100 60" aria-hidden="true"><path d="M50 8 L84 50 H16 Z" fill="none" stroke="${a}" stroke-width="3"/><path d="M50 8 L42 50 M50 8 L64 50 M30 36 H70" stroke="${a}" stroke-width="1.5" opacity=".7"/></svg>`;
    case 'void': return `<svg viewBox="0 0 100 60" aria-hidden="true"><circle cx="50" cy="30" r="18" fill="none" stroke="${a}" stroke-width="3"/><circle cx="50" cy="30" r="8" fill="${a}" opacity=".8"/><ellipse cx="50" cy="30" rx="30" ry="8" fill="none" stroke="${a}" stroke-width="1.5" opacity=".6" transform="rotate(-20 50 30)"/></svg>`;
    default: return `<svg viewBox="0 0 100 60" aria-hidden="true"><circle cx="50" cy="30" r="20" fill="none" stroke="${a}" stroke-width="2.5"/><path d="M50 4 V20 M50 40 V56 M24 30 H40 M60 30 H76" stroke="${a}" stroke-width="2.5"/><circle cx="50" cy="30" r="3" fill="${a}"/></svg>`;
  }
}

/** Career accuracy helper. */
export function accuracyOf(ms) {
  return ms?.shots ? Math.round((ms.hits / ms.shots) * 100) : 0;
}
