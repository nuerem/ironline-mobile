/**
 * Shared medal catalogue (HUD, elimination banner, end-of-match & MVP podium).
 * Every medal shares one clipped shield silhouette; tier picks the colour and the glyph tells the story.
 */
const GLYPH = {
  crosshair: '<circle cx="32" cy="31" r="10" fill="none" stroke="currentColor" stroke-width="3.2"/><path d="M32 15v8M32 39v8M16 31h8M40 31h8" stroke="currentColor" stroke-width="3.2"/><circle cx="32" cy="31" r="2.6" fill="currentColor"/>',
  x2: '<text x="32" y="40" text-anchor="middle" font-size="24" font-weight="700" fill="currentColor" font-family="Barlow Condensed, Rajdhani, sans-serif">2×</text>',
  x3: '<text x="32" y="40" text-anchor="middle" font-size="24" font-weight="700" fill="currentColor" font-family="Barlow Condensed, Rajdhani, sans-serif">3×</text>',
  x4: '<text x="32" y="40" text-anchor="middle" font-size="22" font-weight="700" fill="currentColor" font-family="Barlow Condensed, Rajdhani, sans-serif">4×+</text>',
  long: '<path d="M14 40 L46 22" stroke="currentColor" stroke-width="3" stroke-dasharray="4 3"/><circle cx="46" cy="22" r="6" fill="none" stroke="currentColor" stroke-width="3"/>',
  knife: '<path d="M18 44 L40 20 L46 18 L44 24 L22 46 Z" fill="currentColor"/><path d="M16 42 l6 6" stroke="currentColor" stroke-width="4"/>',
  backstab: '<path d="M20 46 L42 20 L47 17 L45 24 L24 47 Z" fill="currentColor"/><path d="M14 30 l8 -8 M17 17 l7 7" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>',
  frag: '<circle cx="31" cy="35" r="10" fill="currentColor"/><rect x="27" y="20" width="8" height="6" fill="currentColor"/><path d="M35 22 q8 -2 8 8" stroke="currentColor" stroke-width="2.6" fill="none"/>',
  cross: '<path d="M21 20 L43 42 M43 20 L21 42" stroke="currentColor" stroke-width="5"/>',
  drop: '<path d="M32 16 C 40 28 43 33 43 37 a11 11 0 0 1 -22 0 c0 -4 3 -9 11 -21z" fill="currentColor"/>',
  revenge: '<path d="M20 28 a12 12 0 1 1 3 12" stroke="currentColor" stroke-width="3.4" fill="none"/><path d="M14 26 l7 4 l3 -8" fill="currentColor"/>',
  chev3: '<path d="M20 22 l12 7 l12 -7 M20 30 l12 7 l12 -7 M20 38 l12 7 l12 -7" stroke="currentColor" stroke-width="3.4" fill="none"/>',
  chev5: '<path d="M20 18 l12 7 l12 -7 M20 26 l12 7 l12 -7 M20 34 l12 7 l12 -7 M20 42 l12 7 l12 -7" stroke="currentColor" stroke-width="3" fill="none"/><circle cx="32" cy="13" r="2.5" fill="currentColor"/>',
  star: '<path d="M32 15 l4.7 10 l11 1.2 l-8.2 7.4 l2.3 10.8 l-9.8 -5.6 l-9.8 5.6 l2.3 -10.8 l-8.2 -7.4 l11 -1.2z" fill="currentColor"/>',
  oneshot: '<path d="M22 42 L42 22" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="40" r="3.4" fill="currentColor"/><path d="M38 16 v12 M33 21 h10" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>',
  bolt: '<path d="M36 14 L20 34 h10 l-4 16 18 -22 h-10z" fill="currentColor"/>',
  flame: '<path d="M32 12 C 38 22 45 27 43 38 a11 11 0 0 1 -22 0 c0 -6 4 -9 7 -14 c2 3 3 5 4 1z" fill="currentColor"/>',
  crown: '<path d="M16 42 L14 24 L24 32 L32 18 L40 32 L50 24 L48 42 Z" fill="currentColor"/>',
  nuke: '<circle cx="32" cy="32" r="4" fill="currentColor"/><path d="M32 12 L25 25 A8 8 0 0 1 39 25 Z M18 44 L31 38 A8 8 0 0 1 39 51 Z M46 44 L33 51 A8 8 0 0 1 25 38 Z" fill="currentColor" opacity=".9"/>',
};

export const MEDALS = {
  headshot: { title: 'HEADSHOT', glyph: 'crosshair', tier: 1 },
  oneshot: { title: 'ONE-SHOT', glyph: 'oneshot', tier: 2 },
  double: { title: 'DOUBLE KILL', glyph: 'x2', tier: 1 },
  triple: { title: 'TRIPLE KILL', glyph: 'x3', tier: 2 },
  quad: { title: 'QUAD KILL', glyph: 'x4', tier: 3 },
  multi: { title: 'MULTI KILL', glyph: 'x4', tier: 3 },
  longshot: { title: 'LONGSHOT', glyph: 'long', tier: 1 },
  melee: { title: 'HUMILIATION', glyph: 'knife', tier: 2 },
  backstab: { title: 'BACKSTAB', glyph: 'backstab', tier: 2 },
  frag: { title: 'FRAG OUT', glyph: 'frag', tier: 1 },
  buzzkill: { title: 'BUZZKILL', glyph: 'cross', tier: 2 },
  firstblood: { title: 'FIRST BLOOD', glyph: 'drop', tier: 2 },
  revenge: { title: 'REVENGE', glyph: 'revenge', tier: 1 },
  fury: { title: 'FURY KILL', glyph: 'flame', tier: 2 },
  streak3: { title: 'KILLSTREAK ×3', glyph: 'chev3', tier: 1 },
  streak5: { title: 'MERCILESS ×5', glyph: 'chev5', tier: 2 },
  streak10: { title: 'UNSTOPPABLE ×10', glyph: 'star', tier: 3 },
  unstoppable: { title: 'UNSTOPPABLE', glyph: 'crown', tier: 3 },
  nuclear: { title: 'NUCLEAR', glyph: 'nuke', tier: 3 },
};

/** Medals surfaced on the animated top-centre elimination banner. */
export const BANNER_MEDALS = ['headshot', 'oneshot', 'longshot', 'backstab', 'melee', 'frag', 'revenge', 'firstblood', 'double', 'triple', 'quad', 'fury', 'buzzkill', 'unstoppable', 'nuclear'];

export function medalSvg(key, size = 64, cls = '') {
  const m = MEDALS[key] || MEDALS.headshot;
  return `<svg class="medal-svg t${m.tier}${cls ? ' ' + cls : ''}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <path class="rim" d="M32 2 L58 12 L58 36 C58 49 46 58 32 62 C18 58 6 49 6 36 L6 12 Z"/>
    <path class="face" d="M32 7 L53 15 L53 36 C53 46 44 53 32 57 C20 53 11 46 11 36 L11 15 Z"/>
    <g class="glyph">${GLYPH[m.glyph]}</g></svg>`;
}
