import { tr } from './i18n.js';
import { TOUCH_LAYOUT_MAPS, cloneTouchLayout, resolveTouchLayout, sanitizeTouchLayoutCustom } from './touchLayout.js';
import { nativeBridge } from '../core/Native.js';
import {
  UPDATE_APK_URL, UPDATE_DISMISS_KEY, bakedAppVersion, checkForUpdate, currentAppVersion,
} from '../core/Updates.js';
import { WEAPONS, ATTACHMENTS, SLOTS, PRIMARY_LIST, SECONDARY_LIST, computeStats } from '../game/weapons/WeaponDefs.js';
import { DIFFICULTY } from '../game/bots/Bot.js';
import { MEDALS, medalSvg } from './HUD.js';
import { runBenchmark } from '../render/Benchmark.js';
import { settingsToSave, takeRetry, temporaryGraphics, useLowOnce } from '../core/GraphicsRetry.js';
import { PRESET_UPSCALING } from '../render/Fsr.js';
import { SKINS, RARITIES, RARITY_META, skinById, skinsFor } from '../game/weapons/SkinDefs.js';
import {
  sanitizeProfile, COMPETITIVE_RANKS, rankForRp, rpDeltaFor, DEFAULT_PROFILE, CALLING_CARDS, AVATARS, RANK_FRAMES, cardStyle,
} from '../game/profile/ProfileDefs.js';
import { OPERATORS, operatorById } from '../game/operators/OperatorDefs.js';
import { LobbyStage } from './LobbyStage.js';
import {
  esc, NAV, MODE_META, MODE_ORDER, QUALITY_NAMES, levelInfo, rankName, ROOM_MAPS, WEAPON_CATS, ROMAN, ATTACH_LABELS,
  BLUEPRINTS, budgetNote, LOADOUT_SLOT_COUNT, SLOT_NAMES,
} from './menuShared.js';
import {
  homePage, roomPage, gunsmithPage, operatorsPage, armoryPage, profilePage, killCardHtml, careerCredits,
} from './MenuPages.js';

export { levelInfo };

/** Keep only known renderer feature overrides (mirrors Renderer.sanitizeGfxOverrides without importing three). */
function cleanGfxOverrides(raw) {
  if (!isPlainObject(raw)) return null;
  const out = {};
  for (const k of ['aoHalf', 'bloom', 'lens', 'pcfLite', 'smaa', 'fog']) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  if (raw.ao === null || ['Low', 'Medium', 'High'].includes(raw.ao)) out.ao = raw.ao;
  if (['off', 'lite', 'full'].includes(raw.unify)) out.unify = raw.unify;
  if (typeof raw.particles === 'boolean') out.particles = raw.particles;
  for (const k of ['godRays', 'lights', 'pip', 'pipEvery', 'probe', 'shadow', 'vmShadow']) {
    if (typeof raw[k] === 'number' && Number.isFinite(raw[k]) && raw[k] >= 0) out[k] = Math.round(raw[k]);
  }
  if (typeof raw.bloomLevels === 'number' && Number.isFinite(raw.bloomLevels) && raw.bloomLevels > 0) out.bloomLevels = Math.round(Math.min(8, raw.bloomLevels));
  if (raw.uploadRing === true) out.uploadRing = true;
  if (typeof raw.renderScale === 'number' && raw.renderScale > 0 && raw.renderScale <= 1) out.renderScale = raw.renderScale;
  return Object.keys(out).length ? out : null;
}
function cleanItemOpacity(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const id of Object.keys(raw)) {
    const n = Number(raw[id]);
    if (Number.isFinite(n)) out[id] = Math.min(1, Math.max(0.25, n));
  }
  return out;
}
function blueprintAttachments(weaponId, bp) {
  const def = WEAPONS[weaponId];
  const out = { ...(def?.defaults || {}) };
  for (const slot of SLOTS) {
    const wanted = bp.picks?.[slot];
    if (!wanted) continue;
    const valid = def.attachments.some((a) => ATTACHMENTS[a]?.slot === slot);
    if (valid) out[slot] = wanted;
  }
  return out;
}

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

// Web storage accessor that works in browsers, Capacitor and Node QA fixtures.
// Node 26 exposes a warning-emitting `localStorage` getter on globalThis; only
// touch it when a test has explicitly replaced it with a plain data property
// (or when window.localStorage exists in a real browser).
function webStorage() {
  try {
    const win = globalThis.window;
    if (win && win.localStorage) return win.localStorage;
  } catch { /* Blocked window storage falls through to the global. */ }
  // QA fixtures (and older shells) assign globalThis.localStorage directly. Node 26's
  // built-in getter lazily constructs web storage and emits an ExperimentalWarning
  // asynchronously when no --localstorage-file was supplied; silence that probe only.
  let restore = null;
  try {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    if (!desc) return null;
    if (typeof process !== 'undefined' && typeof process.emitWarning === 'function' && desc.get &&
        /lazyLocalStorage/.test(Function.prototype.toString.call(desc.get))) {
      const emit = process.emitWarning;
      process.emitWarning = () => {};
      restore = () => { process.emitWarning = emit; };
    }
    const store = globalThis.localStorage;
    return store || null;
  } catch { return null; }
  finally { if (restore) restore(); }
}
function storageGet(key) {
  try { return webStorage()?.getItem?.(key) ?? null; } catch { return null; }
}
function storageSet(key, value) {
  try { webStorage()?.setItem?.(key, value); } catch { /* ignore */ }
}

const CAREER_KEYS = ['xp', 'matches', 'wins', 'kills', 'deaths', 'headshots', 'shots', 'hits', 'bestStreak', 'rp'];
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanAttachments = (raw) => {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const id of Object.keys(raw)) {
    if (!Object.hasOwn(WEAPONS, id)) continue;
    const map = raw[id];
    if (!isPlainObject(map)) continue;
    const next = {};
    for (const slot of Object.keys(map)) {
      if (!SLOTS.includes(slot)) continue;
      const v = map[slot];
      if (v === null || (typeof v === 'string' && Object.hasOwn(ATTACHMENTS, v))) next[slot] = v;
    }
    out[id] = next;
  }
  return out;
};
const DEFAULT_SKINS = { m4: 'factory', p226: 'factory' };
const cleanSkins = (raw) => {
  const out = { ...DEFAULT_SKINS };
  if (!isPlainObject(raw)) return out;
  for (const id of Object.keys(raw)) {
    if (!Object.hasOwn(WEAPONS, id)) continue;
    out[id] = skinById(raw[id]).id;
  }
  return out;
};
function cleanSlot(raw, i) {
  const base = { name: SLOT_NAMES[i], primary: 'm4', secondary: 'p226', attachments: {}, skin: 'factory' };
  if (!isPlainObject(raw)) return base;
  const name = typeof raw.name === 'string' ? raw.name.replace(/[<>]/g, '').trim().slice(0, 16) : '';
  return {
    name: name || base.name,
    primary: PRIMARY_LIST.includes(raw.primary) ? raw.primary : base.primary,
    secondary: SECONDARY_LIST.includes(raw.secondary) ? raw.secondary : base.secondary,
    attachments: cleanAttachments(raw.attachments),
    skin: skinById(raw.skin).id,
  };
}
function cleanLoadoutSlots(raw, active, loadout, skins) {
  const src = Array.isArray(raw) ? raw : [];
  const slots = Array.from({ length: LOADOUT_SLOT_COUNT }, (_, i) => cleanSlot(src[i], i));
  // Keep the active slot in lockstep with the canonical live loadout + skins.
  slots[active] = {
    ...slots[active],
    primary: loadout.primary, secondary: loadout.secondary,
    attachments: cleanAttachments(loadout.attachments),
    skin: skins[loadout.primary] || slots[active].skin || 'factory',
  };
  return slots;
}
function cleanCareer(raw) {
  const base = { xp: 0, matches: 0, wins: 0, kills: 0, deaths: 0, headshots: 0, shots: 0, hits: 0, bestStreak: 0, rp: 0, peakRank: 'Rookie' };
  const src = isPlainObject(raw) ? raw : {};
  for (const key of CAREER_KEYS) {
    const n = Number(src[key]);
    base[key] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  const ranks = COMPETITIVE_RANKS.map((r) => r.name);
  base.peakRank = typeof src.peakRank === 'string' && ranks.includes(src.peakRank) ? src.peakRank : rankForRp(base.rp).name;
  return base;
}
function cleanProfile(raw) {
  const p = sanitizeProfile(raw);
  // operatorById falls back to Vanguard for unknown ids.
  p.operator = operatorById(p.operator).id;
  return p;
}

function emptyUpdateState() {
  let dismissed = 0;
  try {
    const value = Number(storageGet(UPDATE_DISMISS_KEY));
    if (Number.isFinite(value) && value > 0) dismissed = Math.floor(value);
  } catch { /* Blocked storage only skips the saved dismissal. */ }
  return {
    current: bakedAppVersion(), latest: null, available: null,
    checking: false, checked: false, failed: false, dismissed,
  };
}
// Older unit fixtures call page helpers on bare objects; keep the update state self-contained.
function updateState(menu) {
  if (!menu.update) menu.update = emptyUpdateState();
  return menu.update;
}
function updateVersionLabel(u) {
  const { version, build } = u.current;
  return `v${version}${build > 0 ? ` · build ${build}` : ''}`;
}
function updateLatestLabel(u) {
  if (u.latest) return `v${u.latest.versionName} · build ${u.latest.build}`;
  return u.checked ? tr('Up to date') : tr('Not checked');
}
function updateStatusText(u) {
  if (u.checking) return tr('Checking for updates...');
  if (u.failed) return tr('Could not reach the release server. Try again.');
  if (u.available) return `${tr('Update available')} · v${u.available.versionName}`;
  if (u.checked) return u.current.build > 0
    ? tr('You are running the latest version.')
    : `${tr('Latest release')} · v${u.latest?.versionName || ''} · ${tr('install a signed release build to receive update notices.')}`;
  if (!(u.current.build > 0)) return tr('Update checks run in installed release builds.');
  return tr('Not checked yet.');
}
function updateBannerHtml(u) {
  const update = u.available;
  if (!update || update.build === u.dismissed) return '';
  return `<div class="update-banner" data-update-banner role="status">
      <span class="update-badge" aria-hidden="true"><i></i></span>
      <span class="update-copy"><b>${tr('UPDATE AVAILABLE')} · v${esc(update.versionName)}</b><small>${tr('Signed APK ready to install over your current version.')}</small></span>
      <a class="update-get" href="${esc(update.apkUrl)}" target="_blank" rel="noopener noreferrer">${tr('Download APK')}</a>
      <button type="button" class="update-later" data-update-dismiss>${tr('Later')}</button>
    </div>`;
}

export const DEFAULT_SETTINGS = {
  sensitivity: 3.2, adsSensMult: 1.0, invertY: false, fov: 100, viewmodelFov: 52, quality: 2, renderScale: 1,
  volume: 0.8, musicVolume: 0.55, sfxVolume: 1, uiVolume: 0.85, musicEnabled: true,
  fpsCounter: true, gpuSampling: false, dynamicRes: true, crosshairColor: '#ffffff', holdCrouch: false, toggleAds: false, reduceMotion: false,
  botDifficulty: 'regular', botCount: 6, godMode: false,
  qualityAuto: true, // perf: first boot picks Medium on weak GPUs (Renderer.autoQuality); false once the player picks
  // Render: FSR 1 upscaling ('off' | 'quality' | 'balanced' | 'performance' | 'dynamic'), picked by GPU tier until the
  // player chooses (upscalingAuto). sharpness drives RCAS (FSR on) or CAS (Off). Adaptive quality steps features
  // down on slow machines while qualityAuto is still true (src/render/Adaptive.js); adaptiveLevel persists.
  renderBudget: 'auto', scopeMode: 'fov', upscaling: 'off', upscalingAuto: true, sharpness: 0.8, adaptiveQuality: true, adaptiveLevel: 0,
  // Touch/mobile controls (auto-enabled on coarse pointers and native shells; 'touchControls' is null | true | false)
  // and rendering targets. All values are plain JSON so saves stay portable between desktop and phones.
  touchControls: null, touchButtonScale: 1, touchOpacity: 0.88, touchItemOpacity: {}, touchLeftFire: false,
  touchLayout: 'default', touchLayoutCustom: null, touchLeanButtons: true,
  touchAimAssist: 'low', touchGyro: false, haptics: true, targetFps: 60,
  gfxOverrides: null,
  loadout: { primary: 'm4', secondary: 'p226', attachments: {} },
  activeSlot: 0,
  loadoutSlots: Array.from({ length: 5 }, (_, i) => ({ name: SLOT_NAMES[i], primary: 'm4', secondary: 'p226', attachments: {}, skin: 'factory' })),
  skins: { ...DEFAULT_SKINS },
  profile: { ...DEFAULT_PROFILE },
  career: { xp: 0, matches: 0, wins: 0, kills: 0, deaths: 0, headshots: 0, shots: 0, hits: 0, bestStreak: 0, rp: 0, peakRank: 'Rookie' },
};

export function loadSettings() {
  try {
    const retry = takeRetry();
    const raw = retry ?? storageGet('ironline.settings');
    if (raw) {
      const s = JSON.parse(raw);
      const saved = isPlainObject(s) ? s : {};
      const merged = {
        ...structuredClone(DEFAULT_SETTINGS), ...saved,
        loadout: { ...DEFAULT_SETTINGS.loadout, ...(isPlainObject(saved.loadout) ? saved.loadout : {}) },
        career: cleanCareer(saved.career),
        profile: cleanProfile(saved.profile),
        skins: cleanSkins(saved.skins),
      };
      // The game uses saved values before the settings sliders can constrain them.
      for (const [key, min, max] of [
        ['sensitivity', 0.2, 24], ['adsSensMult', 0.3, 4], ['fov', 70, 120], ['viewmodelFov', 40, 70],
        ['volume', 0, 1], ['musicVolume', 0, 1], ['sfxVolume', 0, 1], ['uiVolume', 0, 1],
        ['renderScale', 0.5, 1], ['sharpness', 0, 1], ['botCount', 1, 8],
        ['touchButtonScale', 0.7, 1.4], ['touchOpacity', 0.25, 1],
      ]) {
        const value = merged[key];
        merged[key] = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : DEFAULT_SETTINGS[key];
      }
      merged.botCount = Math.round(merged.botCount);
      merged.gpuSampling = merged.gpuSampling === true;
      merged.musicEnabled = merged.musicEnabled !== false;
      if (![30, 60, 0].includes(merged.targetFps)) merged.targetFps = DEFAULT_SETTINGS.targetFps;
      if (merged.touchControls !== null && typeof merged.touchControls !== 'boolean') merged.touchControls = null;
      if (!['off', 'low', 'med'].includes(merged.touchAimAssist)) merged.touchAimAssist = DEFAULT_SETTINGS.touchAimAssist;
      merged.touchLayoutCustom = sanitizeTouchLayoutCustom(merged.touchLayoutCustom);
      merged.touchItemOpacity = cleanItemOpacity(saved.touchItemOpacity);
      merged.gfxOverrides = cleanGfxOverrides(saved.gfxOverrides);
      if (typeof merged.touchLeanButtons !== 'boolean') merged.touchLeanButtons = DEFAULT_SETTINGS.touchLeanButtons;
      // Only string preset names are valid; arrays or objects must not coerce to a preset key.
      if (typeof merged.touchLayout !== 'string' || !Object.hasOwn(TOUCH_LAYOUT_MAPS, merged.touchLayout)) {
        merged.touchLayout = merged.touchLayout === 'custom' && merged.touchLayoutCustom ? 'custom' : 'default';
      }
      if (!['auto', 'lean', 'full'].includes(merged.renderBudget)) merged.renderBudget = 'auto';
      if (merged.scopeMode !== 'pip') merged.scopeMode = 'fov';
      if (merged.upscaling !== 'dynamic' && !PRESET_UPSCALING.includes(merged.upscaling)) {
        merged.upscaling = DEFAULT_SETTINGS.upscaling;
      }
      if (typeof merged.botDifficulty !== 'string' || !Object.hasOwn(DIFFICULTY, merged.botDifficulty)) {
        merged.botDifficulty = DEFAULT_SETTINGS.botDifficulty;
      }
      for (const key of ['invertY', 'toggleAds', 'holdCrouch', 'touchLeftFire', 'touchGyro', 'haptics']) {
        if (typeof merged[key] !== 'boolean') merged[key] = DEFAULT_SETTINGS[key];
      }
      if (!PRIMARY_LIST.includes(merged.loadout.primary)) merged.loadout.primary = DEFAULT_SETTINGS.loadout.primary;
      if (!SECONDARY_LIST.includes(merged.loadout.secondary)) merged.loadout.secondary = DEFAULT_SETTINGS.loadout.secondary;
      // A missing map needs its own writable object. Individual slots can intentionally be null.
      const attachments = saved.loadout?.attachments;
      if (!isPlainObject(attachments)) merged.loadout.attachments = {};
      else {
        const clean = {};
        for (const id of Object.keys(attachments)) {
          if (Object.hasOwn(WEAPONS, id) && isPlainObject(attachments[id])) clean[id] = { ...attachments[id] };
        }
        merged.loadout.attachments = clean;
      }
      merged.loadout = { primary: merged.loadout.primary, secondary: merged.loadout.secondary, attachments: merged.loadout.attachments };
      const slotIndex = Number(saved.activeSlot);
      merged.activeSlot = Number.isFinite(slotIndex) ? Math.min(LOADOUT_SLOT_COUNT - 1, Math.max(0, Math.floor(slotIndex))) : 0;
      // Ensure the live weapon always has a finish entry.
      if (!merged.skins[merged.loadout.primary]) merged.skins[merged.loadout.primary] = 'factory';
      merged.loadoutSlots = cleanLoadoutSlots(saved.loadoutSlots, merged.activeSlot, merged.loadout, merged.skins);
      return retry ? useLowOnce(merged) : merged;
    }
  } catch { /* ignore */ }
  const fallback = structuredClone(DEFAULT_SETTINGS);
  fallback.loadoutSlots[0].skin = fallback.skins[fallback.loadout.primary] || 'factory';
  return fallback;
}

export function saveSettings(s) {
  try { storageSet('ironline.settings', JSON.stringify(settingsToSave(s))); } catch { /* ignore */ }
}

function sidebarHtml(touch = false) {
  return `
        <div class="logo"><div class="mark"><i></i><i></i><i></i></div><div class="word">CALL OF FORCES<small>${tr('TACTICAL FPS')} · v2.0.0</small></div><button type="button" class="side-close" data-act="nav-toggle" aria-label="${tr('Close')}">✕</button></div>
        <div class="menu-head">
          <div class="sub" id="menuSub" role="status"></div>
        </div>
        <nav>
          <button type="button" class="btn resume primary" data-act="resume" style="display:none"><span class="lbl">${tr('Resume')}</span><span class="desc">${tr('Back to the fight')}</span></button>
          <button type="button" class="btn inspect" data-act="inspect" style="display:none"><span class="idx">${touch ? `<kbd class="touch-key">${tr('Tap')}</kbd>` : '<kbd>I</kbd>'}</span><span class="lbl">${tr('Inspect weapon')}</span><span class="desc"></span></button>
          ${NAV.map((n, i) => `<button type="button" class="btn ${n.play ? 'play' : ''}" data-act="${n.act}" style="--i:${i}"><span class="idx">0${i + 1}</span><span class="lbl">${tr(n.label)}</span><span class="desc">${tr(n.sub)}</span></button>`).join('')}
          <button type="button" class="btn leave" data-act="leave" style="display:none"><span class="lbl">${tr('Leave Match')}</span><span class="desc">${tr('Return to main menu')}</span></button>
        </nav>
        <div class="profile" id="menuProfile"></div>
        <div class="foot">${touch
          ? `<span>${tr('Touch controls')} · ${tr('Pause')}</span>`
          : `<span><kbd>ESC</kbd> ${tr('pause')}</span><span><kbd>T</kbd> ${tr('gunsmith while dead')}</span>`}</div>
  `;
}

/** All non-HUD screens: tactical lobby, match room, loadout/gunsmith, operators, armory, profile,
 * settings, controls, credits, pause and the post-match MVP screen. */
export class Menu {
  constructor(game) {
    this.game = game;
    this.s = game.settings;
    this.el = h(`<div class="menu" id="menu" tabindex="-1">
      <div class="bgfx"></div>
      <div class="scrim" data-act="nav-toggle"></div>
      <div class="side">
        ${sidebarHtml(!!game.input?.touchMode)}
      </div>
      <div class="main" id="menuMain" tabindex="0" aria-label="${tr('Menu details')}"></div>
      <div class="toast" id="toast" role="status" aria-live="polite"></div>
    </div>`);
    document.body.appendChild(this.el);
    this.main = this.el.querySelector('#menuMain');
    this.inspectButton = this.el.querySelector('[data-act=inspect]');
    this._touchSide = !!game.input?.touchMode;
    this.stage = null;
    this.gsWeapon = this.s?.loadout?.primary || 'm4';
    this.gsCat = null;
    this.gsTab = 'camo';
    this.armoryWeapon = this.s?.loadout?.primary || 'm4';
    this.roomRanked = false;
    this.roomMap = 'depot';
    this.matchRanked = false;
    this._pendingRanked = null;
    this.opPreview = null;
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen || this.el.inert || this.paused || this.page !== 'home' || document.hidden ||
          e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
      if (!digit) return;
      e.preventDefault();
      e.stopPropagation();
      this.el.querySelector(`[data-act="${NAV[Number(digit[1]) - 1].act}"]`)?.click();
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyI' || e.repeat || e.isComposing || e.defaultPrevented ||
          e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const b = this.inspectButton;
      if (!this.isOpen || !this.paused || document.hidden || !b || b.disabled || b.closest?.('[hidden], [inert]') ||
          !b.getClientRects?.().length || getComputedStyle(b).visibility !== 'visible' ||
          e.target?.isContentEditable || e.target?.matches?.('input, textarea, select')) return;
      e.preventDefault();
      e.stopPropagation(); // Don't pass the same press to the newly locked game.
      b.click();
    });
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-act]');
      if (!b) {
        if (e.target.closest?.('[data-update-dismiss]')) {
          try { game.audio?.ui?.('click'); } catch { /* Audio can be unavailable before a gesture. */ }
          this.dismissUpdate();
        }
        return;
      }
      // Some embedded browsers disable Web Audio. Keep the button functional.
      try {
        game.audio?.init?.(); game.audio?.resume?.();
        game.audio?.ui?.('click');
      } catch (error) {
        console.warn('Menu audio unavailable', error);
      }
      this.action(b.dataset.act);
    });
    this.el.addEventListener('pointerover', (e) => {
      const b = e.target.closest?.('.btn, .wbtn, .att, .mode-card, .dock-btn, .skin-card, .op-card, .cc-pick, .lobby-start, .room-opt, .room-pill, .mini-btn, .sub-back');
      if (b && b !== this._hovered && !b.disabled) {
        this._hovered = b;
        try { game.audio?.ui?.('hover'); } catch { /* before first gesture */ }
      }
    });
    this.page = 'home';
    this.lobbyMode = 'tdm';
    this.update = emptyUpdateState();
    this._updateCheck = null;
    this.renderPage();
  }

  _briefingInfo(ranked) {
    const g = this.game || {};
    const me = g.player;
    const prof = this.s?.profile || DEFAULT_PROFILE;
    const r = rankForRp(this.s?.career?.rp || 0);
    const actors = Array.isArray(g.actors) ? g.actors : [];
    const allies = actors.filter((a) => a && a !== me && a.team === me?.team);
    if (me && !allies.includes(me)) allies.unshift(me);
    const squad = allies.slice(0, 5).map((a, i) => {
      const isMe = a === me;
      const op = operatorById(isMe ? (prof.operator || 'vanguard') : (a.operatorId || a.operator || 'vanguard'));
      return {
        name: isMe ? (prof.name || 'GAB') : (a.name || `ALLY ${i + 1}`),
        operator: op?.name || 'VANGUARD',
        accent: isMe ? '#ffb347' : '#2ff0ff',
        me: isMe,
      };
    });
    return {
      mapName: 'DEPOT COMPOUND',
      modeName: g.mode?.name || 'TEAM DEATHMATCH',
      ranked: !!ranked,
      rankName: r.name,
      rankDivision: ROMAN[r.division - 1],
      size: Math.min(8, Math.max(1, Math.round(Number(this.s?.botCount) || 6))),
      squad,
      enemyDifficulty: String(this.s?.botDifficulty || 'regular').toUpperCase(),
    };
  }

  _appVersionText() {
    try { return `v${bakedAppVersion().version}`; } catch { return 'v2.0.0'; }
  }

  _updateBannerHtml() {
    return updateBannerHtml(updateState(this));
  }

  toast(msg, ms = 1800) {
    const el = this.el?.querySelector?.('#toast');
    if (!el || typeof el.textContent === 'undefined') return;
    el.textContent = String(msg ?? '');
    el.classList?.add('on');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList?.remove('on'), ms);
  }

  async checkForUpdate({ manual = false } = {}) {
    if (this._updateCheck) return this._updateCheck;
    const u = updateState(this);
    u.failed = false;
    this._updateCheck = (async () => {
      try {
        const current = await currentAppVersion(nativeBridge);
        u.current = current;
        // Local dev builds have no baked build number; automatic checks stay quiet.
        if (!manual && !(current.build > 0)) return null;
        u.checking = true;
        this._syncUpdateDom();
        const release = await checkForUpdate({ currentBuild: current.build });
        u.latest = release.release;
        u.available = release.update;
        u.checked = true;
        return release;
      } catch (error) {
        u.failed = true;
        return null;
      } finally {
        u.checking = false;
        this._updateCheck = null;
        this._syncUpdateDom();
      }
    })();
    return this._updateCheck;
  }

  dismissUpdate() {
    const state = updateState(this);
    const update = state.available;
    if (!update) return;
    state.dismissed = update.build;
    storageSet(UPDATE_DISMISS_KEY, String(update.build));
    this._syncUpdateDom();
  }

  _syncUpdateDom() {
    if (!this.isOpen) return;
    const u = updateState(this);
    if (this.page === 'home') {
      const slot = this.main?.querySelector?.('[data-update-slot]');
      if (slot) slot.innerHTML = updateBannerHtml(u);
    } else if (this.page === 'settings') {
      const installedEl = this.main.querySelector('[data-update-installed]');
      if (installedEl) installedEl.textContent = updateVersionLabel(u);
      const latestEl = this.main.querySelector('[data-update-latest]');
      if (latestEl) latestEl.textContent = updateLatestLabel(u);
      const statusEl = this.main.querySelector('[data-update-status]');
      if (statusEl) statusEl.textContent = updateStatusText(u);
      const check = this.main.querySelector('[data-update-check]');
      if (check) {
        check.disabled = u.checking;
        check.textContent = tr(u.checking ? 'Checking...' : 'Check for updates');
      }
      const download = this.main.querySelector('[data-update-settings-download]');
      if (download) {
        download.hidden = !u.latest;
        download.href = u.latest?.apkUrl || UPDATE_APK_URL;
      }
    }
  }

  open(paused = false, page = 'home') {
    this.paused = paused;
    const pages = ['home', 'settings', 'controls', 'gunsmith', 'credits', 'room', 'loadout', 'operators', 'armory', 'profile'];
    this.page = pages.includes(page) ? page : 'home';
    this.el.classList.add('on');
    this.el.classList.toggle('paused', paused);
    const resume = this.el.querySelector('[data-act=resume]'); if (resume) resume.style.display = paused ? '' : 'none';
    this._updateInspectButton();
    const leave = this.el.querySelector('[data-act=leave]'); if (leave) leave.style.display = paused ? '' : 'none';
    this.el.querySelectorAll('.btn.play').forEach((b) => (b.style.display = paused ? 'none' : ''));
    const sub = this.el.querySelector('#menuSub');
    if (sub) sub.textContent = paused ? `${tr('PAUSED')} · ${tr(this.game?.mode?.name || 'DEPOT')}` : tr('SELECT MODE · KEYS 1–4');
    this.renderPage();
    this._enter();
  }

  _updateInspectButton() {
    const inspect = this.inspectButton;
    if (!inspect) return;
    const { currentWeapon: w, player, viewmodel, input, cook } = this.game;
    const available = this.paused && player?.alive && w && !viewmodel?.holstering && cook == null;
    inspect.style.display = available ? '' : 'none';
    if (!available) return;
    const stop = w.state === 'inspect' || input?.inspectWeapon === w;
    const lbl = inspect.querySelector('.lbl'); if (lbl) lbl.textContent = tr(stop ? 'End inspection' : 'Inspect weapon');
    const desc = inspect.querySelector('.desc'); if (desc) desc.textContent = tr('Resume') + ' · ' + w.stats.name;
  }

  _applyLoadoutChange(changed) {
    const g = this.game;
    try { g.audio?.ui?.('click'); } catch { /* before audio boot */ }
    if (changed) { this._syncActiveSlot?.(); saveSettings(this.s); }
    // The saved choice can differ from the live pair after a failed download.
    else if (this._loadingSelection || g.hasCurrentLoadout?.()) return;
    return this._loadSelection();
  }

  async _loadSelection() {
    const request = this._loadingSelection = this.game.applyLoadoutChange();
    try {
      const applied = await request;
      if (applied !== false && this.isOpen) this._updateInspectButton();
    } finally {
      if (this._loadingSelection === request) this._loadingSelection = null;
    }
  }

  /** Mirror the live loadout + finish into the active slot before saving. */
  _syncActiveSlot() {
    const s = this.s;
    const slots = s?.loadoutSlots;
    if (!Array.isArray(slots) || !slots.length || !s.loadout) return;
    const i = Math.min(slots.length - 1, Math.max(0, Number.isInteger(s.activeSlot) ? s.activeSlot : 0));
    const sl = slots[i];
    if (!sl) return;
    sl.primary = s.loadout.primary; sl.secondary = s.loadout.secondary;
    sl.attachments = cleanAttachments(s.loadout.attachments);
    sl.skin = skinById(s.skins?.[sl.primary] || sl.skin).id;
  }

  /** Switch the active persisted loadout slot and rebuild the live pair if needed. */
  _switchSlot(i) {
    const s = this.s;
    const slots = s?.loadoutSlots;
    if (!Array.isArray(slots) || !slots[i] || i === s.activeSlot) return;
    this._syncActiveSlot();
    s.activeSlot = i;
    const sl = slots[i];
    s.loadout = { primary: sl.primary, secondary: sl.secondary, attachments: cleanAttachments(sl.attachments) };
    s.skins ||= {};
    s.skins[sl.primary] = skinById(sl.skin).id;
    this.gsWeapon = sl.primary;
    saveSettings(s);
    if (this.game?.applyLoadoutChange && !this.game.hasCurrentLoadout?.()) this._applyLoadoutChange(false);
  }

  /** Equip a finish on a weapon, keep slots in sync, persist and rebuild the live rig. */
  equipSkin(weaponId, skinId) {
    const s = this.s;
    if (!WEAPONS[weaponId] || !s) return;
    const sk = skinById(skinId);
    s.skins ||= {};
    s.skins[weaponId] = sk.id;
    const lo = s.loadout || {};
    for (let i = 0; i < (s.loadoutSlots?.length || 0); i++) {
      const sl = s.loadoutSlots[i];
      const active = i === (Number.isInteger(s.activeSlot) ? s.activeSlot : 0);
      if (active && weaponId === lo.primary) sl.skin = sk.id;
      else if (!active && sl.primary === weaponId) sl.skin = sk.id;
    }
    saveSettings(s);
    try {
      if (weaponId === lo.primary || weaponId === lo.secondary) this.game?.applySkinChange?.(weaponId);
    } catch (error) { console.warn('Skin apply skipped', error); }
    this.toast?.(`${tr('Equipped')}: ${tr(sk.name)}`);
  }

  _enter() {
    this.game?.saveMenuCache?.();
    // Both pause and the end-of-match menu are safe places to apply a late edit.
    if (this._deferredSelection) {
      this._deferredSelection = false;
      this._loadSelection();
    }
    // Start Tab navigation at the first visible action, even after a mode button disappears.
    const side = this.el.querySelector('.side'); if (side) side.scrollTop = 0;
    this.el.focus({ preventScroll: true });
    this.el.classList.remove('enter'); void this.el.offsetWidth; this.el.classList.add('enter');
  }

  close() {
    this.el.classList.remove('on');
    this.stage?.hide?.();
    this.game.renderer.onResolutionChange = null;
  }
  get isOpen() { return !!this.el?.classList?.contains('on'); }

  async play(act) {
    const g = this.game;
    if (this.el.inert) return;
    this.el.inert = true;
    g.paused = true;
    const status = this.el.querySelector('#menuSub');
    const button = this.el.querySelector(`[data-act="${act}"]`);
    const resuming = act === 'resume' || act === 'inspect';
    const controlled = () => g.input.touchMode || g.input.freeLook || document.pointerLockElement === g.canvas;
    let launch;
    try {
      if (!resuming) {
        this.lastMode = act;
        this.matchRanked = this._pendingRanked != null ? !!this._pendingRanked : act === 'control';
        this._pendingRanked = null;
      }
      if (status) status.textContent = tr('STARTING · ESC TO CANCEL');
      button?.setAttribute?.('aria-busy', 'true');
      // Request mouse control within the button gesture, before awaiting any assets.
      if (!await g.input.lock({ allowFreeLook: !resuming || this.freeLookMatch })) {
        if (status) status.textContent = tr(resuming ? 'MOUSE LOCK FAILED · CLICK AGAIN TO RETRY' : 'CANCELLED · SELECT MODE');
        return;
      }
      if (!resuming) {
        if (status) status.textContent = tr('PREPARING MATCH · ESC TO CANCEL');
        launch = new AbortController();
        const { signal } = launch;
        const check = () => {
          if (document.hidden || !controlled()) launch.abort();
        };
        if (g.input.freeLook) addEventListener('blur', check, { signal });
        document.addEventListener('pointerlockchange', check, { signal });
        document.addEventListener('visibilitychange', check, { signal });
        g.canvas?.addEventListener?.('webglcontextlost', () => launch.abort(), { signal });
        addEventListener('pagehide', () => launch.abort(), { signal });
        addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.code === 'Escape') launch.abort(); }, { signal });
        check();
        const pending = g.startMatch(act, signal);
        // On short screens the player may have scrolled past the cancel hint.
        if (pending) status?.scrollIntoView?.({ block: 'nearest' });
        await pending;
      }
      // Esc can release the mouse while the match is still loading.
      if (!controlled()) { this.open(true); return; }
      if (!resuming && typeof g.showBriefing === 'function') {
        try {
          await g.showBriefing(this._briefingInfo(this.matchRanked === true));
        } catch { /* briefing is cosmetic */ }
        // A tab switch or released mouse during the briefing cancels the drop.
        if (!controlled()) { this.open(true); return; }
      }
      this.freeLookMatch = g.input.freeLook;
      // Keep the current pair in play. The shared download can finish in
      // the background, but must not replace a live or inspected model.
      if (resuming && this._loadingSelection) {
        g.cancelLoadoutChange();
        this._deferredSelection = true;
      }
      if (act === 'inspect') g.requestInspect();
      this.close();
      g.paused = false;
      g.perf?.timing?.watchFirstFrame?.();
    } catch (error) {
      if (controlled()) g.input.unlock();
      if (error?.name === 'AbortError') { if (status) status.textContent = tr('CANCELLED · SELECT MODE'); }
      else if (error?.name === 'TimeoutError') { if (status) status.textContent = tr('STILL LOADING · CLICK TO RETRY'); }
      else {
        if (status) status.textContent = tr('MATCH FAILED TO LOAD · TRY AGAIN');
        console.error(error);
      }
    } finally {
      launch?.abort();
      clearInterval(this._deployCountTimer);
      this._deployCountTimer = null;
      button?.removeAttribute?.('aria-busy');
      this.el.inert = false;
      this.el.querySelector?.('.deploy-overlay')?.classList?.remove('on');
      if (!g.started) g.saveMenuCache?.();
      const retry = this.paused && act !== 'inspect' ? 'resume' : act;
      if (this.isOpen) this.el.querySelector(`[data-act="${retry}"]`)?.focus?.();
    }
  }

  action(act) {
    const g = this.game;
    if (NAV.some((entry) => entry.play && entry.act === act) || act === 'resume' || act === 'inspect') return this.play(act);
    if (act === 'start') {
      this._pendingRanked = this.lobbyMode === 'control';
      return this.play(MODE_META[this.lobbyMode] ? this.lobbyMode : 'tdm');
    }
    if (act === 'again') {
      this._pendingRanked = this.matchRanked;
      return this.play(this.lastMode || (MODE_META[this.lobbyMode] ? this.lobbyMode : 'tdm'));
    }
    if (act === 'audio') {
      const s = this.s;
      s.musicEnabled = s.musicEnabled === false;
      try {
        if (s.musicEnabled) { g.audio?.init?.(); g.audio?.resume?.(); }
        g.audio?.setMusicEnabled?.(s.musicEnabled);
      } catch { /* audio unavailable */ }
      saveSettings(s);
      this.renderPage();
      return;
    }
    if (act === 'nav-toggle') { this.el.classList.toggle('nav-open'); return; }
    if (act === 'leave') {
      g.started = false; g.hud?.show?.(false); g.match?.abandon?.();
      this.stage?.hide?.();
      this.open(false);
    } else if (['settings', 'controls', 'gunsmith', 'credits', 'home', 'room', 'loadout', 'operators', 'armory', 'profile'].includes(act)) {
      this.page = this.page === act && act !== 'home' ? 'home' : act;
      this.renderPage();
    }
  }

  /** Re-render touch-specific chrome after the overlay turns on/off (e.g. Settings toggle). */
  refreshTouchMode() {
    if (!this.el) return;
    const touch = !!this.game?.input?.touchMode;
    if (this._touchSide === touch) return;
    this._touchSide = touch;
    const side = this.el.querySelector('.side');
    if (side) {
      const top = side.scrollTop;
      side.innerHTML = sidebarHtml(touch);
      side.scrollTop = top;
      this.inspectButton = this.el.querySelector('[data-act=inspect]');
    }
    const open = this.el.classList.contains('on');
    if (open) this._updateInspectButton();
    if (open && (this.page === 'controls' || this.page === 'home')) this.renderPage();
    else this.el.querySelectorAll('nav .btn').forEach((b) => b.classList.toggle('sel', b.dataset.act === this.page));
  }

  _canStage() {
    if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') return false;
    const g = this.game;
    if (!g || (!g.charTemplate && !g.gunModels)) return false;
    const slot = this.main?.querySelector?.('.stage-slot');
    return !!(slot && slot.nodeType === 1);
  }

  /** Show / refresh the lightweight 3D stage for the current page; hide it everywhere else. */
  _mountStage() {
    const page = this.page;
    const wanted = page === 'home' || page === 'end' || page === 'room' || page === 'loadout' || page === 'gunsmith' || page === 'operators';
    if (!wanted || !this._canStage()) { this.stage?.hide?.(); return; }
    try {
      if (!this.stage) this.stage = new LobbyStage(this.game);
      const s = this.s, prof = s.profile || DEFAULT_PROFILE, lo = s.loadout || {};
      const primary = WEAPONS[lo.primary] ? lo.primary : 'm4';
      const baseSkin = s.skins?.[primary] || 'factory';
      if (page === 'end') {
        const d = this.endData || {};
        const mvp = d.mvp || this.game.player;
        const opId = mvp === this.game.player ? prof.operator : (mvp?.operatorId || prof.operator);
        this.stage.show({ variant: 'end', operator: opId, weaponId: d.weaponId || primary, skinId: d.skinId || baseSkin });
      } else if (page === 'room') {
        this.stage.show({ variant: 'room', operator: prof.operator, weaponId: primary, skinId: baseSkin });
      } else if (page === 'loadout' || page === 'gunsmith') {
        const wpId = WEAPONS[this.gsWeapon] ? this.gsWeapon : primary;
        this.stage.show({ variant: 'loadout', operator: prof.operator, weaponId: wpId, skinId: s.skins?.[wpId] || 'factory' });
      } else if (page === 'operators') {
        this.stage.show({ variant: 'lobby', operator: this.opPreview || prof.operator, weaponId: primary, skinId: baseSkin });
      } else {
        this.stage.show({ variant: 'lobby', operator: prof.operator, weaponId: primary, skinId: baseSkin });
      }
    } catch (error) {
      console.warn('Stage unavailable', error);
    }
  }

  renderPage() {
    const m = this.main;
    if (!m) return;
    const custom = { home: homePage, room: roomPage, gunsmith: gunsmithPage, loadout: gunsmithPage, operators: operatorsPage, armory: armoryPage, profile: profilePage };
    const own = { settings: this.settingsHtml, controls: this.controlsHtml, credits: this.creditsHtml };
    const page = (custom[this.page] || own[this.page]) ? this.page : 'home';
    this.page = page;
    const html = custom[page] ? custom[page](this) : own[page].call(this);
    m.innerHTML = html;
    m.scrollTop = 0;
    m.dataset.page = page;
    if (this.el?.dataset) this.el.dataset.page = page;
    this.el?.classList?.remove('nav-open');
    m.classList?.remove('swap'); void m.offsetWidth; m.classList?.add('swap');
    this.el?.querySelectorAll?.('nav .btn').forEach((b) => b.classList.toggle('sel', b.dataset.act === page || (page === 'loadout' && b.dataset.act === 'gunsmith')));
    this.renderProfile();
    this.bindPage();
    this._mountStage();
  }

  renderProfile() {
    const c = this.s?.career || {};
    const L = levelInfo(c.xp || 0);
    const prof = this.s?.profile || DEFAULT_PROFILE;
    const rank = rankForRp(c.rp || 0);
    const html = `
      <span class="lvl"><b>${L.lvl}</b><span>${tr('LVL')}</span></span>
      <span class="pinfo"><span class="pname">${esc(prof.name)}</span><span class="rank">${tr(rankName(L.lvl))} <em>· ${esc(tr(rank.name))}</em></span>
        <span class="xpbar"><i style="transform:scaleX(${L.frac.toFixed(3)})"></i></span>
        <span class="xptxt">${L.into.toLocaleString()} / ${L.need.toLocaleString()} ${tr('XP')} · ${c.matches || 0} ${tr('matches')} · ${c.kills || 0} ${tr('kills')}</span></span>`;
    const side = this.el?.querySelector?.('#menuProfile');
    if (side) side.innerHTML = html;
    const hero = this.el?.querySelector?.('#lobbyProfile');
    if (hero) hero.innerHTML = html;
  }

  // ---------------------------------------------------------------- pages
  homeHtml() { return homePage(this); }
  roomHtml() { return roomPage(this); }
  operatorsHtml() { return operatorsPage(this); }
  armoryHtml() { return armoryPage(this); }
  profileHtml() { return profilePage(this); }
  gunsmithHtml() { return gunsmithPage(this); }

  controlsHtml() {
    if (this.game?.input?.touchMode) {
      const row = (keys, text) => `<div class="krow"><span class="keys"><kbd class="touch-key">${tr(keys)}</kbd></span><span>${tr(text)}</span></div>`;
      return `<div class="sub-page controls-page codm-sub"><header class="sub-top"><button type="button" class="sub-back" data-act="home">‹ ${tr('LOBBY')}</button><h2 class="sub-title">${tr('Controls')}</h2><span class="sub-count">${tr('Touch controls')}</span></header>
      <div class="sub-body cards-2"><div class="card"><h3>${tr('Touch controls')}</h3><div class="kgrid">
        <div>${row('Left stick', 'Move · push past the ring to sprint · double-push for tactical sprint')}${row('Right side', 'Drag to look · optional gyro fine-tuning')}${row('Fire', 'Large bullet button · enable Left fire for claw grip')}${row('ADS', 'Tap to aim · hold Breath while scoped')}${row('Zoom', 'Tap to switch 4× / 8× on variable scopes')}</div>
        <div>${row('Jump', 'Jump · vault · mantle')}${row('Crouch', 'Crouch · slide while sprinting')}${row('Prone', 'Tap to go prone or get up')}${row('Reload', 'Reload (tactical keeps one chambered)')}${row('Mode', 'Change fire mode')}</div>
        <div>${row('Lean L', 'Tap to lean left')}${row('Lean R', 'Tap to lean right')}${row('Primary', 'Switch primary / secondary')}${row('Melee', 'Melee · backstab kills')}${row('Frag', 'Hold to cook · release to throw')}${row('Laser', 'Toggle laser when equipped')}${row('Inspect', 'Inspect weapon · tap again to lower')}</div>
      </div></div>
      <div class="card"><h3>${tr('Field notes')}</h3><div class="notes">
        <p>Drag the floating joystick to move. Push past the outer ring or double-push forward to sprint; the Move indicator switches to Sprint.</p>
        <p>Buttons are circular so they are easy to hit with either thumb. Open Settings → Touch controls to resize, fade or mirror them, pick a layout preset or Edit layout to drag and resize every control.</p>
        <p>The top bar pauses, opens the route map, scoreboard and range reset. Your health, weapon and ammo sit below the minimap. Switching apps pauses the match; resume from the menu.</p>
      </div></div></div>`;
    }
    const k = (key, label) => `<div class="krow"><span class="keys">${key.split(' ').map((x) => x === '/' ? 'or' : `<kbd>${['Mouse', 'LMB', 'RMB'].includes(x) ? tr(x) : x}</kbd>`).join('')}</span><span>${tr(label)}</span></div>`;
    return `<div class="sub-page controls-page codm-sub"><header class="sub-top"><button type="button" class="sub-back" data-act="home">‹ ${tr('LOBBY')}</button><h2 class="sub-title">${tr('Controls')}</h2><span class="sub-count">${tr('Keys & field notes')}</span></header>
    <div class="sub-body cards-2"><div class="card"><h3>${tr('Controls')}</h3><div class="kgrid">
      <div>${k('W A S D', 'Move')}${k('Mouse', 'Look')}${k('LMB', 'Fire')}${k('RMB', 'Aim down sights')}
      ${k('Shift', 'Sprint · double-tap tactical sprint · hold breath when scoped')}${k('Space', 'Jump · vault · mantle')}
      ${k('C / Ctrl', 'Crouch · Slide while sprinting')}${k('Z', 'Go prone / get up')}${k('L-Alt', 'Walk quietly')}${k('Q E', 'Hold to lean left / right')}</div>
      <div>${k('R', 'Reload (tactical keeps one chambered)')}${k('B', 'Fire mode')}${k('1 2', 'Primary / secondary (or wheel)')}
      ${k('V', 'Melee · backstab kills')}${k('G', 'Frag grenade · hold to cook')}${k('I', 'Inspect weapon · tap again to lower')}${k('L', 'Toggle laser')}
      ${k('M', 'Hold for the route map')}${k('Tab', 'Scoreboard or range stats')}
      ${k('F', 'Restart shooting range')}${k('T', 'Gunsmith while dead')}${k('Esc', 'Pause')}</div>
    </div></div>
    <div class="card"><h3>${tr('Field notes')}</h3><div class="notes">
      <p>Bullets are simulated projectiles with travel time and drop. Wood, plaster and thin metal can be shot through; concrete and brick stop rounds.</p>
      <p>Tactical reloads are faster and keep a round chambered. Sprinting lowers your weapon — there is a short sprint-to-fire delay.</p>
      <p>Bots hear unsuppressed gunfire and footsteps; walk or crouch to stay quiet. Four kills without dying calls in a UAV.</p>
    </div></div></div>`;
  }

  creditsHtml() {
    const c = (what, who) => `<div class="cr"><b>${tr(what)}</b><span>${tr(who)}</span></div>`;
    return `<div class="sub-page credits-page codm-sub"><header class="sub-top"><button type="button" class="sub-back" data-act="home">‹ ${tr('LOBBY')}</button><h2 class="sub-title">${tr('Credits')}</h2><span class="sub-count">${tr('CALL OF FORCES')} · ${tr('Created by Gab')}</span></header>
    <div class="sub-body"><div class="card"><h3>${tr('Credits')}</h3><div class="credits">
      ${c('Game design & development', 'Gab — Call of Forces • Created by Gab')}
      ${c('First-person guns', 'Sketchfab CC BY 4.0: Firewarden (M4A1), Hitansh_3DArtist (SCAR-L), Rotuma (MP5), Naudaff3D (M24), erhanmatur (AWM), Alexcanot (P226), egorbelous (M1911); ArmsMuseum (VSS, CC0); tris09 (870)')}
      ${c('Optics', 'valterjherson1, Argentavisss, ense7en — CC BY 4.0')}
      ${c('First-person arms & grip templates', 'DJMaesen, ccransh — CC BY 4.0')}
      ${c('First-person rifle animations', 'Free FPS Template (Fab), used under its licence')}
      ${c('Fallback weapons & FP data', 'Operation Steel Tide (MIT) · meshes CC0 by nisu, taradavies, Quaternius')}
      ${c('Soldiers', '1799danly (tactical suit), BAMEN — CC BY 4.0')}
      ${c('Bot motion capture', '100STYLE (Mason, Starke, Komura) — CC BY 4.0 · Quaternius UAL 1 & 2 — CC0')}
      ${c('Gunshots & foley', 'The Free Firearm Sound Library — CC0')}
      ${c('Impacts, footsteps, UI & explosion sounds', 'Kenney (Impact, Interface, Sci-Fi Sounds) — CC0')}
      ${c('Textures, props, HDRI, decals', 'ambientCG & Poly Haven — CC0')}
      ${c('Upscaling', 'AMD FidelityFX FSR 1 (EASU/RCAS) — MIT')}
      ${c('Fonts', 'Rajdhani, Barlow Condensed — SIL OFL')}
      ${c('Optional community assets', 'See docs/CODM_ASSETS_GUIDE.md — CuiGames, mint.gg, Sketchfab, Kenney, game-icons, openvfx')}
      ${c('Full list', 'See README.md › Credits & licences')}
    </div></div></div></div>`;
  }

  settingsHtml() {
    const s = this.s;
    const u = updateState(this);
    const range = (key, label, min, max, step, fmt = (v) => v) => `<label>${tr(label)}</label><div class="rng"><input type="range" data-set="${key}" aria-label="${tr(label)}" min="${min}" max="${max}" step="${step}" value="${s[key]}" style="--p:${((s[key] - min) / (max - min)) * 100}%"></div><span class="val" data-val="${key}">${fmt(s[key])}</span>`;
    const check = (key, label, hint = '') => `<label>${tr(label)}</label><label class="tog"><input type="checkbox" data-set="${key}" aria-label="${tr(label)}" ${s[key] ? 'checked' : ''}><i></i>${hint && `<span>${tr(hint)}</span>`}</label><span></span>`;
    const sel = (key, label, opts, value = s[key]) => `<label>${tr(label)}</label><div class="seg">${opts.map(([v, t]) => `<button class="${String(value) === String(v) ? 'on' : ''}" data-seg="${key}" data-v="${v}">${tr(t)}</button>`).join('')}</div><span></span>`;
    return `<div class="sub-page settings-page codm-sub"><header class="sub-top"><button type="button" class="sub-back" data-act="home">‹ ${tr('LOBBY')}</button><h2 class="sub-title">${tr('Settings')}</h2><span class="sub-count">${esc(this._appVersionText ? this._appVersionText() : 'v2.0.0')}</span></header>
    <div class="sub-body cards-2">
    <div class="card"><h3>${tr('Mouse & controls')}</h3><div class="opts">
      ${range('sensitivity', 'Sensitivity', 0.2, 24, 0.05)}${range('adsSensMult', 'ADS sens multiplier', 0.3, 4, 0.05)}
      ${check('invertY', 'Invert Y')}${check('toggleAds', 'Toggle ADS', 'Off = hold · On = toggle')}${check('holdCrouch', 'Hold to crouch', 'Off = toggle crouch')}
    </div></div>
    <div class="card"><h3>${tr('Video')}</h3><div class="opts">
      ${range('fov', 'World FOV (16:9 horizontal)', 70, 120, 1)}${range('viewmodelFov', 'Viewmodel FOV (vertical)', 40, 70, 1)}
      ${sel('renderBudget', 'Rendering mode', [['auto', 'Auto'], ['lean', 'Lean'], ['full', 'Full']])}
      <span class="budget-note" data-budget-note>${budgetNote(s.renderBudget)}</span>
      ${sel('scopeMode', 'Scope rendering', [['fov', 'FOV zoom'], ['pip', 'Picture in picture']])}
      <span class="budget-note">${tr('FOV zoom draws the world once. The 4×/8× view always uses FOV zoom.')}</span>
      ${sel('quality', 'Quality', [['auto', 'Auto'], ...QUALITY_NAMES.map((name, i) => [i, name])], s.qualityAuto === false ? s.quality : 'auto')}
      ${temporaryGraphics(s)
        ? `<span style="grid-column:1/-1;color:var(--dim);font-size:14px">${tr('Temporary graphics. Quality and upscaling reset when you reload.')}</span>`
        : `<span data-texture-notice hidden style="grid-column:1/-1;color:var(--dim);font-size:14px">${tr('Reload after the match to apply the new texture resolution.')}</span>`}
      ${sel('upscaling', 'Upscaling (FSR 1)', [['off', 'Off'], ['quality', 'Quality'], ['balanced', 'Balanced'], ['performance', 'Performance'], ['dynamic', 'Dynamic']])}
      ${range('sharpness', 'Sharpness', 0, 1, 0.05, (v) => Math.round(v * 100) + '%')}
      <label>${tr('Render resolution')}</label><span class="val resinfo" data-resinfo>${this.resInfo()}</span><span></span>
      ${range('renderScale', 'Render scale (FSR&nbsp;off&nbsp;only)', 0.5, 1, 0.05, (v) => Math.round(v * 100) + '%')}
      ${sel('targetFps', 'Target FPS', [[30, '30'], [60, '60'], [0, 'Unlimited']])}
      ${check('fpsCounter', 'Show FPS')}${check('dynamicRes', 'Dynamic resolution', 'On for Dynamic')}${check('adaptiveQuality', 'Adaptive quality', 'Requires Auto')}${check('reduceMotion', 'Reduce camera motion')}
      ${this.game?.renderer?.gpuTimer?.available ? check('gpuSampling', 'Sample GPU time', 'Include in local reports') : ''}
      <label>${tr('Graphics benchmark')}</label><div class="seg">${this.game?.started
        ? `<button data-bench disabled style="pointer-events:none">${tr('Available between matches')}</button>`
        : `<button data-bench>${tr('Run graphics benchmark')}</button>`}</div><span></span>
      ${s.gfxOverrides ? `<span class="budget-note" style="grid-column:1/-1">${tr('Benchmark recommendation active')} — ${tr('run the benchmark again or reset to defaults to clear it.')}</span>` : ''}
      <template id="timingControls">
        <label id="timingLabel"></label>
        <div class="seg matchTiming">
          <button type="button" id="saveTiming" title="${tr('Save local frame timings as JSON')}" aria-describedby="timingLabel timingSummary timingPrivacy">${tr('Save report')}</button>
          <span id="timingSummary" role="status"></span>
        </div>
        <span id="timingPrivacy" class="budget-note">${tr('Includes game asset paths and timings. Saved locally only.')}</span>
      </template>
      <label>${tr('Crosshair colour')}</label><div class="swatches">${['#ffffff', '#7dff6a', '#3fe0ff', '#ffd23f', '#ff4df0'].map((c) => `<button type="button" class="${s.crosshairColor === c ? 'on' : ''}" data-color="${c}" style="--c:${c}"></button>`).join('')}</div><span></span>
    </div></div>
    <div class="card"><h3>${tr('Audio')}</h3><div class="opts audio-opts">
      ${range('volume', 'Master volume', 0, 1, 0.01, (v) => Math.round(v * 100))}
      ${range('musicVolume', 'Music volume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%')}
      ${range('sfxVolume', 'SFX volume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%')}
      ${range('uiVolume', 'UI volume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%')}
      ${check('musicEnabled', 'Menu & match music', '2D tactical score · never cuts out')}
    </div></div>
    <div class="card"><h3>${tr('Touch controls')}</h3><div class="opts">
      ${sel('touchControls', 'Touch controls', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], s.touchControls === false ? 'off' : s.touchControls === true ? 'on' : 'auto')}
      ${sel('touchLayout', 'Layout', [['default', 'Default'], ['compact', 'Compact'], ['large', 'Large buttons'], ['custom', 'Custom']], s.touchLayout === 'custom' && s.touchLayoutCustom ? 'custom' : typeof s.touchLayout === 'string' && Object.hasOwn(TOUCH_LAYOUT_MAPS, s.touchLayout) ? s.touchLayout : 'default')}
      <div class="touch-layout-actions">
        <button type="button" class="touch-edit" data-touch-edit>${tr('Edit layout')}</button>
        <span class="budget-note" data-touch-edit-status role="status">${tr('Drag controls to move · corner handle to resize · Save keeps the layout.')}</span>
      </div>
      ${range('touchButtonScale', 'Button scale', 0.7, 1.4, 0.05, (v) => Math.round(v * 100) + '%')}
      ${range('touchOpacity', 'Button opacity', 0.25, 1, 0.05, (v) => Math.round(v * 100) + '%')}
      ${check('touchLeftFire', 'Left fire button', 'Claw grip')}
      ${check('touchLeanButtons', 'Lean buttons', 'Show Lean L / Lean R on the HUD')}
      ${sel('touchAimAssist', 'Aim assist', [['off', 'Off'], ['low', 'Low'], ['med', 'Med']])}
      ${check('touchGyro', 'Gyro aim', 'Tilt to fine-tune look')}
      ${check('haptics', 'Haptics')}
      <button type="button" class="touch-reset" data-touch-reset>${tr('Reset touch defaults')}</button><span></span>
    </div></div>
    <div class="card"><h3>${tr('Match')}</h3><div class="opts">
      ${sel('botDifficulty', 'Bot difficulty', Object.entries(DIFFICULTY).map(([k, d]) => [k, d.label]))}
      ${range('botCount', 'Team size', 1, 8, 1)}
      ${check('godMode', 'Practice: invulnerable')}
    </div></div>
    <div class="card update-card"><h3>${tr('Updates')}</h3><div class="update-panel">
      <div class="update-facts">
        <span>${tr('Installed version')}</span><b data-update-installed>${esc(updateVersionLabel(u))}</b>
        <span>${tr('Latest release')}</span><b data-update-latest>${esc(updateLatestLabel(u))}</b>
      </div>
      <div class="update-actions">
        <button type="button" class="update-check" data-update-check${u.checking ? ' disabled' : ''}>${tr(u.checking ? 'Checking...' : 'Check for updates')}</button>
        <a class="update-get" data-update-settings-download href="${esc(u.latest?.apkUrl || UPDATE_APK_URL)}" target="_blank" rel="noopener noreferrer"${u.latest ? '' : ' hidden'}>${tr('Download APK')}</a>
        <span class="budget-note update-status" data-update-status role="status">${esc(updateStatusText(u))}</span>
      </div>
    </div></div>
    </div></div>`;
  }

  /** "1232×693 → 1600×900 (FSR Quality)" for the settings page (render owner). */
  resInfo() {
    const R = this.game?.renderer, i = R?.internalSize, o = R?.outputSize;
    if (!i || !o) return '';
    const up = i.w !== o.w || i.h !== o.h;
    const mode = { off: R.dynScale < 1 ? 'Dynamic resolution' : 'Upscaled', quality: 'FSR Quality', balanced: 'FSR Balanced', performance: 'FSR Performance', dynamic: 'FSR Dynamic' }[R.upscaling] || '';
    const resolution = up ? `${i.w}×${i.h} → ${o.w}×${o.h} · ${tr(mode)}` : `${o.w}×${o.h} · ${R.upscaling === 'off' ? tr('FSR off') : tr(mode) + ' (100%)'}`;
    if (R.budgetLimited) return resolution + ' · ' + tr('Output limited');
    return R.softwareDprLimited ? resolution + ' · ' + tr('Software limit 1×') : resolution;
  }

  // The worker may finish reading a previous hang after Settings has opened.
  // Update only the report row, keeping focus and edits on the current page.
  refreshTiming() {
    const timing = this.game?.perf?.timing;
    if (!timing?.frames && !timing?.lastHang) return;
    const template = this.main?.querySelector?.('#timingControls');
    if (!template) return;
    template.replaceWith(template.content);
    const label = this.main.querySelector('#timingLabel');
    if (!label) return;
    const phase = { simulation: 'Simulation', worldPhysics: 'Physics', cameraAndEffects: 'Camera and effects',
      render: 'Rendering', waitingForFrame: 'Waiting for frame', loadoutCompile: 'Preparing loadout',
      shaderUniforms: 'Reading shader data', rosterSetup: 'Preparing match' }[timing.lastHang?.phase] || 'Game loop';
    const response = timing.lastHang?.responseAfterMs;
    label.textContent = tr(response ? 'Last stall' : timing.lastHang ? 'Unresponsive frame' : 'Match frame times');
    const gap = response ? `${(response / 1000).toFixed(1)}s gap` : '5s+ gap';
    const pace = timing.pacing?.();
    const info = timing.lastHang ? tr(phase) + ' · ' + gap :
      `${(timing.elapsed / timing.frames).toFixed(1)} ms avg · ${timing.peak.toFixed(1)} ms peak`;
    const summary = this.main.querySelector('#timingSummary');
    if (summary) summary.textContent = info + (pace?.p10Fps != null ? ` · ${pace.p10Fps} FPS P10 (last ${pace.frames})` : '');
  }

  bindPage() {
    const m = this.main, s = this.s, g = this.game || {};
    const autoTier = g.renderer?.gpuInfo?.tier ?? DEFAULT_SETTINGS.quality;
    const refreshGraphics = () => {
      const noteBudget = m.querySelector('[data-budget-note]');
      if (noteBudget) noteBudget.textContent = budgetNote(s.renderBudget);
      const scale = m.querySelector('[data-set="renderScale"]');
      if (scale) scale.disabled = s.upscaling !== 'off';
      const dynamic = m.querySelector('[data-set="dynamicRes"]');
      if (dynamic) {
        // Dynamic upscaling always scales. Keep the fixed-mode preference intact.
        dynamic.disabled = s.upscaling === 'dynamic';
        dynamic.checked = dynamic.disabled || s.dynamicRes !== false;
      }
      const auto = s.qualityAuto !== false;
      const adaptive = m.querySelector('[data-set="adaptiveQuality"]');
      if (!adaptive) return;
      // Preserve the player's preference while a fixed preset disables adaptation.
      adaptive.disabled = !auto;
      adaptive.checked = auto && s.adaptiveQuality !== false;
      m.querySelectorAll('[data-seg="quality"]').forEach((button) => {
        if (button.dataset.v === 'auto') button.textContent = `${tr('Auto')} (${tr(QUALITY_NAMES[auto ? s.quality : autoTier])})`;
        button.setAttribute('aria-pressed', button.classList.contains('on'));
      });
      const note = m.querySelector('[data-texture-notice]');
      if (!note || !g.assets) return;
      const scenery = s.quality === 0 ? 512 : auto && s.quality === 1 ? 1024 : undefined;
      note.hidden = g.assets.textureBudget?.scenery === scenery;
    };
    refreshGraphics();
    const refreshRes = () => {
      const el = m.querySelector('[data-resinfo]');
      if (!el) return;
      const text = this.resInfo();
      if (el.textContent !== text) el.textContent = text;
    };
    if (g.renderer) g.renderer.onResolutionChange = this.page === 'settings' ? refreshRes : null;

    const syncSeg = (key) => m.querySelectorAll(`[data-seg="${key}"]`).forEach((b) => b.classList.toggle('on', b.dataset.v === String(s[key])));
    const audioBuses = () => {
      try { g.audio?.setBusVolumes?.({ master: s.volume, music: s.musicVolume, sfx: s.sfxVolume, ui: s.uiVolume, musicEnabled: s.musicEnabled !== false }); } catch { /* stub audio */ }
    };
    const applyTouch = () => { try { g.touch?.applySettings?.(); g.syncTouchControls?.(); } catch { /* stub */ } };

    m.querySelectorAll('input[data-set]').forEach((el) => {
      const key = el.dataset.set;
      el.addEventListener('input', () => {
        const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? parseFloat(el.value) : el.value;
        s[key] = v;
        if (el.type === 'range') el.style.setProperty?.('--p', `${((v - el.min) / (el.max - el.min)) * 100}%`);
        const lbl = m.querySelector(`[data-val="${key}"]`);
        if (lbl) {
          if (key === 'volume') lbl.textContent = Math.round(v * 100);
          else if (['musicVolume', 'sfxVolume', 'uiVolume', 'renderScale', 'sharpness', 'touchButtonScale', 'touchOpacity'].includes(key)) lbl.textContent = Math.round(v * 100) + '%';
          else lbl.textContent = v;
        }
        if (['volume', 'musicVolume', 'sfxVolume', 'uiVolume'].includes(key)) audioBuses();
        if (key === 'musicEnabled') { try { g.audio?.setMusicEnabled?.(!!v); } catch { /* stub */ } }
        if (key === 'adaptiveQuality' && !v) s.adaptiveLevel = 0;
        if (key === 'targetFps') { g.adaptive?.reset?.(); g.renderer?.applySettings?.(); }
        if (['renderScale', 'sharpness', 'dynamicRes', 'adaptiveQuality'].includes(key)) { g.renderer?.applySettings?.(); refreshRes(); }
        if (['touchControls', 'touchButtonScale', 'touchOpacity', 'touchLeftFire', 'touchAimAssist', 'touchGyro', 'haptics', 'touchLeanButtons', 'toggleAds', 'holdCrouch'].includes(key)) {
          applyTouch();
          if (key === 'touchGyro') {
            if (v) {
              Promise.resolve(g.touch?.setGyro?.(true)).then((ok) => {
                if (ok === false) {
                  s.touchGyro = false;
                  const box = m.querySelector('[data-set="touchGyro"]');
                  if (box) box.checked = false;
                  saveSettings(s);
                }
              }).catch(() => {});
            } else g.touch?.setGyro?.(false);
          }
        }
        if (el.type === 'checkbox') { try { g.audio?.ui?.('click'); } catch { /* stub */ } }
        saveSettings(s);
      });
    });

    m.querySelectorAll('[data-seg]').forEach((el) => el.addEventListener('click', () => {
      const key = el.dataset.seg;
      if (key === 'scopeMode' && s.scopeMode === el.dataset.v) return;
      if (key === 'quality') {
        if (el.classList.contains('on')) return;
        s.qualityAuto = el.dataset.v === 'auto';
        s.quality = s.qualityAuto ? autoTier : Number(el.dataset.v);
        s.adaptiveLevel = 0;
        g.adaptive?.reset?.();
        if (s.upscalingAuto !== false) s.upscaling = PRESET_UPSCALING[s.quality];
      } else {
        if (key === 'touchControls') s.touchControls = el.dataset.v === 'auto' ? null : el.dataset.v === 'on';
        else if (key === 'targetFps') s.targetFps = Number(el.dataset.v);
        else if (key === 'touchLayout') {
          const v = el.dataset.v;
          if (v === 'custom' && !s.touchLayoutCustom) s.touchLayoutCustom = cloneTouchLayout(resolveTouchLayout(s));
          s.touchLayout = (v === 'custom' || Object.hasOwn(TOUCH_LAYOUT_MAPS, v)) ? v : 'default';
        } else s[key] = el.dataset.v;
        if (key === 'scopeMode') g.applyScopeMode?.();
        if (key === 'upscaling') s.upscalingAuto = false;
        if (key === 'renderBudget') {
          s.adaptiveLevel = 0;
          g.adaptive?.reset?.();
          if (g.renderer) { g.renderer.dynScale = 1; g.renderer.resetFrameTiming?.(); }
        }
        if (key === 'targetFps') { g.adaptive?.reset?.(); g.renderer?.applySettings?.(); }
        if (key === 'touchControls' || key === 'touchAimAssist') applyTouch();
        if (key === 'touchLayout') {
          applyTouch();
          const note = m.querySelector('[data-touch-edit-status]');
          if (note) note.textContent = tr('Drag controls to move · corner handle to resize · Save keeps the layout.');
        }
      }
      el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el));
      if (key === 'scopeMode') syncSeg('scopeMode');
      if (key === 'quality' || key === 'upscaling' || key === 'renderBudget') {
        refreshGraphics();
        g.renderer?.applySettings?.();
        m.querySelectorAll('[data-seg="upscaling"]').forEach((b) => b.classList.toggle('on', b.dataset.v === s.upscaling));
        refreshRes();
      }
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      saveSettings(s);
    }));

    m.querySelector('[data-touch-reset]')?.addEventListener('click', () => {
      Object.assign(s, {
        touchControls: null, touchButtonScale: 1, touchOpacity: 0.88, touchItemOpacity: {}, touchLeftFire: false,
        touchLayout: 'default', touchLayoutCustom: null, touchLeanButtons: true,
        touchAimAssist: 'low', touchGyro: false, haptics: true,
      });
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      saveSettings(s);
      g.syncTouchControls?.();
      applyTouch();
      if (this.page === 'settings' || this.page === 'controls') this.renderPage();
    });

    m.querySelector('[data-touch-edit]')?.addEventListener('click', () => {
      const note = m.querySelector('[data-touch-edit-status]');
      if (!g.touch || typeof g.touch.beginEdit !== 'function') {
        if (note) note.textContent = tr('Turn on Touch controls first, then edit the layout.');
        return;
      }
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      if (g.touch.beginEdit() === false && note) note.textContent = tr('Layout editing needs an active touch screen.');
    });

    m.querySelectorAll('[data-mode]').forEach((el) => el.addEventListener('click', () => {
      const act = el.dataset.mode;
      if (!NAV.some((n) => n.play && n.act === act)) return;
      this.lobbyMode = act;
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      if (this.page === 'home' || this.page === 'room') this._rerender(`[data-mode="${act}"]`);
    }));

    m.querySelector('[data-bench]')?.addEventListener('click', () => {
      if (g.started) return;
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      runBenchmark(g, {
        onApply: (rec) => {
          this._syncActiveSlot?.();
          saveSettings(s);
          try { g.audio?.ui?.('streak'); } catch { /* stub */ }
          this.toast?.(`${tr('Best settings applied')}: ${tr(rec?.label || 'Best High FPS')}`);
          g.renderer?.applySettings?.();
          applyTouch();
          if (this.page === 'settings') this._rerender('[data-bench]');
        },
      });
    });

    m.querySelector('[data-update-check]')?.addEventListener('click', () => {
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this.checkForUpdate({ manual: true });
    });

    m.querySelector('#timingControls')?.content?.querySelector('#saveTiming')?.addEventListener('click', () => {
      const data = JSON.stringify(g.perf.timing.report(), null, 2);
      const file = new Blob([data], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = 'call-of-forces-match-timings.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
    this.refreshTiming();

    m.querySelectorAll('[data-color]').forEach((el) => el.addEventListener('click', () => {
      s.crosshairColor = el.dataset.color;
      el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el));
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      saveSettings(s);
    }));

    // ---- Loadout / gunsmith
    m.querySelectorAll('[data-gs-weapon]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.gsWeapon, slot = el.dataset.gsSlot;
      const changed = s.loadout[slot] !== id;
      const browsing = this.gsWeapon !== id;
      if (changed) s.loadout[slot] = id;
      this.gsWeapon = id;
      this._applyLoadoutChange(changed);
      if (changed || browsing) this._rerender(`[data-gs-weapon="${id}"]`);
    }));
    m.querySelectorAll('[data-gs-att]').forEach((el) => el.addEventListener('click', () => {
      const cur = this.gsWeapon;
      const att = { ...(WEAPONS[cur].defaults || {}), ...(s.loadout.attachments[cur] || {}) };
      const slot = el.dataset.gsAtt, val = el.dataset.gsVal;
      if ((att[slot] ?? '') === val) return this._applyLoadoutChange(false);
      if (val) att[slot] = val; else delete att[slot];
      // Store explicit nulls so removing a default attachment sticks.
      const store = { ...att };
      for (const sl of SLOTS) if (!(sl in store)) store[sl] = null;
      s.loadout.attachments[cur] = store;
      this._applyLoadoutChange(true);
      this._rerender(`[data-gs-att="${slot}"][data-gs-val="${val}"]`);
    }));
    m.querySelectorAll('[data-cat]').forEach((el) => el.addEventListener('click', () => {
      const cat = el.dataset.cat;
      if (!WEAPON_CATS.some((c) => c.id === cat)) return;
      this.gsCat = cat;
      const list = cat === 'pistol' ? SECONDARY_LIST : PRIMARY_LIST;
      const inCat = list.filter((id) => WEAPON_CATS.find((c) => c.id === cat).classes.includes(WEAPONS[id]?.cls));
      if (inCat.length && (!inCat.includes(this.gsWeapon) || !this.gsWeapon)) this.gsWeapon = inCat[0];
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._rerender(`[data-cat="${cat}"]`);
    }));
    m.querySelectorAll('[data-gs-tab]').forEach((el) => el.addEventListener('click', () => {
      this.gsTab = el.dataset.gsTab === 'blueprint' ? 'blueprint' : 'camo';
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._rerender(`[data-gs-tab="${this.gsTab}"]`);
    }));
    m.querySelectorAll('[data-gs-camo]').forEach((el) => el.addEventListener('click', () => {
      const cur = WEAPONS[this.gsWeapon] ? this.gsWeapon : s.loadout.primary;
      const sk = skinById(el.dataset.gsCamo);
      if (s.skins?.[cur] === sk.id) { try { g.audio?.ui?.('click'); } catch { /* stub */ } return; }
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this.equipSkin(cur, sk.id);
      this._rerender(`[data-gs-camo="${sk.id}"]`);
    }));
    m.querySelectorAll('[data-gs-blueprint]').forEach((el) => el.addEventListener('click', () => {
      const bp = BLUEPRINTS.find((b) => b.id === el.dataset.gsBlueprint);
      const cur = WEAPONS[this.gsWeapon] ? this.gsWeapon : s.loadout.primary;
      if (!bp || !WEAPONS[cur]) return;
      const att = blueprintAttachments(cur, bp);
      const store = { ...att };
      for (const sl of SLOTS) if (!(sl in store)) store[sl] = null;
      s.loadout.attachments[cur] = store;
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this.equipSkin(cur, bp.skin);
      saveSettings(s);
      this._applyLoadoutChange(true);
      this.toast?.(`${tr('Blueprint applied')}: ${tr(bp.name)}`);
      this._rerender(`[data-gs-blueprint="${bp.id}"]`);
    }));
    m.querySelectorAll('[data-slot-select]').forEach((el) => el.addEventListener('click', () => {
      const i = Math.round(Number(el.dataset.slotSelect));
      if (!Number.isInteger(i) || i === s.activeSlot) return;
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._switchSlot(i);
      this._rerender(`[data-slot-select="${i}"]`);
    }));
    const applyRename = () => {
      const input = m.querySelector('[data-slot-name]');
      const active = Number.isInteger(s.activeSlot) ? s.activeSlot : 0;
      const slots = s.loadoutSlots;
      if (!input || !Array.isArray(slots) || !slots[active]) return;
      const name = String(input.value || '').replace(/[<>]/g, '').trim().slice(0, 16) || SLOT_NAMES[active];
      slots[active].name = name;
      input.value = name;
      const lbl = m.querySelector(`[data-slot-select="${active}"] b`);
      if (lbl) lbl.textContent = name;
      saveSettings(s);
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this.toast?.(`${tr('Slot renamed')}: ${name}`);
    };
    m.querySelector('[data-slot-rename]')?.addEventListener('click', applyRename);
    m.querySelector('[data-slot-name]')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); applyRename(); }
    });

    // ---- Operators
    m.querySelectorAll('[data-op-id]').forEach((el) => el.addEventListener('click', () => {
      const id = operatorById(el.dataset.opId).id;
      this.opPreview = id;
      const on = (s.profile || DEFAULT_PROFILE).operator === id;
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      if (on) { this._rerender(`[data-op-id="${id}"]`); return; }
      s.profile = cleanProfile({ ...(s.profile || DEFAULT_PROFILE), operator: id });
      saveSettings(s);
      this._rerender(`[data-op-id="${id}"]`);
      this.toast?.(`${tr('Operator')}: ${tr(operatorById(id).name)}`);
    }));

    // ---- Armory
    m.querySelectorAll('[data-arm-weapon]').forEach((el) => el.addEventListener('click', () => {
      if (!WEAPONS[el.dataset.armWeapon]) return;
      this.armoryWeapon = el.dataset.armWeapon;
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._rerender(`[data-arm-weapon="${this.armoryWeapon}"]`);
    }));
    m.querySelectorAll('[data-skin-id]').forEach((el) => el.addEventListener('click', () => {
      const wp = WEAPONS[this.armoryWeapon] ? this.armoryWeapon : s.loadout?.primary || 'm4';
      const sk = skinById(el.dataset.skinId);
      if (s.skins?.[wp] === sk.id) { try { g.audio?.ui?.('click'); } catch { /* stub */ } return; }
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this.equipSkin(wp, sk.id);
      this._rerender(`[data-skin-id="${sk.id}"]`);
    }));

    // ---- Profile
    m.querySelectorAll('[data-card]').forEach((el) => el.addEventListener('click', () => {
      s.profile = cleanProfile({ ...(s.profile || DEFAULT_PROFILE), card: el.dataset.card });
      saveSettings(s);
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this.renderProfile();
      this._rerender(`[data-card="${s.profile.card}"]`);
    }));
    m.querySelectorAll('[data-avatar]').forEach((el) => el.addEventListener('click', () => {
      s.profile = cleanProfile({ ...(s.profile || DEFAULT_PROFILE), avatar: el.dataset.avatar });
      saveSettings(s);
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._rerender(`[data-avatar="${s.profile.avatar}"]`);
    }));
    m.querySelectorAll('[data-frame]').forEach((el) => el.addEventListener('click', () => {
      s.profile = cleanProfile({ ...(s.profile || DEFAULT_PROFILE), frame: el.dataset.frame });
      saveSettings(s);
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._rerender(`[data-frame="${s.profile.frame}"]`);
    }));
    const nameInput = m.querySelector('[data-profile-name]');
    const saveName = () => {
      if (!nameInput) return;
      const next = cleanProfile({ ...(s.profile || DEFAULT_PROFILE), name: nameInput.value });
      s.profile = next;
      nameInput.value = next.name;
      saveSettings(s);
      this.renderProfile();
      this.toast?.(`${tr('Profile updated')}: ${next.name}`);
    };
    nameInput?.addEventListener('input', () => {
      const live = String(nameInput.value || '').replace(/[<>]/g, '').slice(0, 16);
      s.profile = { ...(s.profile || DEFAULT_PROFILE), name: live || DEFAULT_PROFILE.name };
      const n = m.querySelector('[data-kc-name]'); if (n) n.textContent = s.profile.name;
      const av = m.querySelector('[data-kc-av] i'); if (av) av.textContent = s.profile.name.slice(0, 1).toUpperCase();
    });
    nameInput?.addEventListener('change', saveName);
    nameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); saveName(); nameInput.blur?.(); }
    });
    m.querySelector('[data-profile-save]')?.addEventListener('click', () => {
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      saveName();
      this._rerender('[data-profile-save]');
    });

    // ---- Match / ranked room
    m.querySelectorAll('[data-room-ranked]').forEach((el) => el.addEventListener('click', () => {
      this.roomRanked = el.dataset.roomRanked === '1';
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._rerender(`[data-room-ranked="${this.roomRanked ? '1' : '0'}"]`);
    }));
    m.querySelectorAll('[data-room-map]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.roomMap;
      if (!ROOM_MAPS.some((r) => r.id === id)) return;
      this.roomMap = id;
      el.parentElement?.querySelectorAll?.('button').forEach((b) => {
        const on = b === el;
        b.classList.toggle('on', on);
        b.setAttribute?.('aria-pressed', String(on));
      });
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
    }));
    m.querySelectorAll('[data-room-size]').forEach((el) => el.addEventListener('click', () => {
      const n = Math.round(Number(el.dataset.roomSize));
      if (!Number.isFinite(n)) return;
      s.botCount = Math.min(8, Math.max(1, n));
      saveSettings(s);
      try { g.audio?.ui?.('click'); } catch { /* stub */ }
      this._rerender(`[data-room-size="${s.botCount}"]`);
    }));
    m.querySelector('[data-room-start]')?.addEventListener('click', () => {
      if (this.el?.inert) return;
      const overlay = m.querySelector('[data-deploy-overlay]');
      overlay?.classList.add('on');
      const count = overlay?.querySelector?.('.deploy-count');
      if (count) {
        clearInterval(this._deployCountTimer);
        const seq = ['3', '2', '1', 'DEPLOY'];
        let i = 0;
        const show = () => {
          count.textContent = seq[i];
          count.classList?.remove?.('pop');
          void count.offsetWidth;
          count.classList?.add?.('pop');
          if (i < seq.length - 1) i++;
          else clearInterval(this._deployCountTimer);
        };
        show();
        this._deployCountTimer = setInterval(show, 520);
      }
      try { g.audio?.init?.(); g.audio?.resume?.(); g.audio?.ui?.('deploy'); } catch { /* audio */ }
      this._pendingRanked = this.roomRanked === true;
      this.play(MODE_META[this.lobbyMode] ? this.lobbyMode : 'tdm');
    });
  }

  // A selection rebuilds the buttons. Keep the active option and scroll position.
  _rerender(selector) {
    const m = this.main;
    const st = m.scrollTop;
    const renderers = {
      gunsmith: () => this.gunsmithHtml(), loadout: () => this.gunsmithHtml(), operators: () => this.operatorsHtml(),
      armory: () => this.armoryHtml(), profile: () => this.profileHtml(), room: () => this.roomHtml(), home: () => this.homeHtml(),
    };
    const fn = renderers[this.page] || renderers.gunsmith;
    m.innerHTML = fn();
    m.scrollTop = st;
    m.querySelector?.(selector)?.focus?.({ preventScroll: true });
    this.renderProfile();
    this.bindPage();
    this._mountStage();
  }

  // ---------------------------------------------------------------- end of match
  showEnd(result) {
    const g = this.game, p = g.player, c = this.s.career, ms = g.matchStats || {};
    g.hud?.scoreboard?.(false);
    g.hud?.show?.(false);
    const before = levelInfo(c.xp);
    const winBonus = result === 'VICTORY' ? 500 : result === 'DRAW' ? 250 : 100;
    const xpGain = Math.round(p.stats.score + winBonus);
    const rpBefore = Number.isFinite(c.rp) ? c.rp : 0;
    const ranked = !!this.matchRanked;
    const rpDelta = ranked ? rpDeltaFor(result, p.stats.score, p.stats.kills) : 0;
    const rankedBefore = rankForRp(rpBefore);
    c.xp += xpGain; c.matches++; if (result === 'VICTORY') c.wins++;
    c.kills += p.stats.kills; c.deaths += p.stats.deaths;
    c.headshots = (c.headshots || 0) + (ms.headshots || 0);
    c.shots = (c.shots || 0) + (ms.shots || 0);
    c.hits = (c.hits || 0) + (ms.hits || 0);
    c.bestStreak = Math.max(c.bestStreak || 0, ms.bestStreak || 0);
    c.rp = Math.max(0, rpBefore + rpDelta);
    const rankedAfter = rankForRp(c.rp);
    const peak = COMPETITIVE_RANKS.find((r) => r.name === c.peakRank);
    if (!peak || rankedAfter.tier >= peak.tier) c.peakRank = rankedAfter.name;
    saveSettings(this.s);
    const sorted = [...(g.actors || [])].sort((a, b) => b.stats.score - a.stats.score);
    const mvp = sorted[0] || p;
    const weaponId = WEAPONS[this.s.loadout?.primary] ? this.s.loadout.primary : 'm4';
    // Only award XP on match completion.
    this.endData = {
      result, before, after: levelInfo(c.xp), xpGain, winBonus, rpBefore, rpDelta, ranked, rankedBefore, rankedAfter,
      mvp, weaponId, skinId: this.s.skins?.[weaponId] || 'factory',
    };
    this.renderEnd();
  }

  renderEnd() {
    const d = this.endData;
    const { result, before, after, xpGain, winBonus, rpDelta, ranked, rankedBefore, rankedAfter, mvp } = d;
    const g = this.game, p = g.player, ms = g.matchStats || {};
    const s = this.s, prof = s.profile || DEFAULT_PROFILE, c = s.career || {};
    const sorted = [...(g.actors || [])].sort((a, b) => b.stats.score - a.stats.score);
    const place = sorted.indexOf(p) + 1;
    const acc = ms.shots ? Math.round((ms.hits / ms.shots) * 100) : 0;
    const kd = (p.stats.kills / Math.max(1, p.stats.deaths)).toFixed(2);
    const medals = Object.entries(ms.medals || {}).sort((a, b) => (MEDALS[b[0]]?.tier ?? 0) - (MEDALS[a[0]]?.tier ?? 0));
    const resCls = result === 'VICTORY' ? 'win' : result === 'DRAW' ? 'draw' : 'loss';
    const stat = (lbl, val, i) => `<div class="st" style="--i:${i}"><b>${val}</b><span>${tr(lbl)}</span></div>`;
    const teamRows = (list) => list.map((a, i) => `<tr class="${a === p ? 'me' : ''}"><td class="rk">${i + 1}</td><td>${esc(a === p ? tr(a.name) : a.name)}</td><td class="n">${a.stats.score}</td><td class="n">${a.stats.kills}</td><td class="n">${a.stats.deaths}</td><td class="n">${a.stats.assists}</td></tr>`).join('');
    const thead = `<tr><th></th><th>${tr('OPERATOR')}</th><th class="n">${tr('SCORE')}</th><th class="n">${tr('K')}</th><th class="n">${tr('D')}</th><th class="n">${tr('A')}</th></tr>`;
    const boards = g.mode?.teams
      ? `<div class="eboards"><div class="ta"><h4><span>${tr('FRIENDLY')}</span><b>${g.mode.score[p.team]}</b></h4><table>${thead}${teamRows(sorted.filter((a) => a.team === p.team))}</table></div><div class="tb"><h4><span>${tr('ENEMY')}</span><b>${g.mode.score[1 - p.team]}</b></h4><table>${thead}${teamRows(sorted.filter((a) => a.team !== p.team))}</table></div></div>`
      : `<div class="eboards one"><div><table>${thead}${teamRows(sorted)}</table></div></div>`;
    const isSelf = mvp === p;
    const mvpProfile = {
      name: isSelf ? prof.name : (mvp?.name || prof.name),
      card: isSelf ? prof.card : (mvp?.callingCard || 'midnight'),
      avatar: isSelf ? prof.avatar : (mvp?.avatarId || 'vanguard'),
      frame: isSelf ? prof.frame : (mvp?.frameId || 'tactical'),
    };
    const mvpKc = killCardHtml(mvpProfile, isSelf ? c : { xp: 1200, kills: mvp?.stats?.kills || 0, deaths: mvp?.stats?.deaths || 0, wins: 1, rp: 0 }, { weapon: WEAPONS[d.weaponId]?.name || 'M4A1' });
    const rpText = ranked ? `${rpDelta >= 0 ? '+' : ''}${rpDelta} RP` : '0 RP';
    const rpPct = Math.round((rankedAfter.frac || 0) * 100);
    const rpFromPct = Math.round(((rankedBefore.frac || 0)) * 100);
    this.main.innerHTML = `<div class="endscreen ${resCls}">
      <div class="end-hero">
        <div class="hero-art" aria-hidden="true"><i></i><i></i><i></i><span class="hero-grid"></span></div>
        <div class="stage-slot end-stage" data-stage="end" aria-hidden="true"></div>
        <div class="end-headline">
          <span class="mvp-kicker">${tr('MATCH COMPLETE')} · <b>${isSelf ? tr('MVP') : esc(mvp?.name || tr('MVP'))}</b></span>
          <div class="rtxt">${tr(result)}</div>
          <div class="rsub">${esc(tr(g.mode.name))} · ${g.mode.teams ? `${g.mode.score[p.team]} — ${g.mode.score[1 - p.team]}` : `PLACED #${place} OF ${sorted.length}`}${ranked ? ` · ${tr('RANKED')}` : ''}</div>
          <div class="mvp-card">${mvpKc}</div>
        </div>
      </div>
      <div class="end-body">
        <div class="card end-stats-card"><h3>${tr('Your match')}</h3><div class="estats">
          ${stat('SCORE', p.stats.score, 0)}${stat('KILLS', p.stats.kills, 1)}${stat('DEATHS', p.stats.deaths, 2)}${stat('K/D', kd, 3)}
          ${stat('ACCURACY', acc + '%', 4)}${stat('HEADSHOTS', ms.headshots || 0, 5)}${stat('BEST STREAK', ms.bestStreak || 0, 6)}${stat('ASSISTS', p.stats.assists, 7)}
        </div></div>
        <div class="card end-progress-card">
          <h3>${tr('Progression')}</h3>
          <div class="exp"><div class="xl"><b class="lv">${before.lvl}</b><span>${tr('LVL')}</span></div><div class="xb"><div class="xpbar big"><i class="prev" style="transform:scaleX(${before.frac.toFixed(3)})"></i><i class="gain"></i></div>
            <div class="xptxt"><span>+${xpGain.toLocaleString()} XP</span><span class="dim">MATCH ${p.stats.score} · ${tr(result === 'VICTORY' ? 'WIN' : result === 'DRAW' ? 'DRAW' : 'COMPLETION')} +${winBonus}</span></div></div></div>
          <div class="rp-gain">
            <div class="rp-head"><b style="color:${rankedAfter.color}">${esc(tr(rankedAfter.name))} ${ROMAN[rankedAfter.division - 1]}</b><span class="rp-delta ${rpDelta >= 0 ? 'up' : 'down'}">${rpText}</span></div>
            <div class="rpbar big"><i class="rp-prev" style="width:${rpFromPct}%;background:${rankedBefore.color}"></i><i class="rp-new" style="left:${rpFromPct}%;width:${Math.max(0, rpPct - rpFromPct)}%;background:${rankedAfter.color}"></i></div>
            <div class="rp-foot"><span>${rankedAfter.rp.toLocaleString()} RP${rankedAfter.next ? ` · ${(rankedAfter.nextAt - rankedAfter.rp).toLocaleString()} ${tr('to')} ${tr(rankedAfter.next)}` : ` · ${tr('MAX RANK')}`}</span><span class="dim">${ranked ? tr('Ranked match') : tr('Casual · no RP change')}</span></div>
          </div>
        </div>
        <div class="card end-medals-card"><h3>${tr('Medals')}</h3>
          ${medals.length ? `<div class="emedals">${medals.map(([k, n], i) => `<div class="em" style="--i:${i}">${medalSvg(k, 52)}<span>${tr(MEDALS[k].title)}</span>${n > 1 ? `<b>×${n}</b>` : ''}</div>`).join('')}</div>` : `<div class="emedals none">${tr('No medals this time — chain kills, land headshots and break streaks to earn them.')}</div>`}
        </div>
        <div class="card end-boards-card"><h3>${tr('Scoreboard')}</h3>${boards}</div>
      </div>
      <div class="end-actions">
        <button type="button" class="end-btn primary" data-act="again">${tr('PLAY AGAIN')}</button>
        <button type="button" class="end-btn" data-act="leave">${tr('LOBBY')}</button>
      </div>
    </div>`;
    this.page = 'end';
    this.paused = false;
    this.main.dataset.page = 'end';
    if (this.el?.dataset) this.el.dataset.page = 'end';
    this.main.scrollTop = 0;
    this.el.classList.add('on');
    this.el.classList.remove('paused');
    this.el.classList.remove('nav-open');
    const resume = this.el.querySelector('[data-act=resume]'); if (resume) resume.style.display = 'none';
    const inspect = this.el.querySelector('[data-act=inspect]'); if (inspect) inspect.style.display = 'none';
    const leave = this.el.querySelector('[data-act=leave]'); if (leave) leave.style.display = 'none';
    this.el.querySelectorAll('.btn.play').forEach((b) => (b.style.display = ''));
    this.el.querySelectorAll('nav .btn').forEach((b) => b.classList.remove('sel'));
    const sub = this.el.querySelector('#menuSub'); if (sub) sub.textContent = tr('MATCH COMPLETE · PLAY AGAIN');
    this._enter();
    this.main.classList.remove('swap'); void this.main.offsetWidth; this.main.classList.add('swap');
    this.renderProfile();
    this._mountStage();
    // Animate XP bar: fill from previous to new (wrapping on level up).
    const gain = this.main.querySelector('.xpbar .gain'), lvEl = this.main.querySelector('.exp .lv');
    if (!gain || !lvEl) return;
    const startF = before.frac, levels = after.lvl - before.lvl;
    gain.style.left = `${startF * 100}%`;
    setTimeout(() => {
      if (!gain.isConnected) return;
      if (levels === 0) { gain.style.width = `${(after.frac - startF) * 100}%`; return; }
      gain.style.width = `${(1 - startF) * 100}%`;
      setTimeout(() => {
        if (!gain.isConnected) return;
        lvEl.textContent = after.lvl; lvEl.parentElement.classList.add('up');
        try { this.game.audio?.ui?.('streak'); } catch { /* stub */ }
        gain.style.transition = 'none'; gain.style.left = '0'; gain.style.width = '0';
        const prev = this.main.querySelector('.xpbar .prev'); if (prev) prev.style.transform = 'scaleX(0)';
        void gain.offsetWidth; gain.style.transition = '';
        gain.style.width = `${after.frac * 100}%`;
      }, 1000);
    }, 900);
  }
}
