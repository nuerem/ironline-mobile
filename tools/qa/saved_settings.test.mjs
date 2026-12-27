// node --test tools/qa/saved_settings.test.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Match } from '../../src/game/Match.js';
import { PRIMARY_LIST, SECONDARY_LIST } from '../../src/game/weapons/WeaponDefs.js';

globalThis.window = {};
const hooks = registerHooks({ load: (url, ctx, next) => url.endsWith('.css')
  ? { source: '', format: 'module', shortCircuit: true } : next(url, ctx) });
const { DEFAULT_SETTINGS, Menu, loadSettings, saveSettings } = await import('../../src/ui/Menu.js');
const {
  TOUCH_LAYOUT_IDS, TOUCH_LAYOUT_MAPS, TOUCH_LAYOUT_PRESETS, TOUCH_LAYOUT_BOUNDS, TOUCH_SCALE_RANGE,
  clampTouchLayoutPosition, cloneTouchLayout, resolveTouchLayout, sanitizeTouchLayoutCustom, touchLayoutScale,
} = await import('../../src/ui/touchLayout.js');
hooks.deregister();

let stored;
globalThis.localStorage = {
  setItem(key, value) { stored = value; },
  getItem() { return stored; },
};

function spawnedBots(settings, mode) {
  const game = {
    settings, mode: {}, bots: [], actors: [], player: {}, level: { spawns: {} },
    addBot(team) {
      assert.ok(this.bots.length < 15, 'exceeded the largest supported team match');
      this.bots.push({ team });
    },
    spawnBot() {}, spawnPlayer() {}, hud: { banner() {} }, constructor: { freshStats() { return {}; } },
  };
  new Match(game).start(mode);
  return game.bots.length;
}

test('saved team size yields a bounded integer before free-for-all adds an opponent', () => {
  const fallback = DEFAULT_SETTINGS.botCount;
  for (const [botCount, expected] of [
    [1, 1], [8, 8], [0, 1], [999, 8], [3.6, 4], ['8', fallback], [null, fallback], [[8], fallback],
  ]) {
    saveSettings({ botCount });
    const settings = loadSettings();
    assert.equal(settings.botCount, expected);
    assert.equal(spawnedBots(settings, 'ffa'), expected + 1);
  }
});

test('match start bounds both populations even when settings bypass storage', () => {
  for (const [botCount, size] of [['8', 8], [99, 8], [3.6, 4], [-1, 1], [NaN, 1]]) {
    assert.equal(spawnedBots({ botCount }, 'ffa'), size + 1);
    assert.equal(spawnedBots({ botCount }, 'tdm'), size * 2 - 1);
  }
});

test('saved render scale, sharpness and difficulty stay within menu choices', () => {
  for (const [value, scale, sharpness] of [
    [-10, 0.5, 0], [0.75, 0.75, 0.75], [999, 1, 1], ['bad', DEFAULT_SETTINGS.renderScale, DEFAULT_SETTINGS.sharpness],
  ]) {
    saveSettings({ renderScale: value, sharpness: value });
    const s = loadSettings();
    assert.deepEqual([s.renderScale, s.sharpness], [scale, sharpness]);
  }
  for (const botDifficulty of ['recruit', 'regular', 'hardened', 'veteran']) {
    saveSettings({ botDifficulty });
    assert.equal(loadSettings().botDifficulty, botDifficulty);
  }
  for (const botDifficulty of ['unknown', 'constructor', 'toString', ['veteran'], null]) {
    saveSettings({ botDifficulty });
    assert.equal(loadSettings().botDifficulty, DEFAULT_SETTINGS.botDifficulty);
  }
});

test('unknown upscaling modes fall back to Off without changing Auto or saved slider values', () => {
  const valid = ['off', 'quality', 'balanced', 'performance', 'dynamic'];
  const invalid = ['legacy-mode', '', 'constructor', '__proto__', ['quality'], {}, 1, null];
  for (const upscalingAuto of [false, true]) {
    for (const upscaling of [...valid, ...invalid]) {
      saveSettings({ upscaling, upscalingAuto, renderScale: 0.77, sharpness: 0.83 });
      const s = loadSettings();
      assert.equal(s.upscaling, valid.includes(upscaling) ? upscaling : 'off');
      assert.deepEqual([s.upscalingAuto, s.renderScale, s.sharpness], [upscalingAuto, 0.77, 0.83]);
    }
  }
});

test('saved model IDs must belong to their slot without resetting other preferences', () => {
  const attachments = { ak: { optic: null }, m1911: { optic: 'reddot' } };
  const check = (primary, secondary, expectedPrimary, expectedSecondary) => {
    saveSettings({ loadout: { primary, secondary, attachments }, career: { xp: 1425 }, sensitivity: 2.5 });
    const s = loadSettings();
    assert.deepEqual(s.loadout, { primary: expectedPrimary, secondary: expectedSecondary, attachments });
    assert.deepEqual([s.career.xp, s.sensitivity], [1425, 2.5]);
  };
  const defaults = DEFAULT_SETTINGS.loadout;
  for (const primary of PRIMARY_LIST) {
    for (const secondary of SECONDARY_LIST) check(primary, secondary, primary, secondary);
  }
  check('m1911', 'm1911', defaults.primary, 'm1911');
  check('ak', 'ak', 'ak', defaults.secondary);
  check('p226', 'm4', defaults.primary, defaults.secondary);
  for (const invalid of ['constructor', '__proto__', ['ak'], ['m1911'], null, {}]) {
    check(invalid, invalid, defaults.primary, defaults.secondary);
  }
});

test('invalid attachment maps recover without losing the selected loadout or explicit removals', () => {
  for (const attachments of [null, [], false, 'legacy', undefined]) {
    saveSettings({ loadout: { primary: 'ak', attachments }, career: { xp: 1425 } });
    const s = loadSettings();
    assert.equal(s.loadout.primary, 'ak');
    assert.equal(s.career.xp, 1425);
    assert.deepEqual(s.loadout.attachments, {});
    const menu = Object.assign(Object.create(Menu.prototype), { s });
    assert.ok(menu.homeHtml());
    assert.ok(menu.gunsmithHtml());
    s.loadout.attachments.p226 = { optic: null };
    assert.deepEqual(loadSettings().loadout.attachments, {}, 'edits leaked into defaults');
    saveSettings(s);
    assert.deepEqual(loadSettings().loadout.attachments, { p226: { optic: null } });
  }
});

test('touch layout presets and custom edits persist with clamping and defaults', () => {
  assert.equal(DEFAULT_SETTINGS.touchLayout, 'default');
  assert.equal(DEFAULT_SETTINGS.touchLayoutCustom, null);
  assert.deepEqual(TOUCH_LAYOUT_PRESETS, ['default', 'compact', 'large']);
  for (const preset of TOUCH_LAYOUT_PRESETS) {
    saveSettings({ touchLayout: preset });
    const s = loadSettings();
    assert.equal(s.touchLayout, preset);
    assert.equal(s.touchLayoutCustom, null);
    assert.deepEqual(resolveTouchLayout(s), cloneTouchLayout(TOUCH_LAYOUT_MAPS[preset]));
  }
  for (const touchLayout of ['huge', '', 'constructor', '__proto__', 'toString', 7, null, ['compact'], {}, true]) {
    saveSettings({ touchLayout });
    const s = loadSettings();
    assert.equal(s.touchLayout, 'default', `touchLayout ${JSON.stringify(touchLayout)}`);
    assert.equal(s.touchLayoutCustom, null);
    assert.deepEqual(resolveTouchLayout(s), cloneTouchLayout(TOUCH_LAYOUT_MAPS.default));
  }
  for (const invalid of [undefined, null, [], 'custom', 8, false]) {
    saveSettings({ touchLayout: 'custom', touchLayoutCustom: invalid });
    const s = loadSettings();
    assert.equal(s.touchLayout, 'default', `touchLayoutCustom ${JSON.stringify(invalid)}`);
    assert.equal(s.touchLayoutCustom, null);
  }
  // Custom layouts keep every control, clamp positions and sizes and fill in missing entries.
  saveSettings({ touchLayout: 'custom', touchLayoutCustom: {
    stick: { x: 0.01, y: 0.99, s: 9 }, fire: { x: 0.2, y: 0.3, s: 0.1 },
    aim: { x: 'left', y: null, s: 'large' }, reload: { x: NaN, y: Infinity, s: -Infinity },
    extra: { x: 0.5, y: 0.5, s: 1 },
  } });
  const s = loadSettings();
  assert.equal(s.touchLayout, 'custom');
  assert.deepEqual(Object.keys(s.touchLayoutCustom), TOUCH_LAYOUT_IDS);
  assert.deepEqual(s.touchLayoutCustom.stick, { x: 0.12, y: 0.88, s: 1.5 });
  assert.deepEqual(s.touchLayoutCustom.fire, { x: 0.2, y: 0.3, s: 0.65 });
  assert.deepEqual(s.touchLayoutCustom.aim, TOUCH_LAYOUT_MAPS.default.aim);
  assert.deepEqual(s.touchLayoutCustom.reload, TOUCH_LAYOUT_MAPS.default.reload);
  assert.ok(!Object.hasOwn(s.touchLayoutCustom, 'extra'));
  assert.equal(resolveTouchLayout(s).fire.x, 0.2);
  // Edits round-trip through settings without leaking into defaults or frozen presets.
  s.touchLayoutCustom.fire.x = 0.55;
  saveSettings(s);
  assert.equal(loadSettings().touchLayoutCustom.fire.x, 0.55);
  assert.equal(TOUCH_LAYOUT_MAPS.default.fire.x, 0.87);
  assert.equal(resolveTouchLayout(loadSettings()).fire.x, 0.55);
  // A saved custom layout is kept while another preset is active and resolves to the preset.
  saveSettings({ touchLayout: 'compact', touchLayoutCustom: s.touchLayoutCustom });
  const compact = loadSettings();
  assert.equal(compact.touchLayout, 'compact');
  assert.equal(compact.touchLayoutCustom.fire.x, 0.55);
  assert.equal(resolveTouchLayout(compact).fire.x, TOUCH_LAYOUT_MAPS.compact.fire.x);
});

test('touch layout helpers clamp drags, scale and resolve valid presets only', () => {
  assert.deepEqual(TOUCH_LAYOUT_IDS, [
    'stick', 'fireLeft', 'fire', 'aim', 'reload', 'jump', 'crouch', 'prone',
    'leanLeft', 'leanRight', 'zoom', 'breath', 'slot1', 'slot2', 'inspect',
    'laser', 'fireMode', 'melee', 'grenade',
  ]);
  assert.deepEqual(TOUCH_SCALE_RANGE, [0.65, 1.5]);
  assert.deepEqual(TOUCH_LAYOUT_BOUNDS.stick, { x: [0.12, 0.82], y: [0.2, 0.88] });
  assert.deepEqual(TOUCH_LAYOUT_BOUNDS.button, { x: [0.06, 0.94], y: [0.08, 0.92] });
  for (const preset of TOUCH_LAYOUT_PRESETS) {
    const layout = TOUCH_LAYOUT_MAPS[preset];
    assert.deepEqual(Object.keys(layout), TOUCH_LAYOUT_IDS, preset);
    for (const id of TOUCH_LAYOUT_IDS) {
      const bounds = id === 'stick' ? TOUCH_LAYOUT_BOUNDS.stick : TOUCH_LAYOUT_BOUNDS.button;
      const item = layout[id];
      assert.ok(item.x >= bounds.x[0] && item.x <= bounds.x[1], `${preset}.${id}.x`);
      assert.ok(item.y >= bounds.y[0] && item.y <= bounds.y[1], `${preset}.${id}.y`);
      assert.ok(item.s >= TOUCH_SCALE_RANGE[0] && item.s <= TOUCH_SCALE_RANGE[1], `${preset}.${id}.s`);
    }
  }
  assert.deepEqual(clampTouchLayoutPosition('stick', 0.01, 0.99), [0.12, 0.88]);
  assert.deepEqual(clampTouchLayoutPosition('stick', 0.9, 0.1), [0.82, 0.2]);
  assert.deepEqual(clampTouchLayoutPosition('fire', 0.01, 0.01), [0.06, 0.08]);
  assert.deepEqual(clampTouchLayoutPosition('fire', 9, 9), [0.94, 0.92]);
  assert.deepEqual(clampTouchLayoutPosition('fire', NaN, undefined), [0.5, 0.5]);
  assert.equal(touchLayoutScale(0), 0.65);
  assert.equal(touchLayoutScale(0.8), 0.8);
  assert.equal(touchLayoutScale(9), 1.5);
  assert.equal(touchLayoutScale(NaN), 1);
  for (const invalid of [null, undefined, [], 'layout', 12, false, true]) {
    assert.equal(sanitizeTouchLayoutCustom(invalid), null, String(invalid));
  }
  assert.deepEqual(sanitizeTouchLayoutCustom({}), cloneTouchLayout(TOUCH_LAYOUT_MAPS.default));
  const custom = { fire: { x: 0.5, y: 0.5, s: 1.2 } };
  const resolved = resolveTouchLayout({ touchLayout: 'custom', touchLayoutCustom: custom });
  assert.deepEqual(resolved.fire, custom.fire);
  assert.deepEqual(resolved.stick, TOUCH_LAYOUT_MAPS.default.stick);
  resolved.fire.x = 0.9;
  assert.equal(resolveTouchLayout({ touchLayout: 'custom', touchLayoutCustom: custom }).fire.x, 0.5);
  assert.deepEqual(resolveTouchLayout({ touchLayout: 'unknown' }), cloneTouchLayout(TOUCH_LAYOUT_MAPS.default));
  assert.deepEqual(resolveTouchLayout({ touchLayout: 'custom' }), cloneTouchLayout(TOUCH_LAYOUT_MAPS.default));
  assert.deepEqual(resolveTouchLayout({ touchLayout: ['compact'] }), cloneTouchLayout(TOUCH_LAYOUT_MAPS.default));
  assert.deepEqual(resolveTouchLayout(null), cloneTouchLayout(TOUCH_LAYOUT_MAPS.default));
});
