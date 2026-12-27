// Touch HUD layout data shared by the menu (persistence/settings) and the
// on-screen controls. Positions are fractions of the play viewport; sizes are
// multipliers on each control's base diameter. Every value is clamped before use.

export const TOUCH_LAYOUT_PRESETS = ['default', 'compact', 'large'];

export const TOUCH_LAYOUT_IDS = [
  'stick', 'fireLeft', 'fire', 'aim', 'reload', 'jump', 'crouch', 'prone',
  'leanLeft', 'leanRight', 'zoom', 'breath', 'slot1', 'slot2', 'inspect',
  'laser', 'fireMode', 'melee', 'grenade',
];

// Base pixel diameters (at button scale 1 and item scale 1), mirrored in touch.css.
export const TOUCH_BASE_SIZES = {
  stick: 116, fire: 84, fireLeft: 68, aim: 58, jump: 52, crouch: 52,
  reload: 48, prone: 48, breath: 44, zoom: 44, slot1: 44, slot2: 44,
  leanLeft: 44, leanRight: 44, inspect: 44, laser: 44, fireMode: 42,
  melee: 44, grenade: 46,
};

export const TOUCH_SCALE_RANGE = [0.65, 1.5];

// x/y are viewport fractions and clamped so controls stay reachable on phones.
export const TOUCH_LAYOUT_BOUNDS = Object.freeze({
  stick: Object.freeze({ x: Object.freeze([0.12, 0.82]), y: Object.freeze([0.2, 0.88]) }),
  button: Object.freeze({ x: Object.freeze([0.06, 0.94]), y: Object.freeze([0.08, 0.92]) }),
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const boundsFor = (id) => (id === 'stick' ? TOUCH_LAYOUT_BOUNDS.stick : TOUCH_LAYOUT_BOUNDS.button);

const preset = (items) => Object.freeze(Object.fromEntries(
  TOUCH_LAYOUT_IDS.map((id) => [id, Object.freeze({ ...items[id] })]),
));

// Columns (0.29–0.87) and rows (0.14–0.84) keep 44px+ targets apart on both
// landscape phones (≈800×360) and portrait phones (≈390×844). The left thumb
// owns the floating stick; the right thumb arcs around the large Fire button.
const DEFAULT = preset({
  stick: { x: 0.17, y: 0.64, s: 1 },
  fireLeft: { x: 0.09, y: 0.34, s: 1 },
  fire: { x: 0.87, y: 0.7, s: 1 },
  aim: { x: 0.725, y: 0.56, s: 1 },
  reload: { x: 0.87, y: 0.42, s: 1 },
  jump: { x: 0.725, y: 0.84, s: 1 },
  crouch: { x: 0.58, y: 0.84, s: 1 },
  prone: { x: 0.435, y: 0.84, s: 1 },
  leanLeft: { x: 0.435, y: 0.7, s: 1 },
  leanRight: { x: 0.58, y: 0.56, s: 1 },
  zoom: { x: 0.87, y: 0.28, s: 1 },
  breath: { x: 0.725, y: 0.28, s: 1 },
  slot1: { x: 0.87, y: 0.14, s: 1 },
  slot2: { x: 0.58, y: 0.42, s: 1 },
  inspect: { x: 0.435, y: 0.28, s: 1 },
  laser: { x: 0.3, y: 0.42, s: 1 },
  fireMode: { x: 0.3, y: 0.28, s: 1 },
  melee: { x: 0.3, y: 0.14, s: 1 },
  grenade: { x: 0.435, y: 0.14, s: 1 },
});

// Compact: same reachable layout with smaller circles.
const COMPACT = preset(Object.fromEntries(TOUCH_LAYOUT_IDS.map((id) => [
  id, { ...DEFAULT[id], s: id === 'stick' || id === 'fire' ? 0.88 : 0.85 },
])));

// Large buttons: bigger targets for tablets and players who prefer bold controls.
const LARGE = preset(Object.fromEntries(TOUCH_LAYOUT_IDS.map((id) => [
  id, { ...DEFAULT[id], s: id === 'stick' ? 1.06 : id === 'fire' ? 1.12 : 1.06 },
])));

export const TOUCH_LAYOUT_MAPS = Object.freeze({ default: DEFAULT, compact: COMPACT, large: LARGE });

/** Clamp one control position/size. Invalid entries keep their fallback. */
export function sanitizeTouchLayoutItem(id, raw, fallback) {
  const base = fallback || DEFAULT[id] || { x: 0.5, y: 0.5, s: 1 };
  const bounds = boundsFor(id);
  const item = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    x: clamp(finite(item.x) ? item.x : base.x, bounds.x[0], bounds.x[1]),
    y: clamp(finite(item.y) ? item.y : base.y, bounds.y[0], bounds.y[1]),
    s: clamp(finite(item.s) ? item.s : base.s, TOUCH_SCALE_RANGE[0], TOUCH_SCALE_RANGE[1]),
  };
}

/** Full, clamped layout object, or null when the stored custom layout is unusable. */
export function sanitizeTouchLayoutCustom(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const id of TOUCH_LAYOUT_IDS) out[id] = sanitizeTouchLayoutItem(id, raw[id], DEFAULT[id]);
  return out;
}

export function cloneTouchLayout(layout) {
  return Object.fromEntries(TOUCH_LAYOUT_IDS.map((id) => {
    const item = layout?.[id] ?? DEFAULT[id] ?? { x: 0.5, y: 0.5, s: 1 };
    return [id, { x: item.x, y: item.y, s: item.s }];
  }));
}

/** Resolve the active layout from settings or a stored custom layout object. */
export function resolveTouchLayout(settings) {
  const presetName = settings?.touchLayout;
  if (presetName === 'custom') {
    const custom = sanitizeTouchLayoutCustom(settings?.touchLayoutCustom);
    if (custom) return custom;
  }
  const name = typeof presetName === 'string' && Object.hasOwn(TOUCH_LAYOUT_MAPS, presetName) ? presetName : 'default';
  return cloneTouchLayout(TOUCH_LAYOUT_MAPS[name]);
}

/** Clamp a dragged position into the layout bounds without changing its size. */
export function clampTouchLayoutPosition(id, x, y) {
  const bounds = boundsFor(id);
  return [
    clamp(finite(x) ? x : 0.5, bounds.x[0], bounds.x[1]),
    clamp(finite(y) ? y : 0.5, bounds.y[0], bounds.y[1]),
  ];
}

export function touchLayoutScale(raw) {
  return clamp(finite(raw) ? raw : 1, TOUCH_SCALE_RANGE[0], TOUCH_SCALE_RANGE[1]);
}
