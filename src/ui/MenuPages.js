// Call of Forces v2 menu page renderers (pure HTML builders; no DOM ownership).
// Every function takes the Menu instance `menu` and reads menu.s / menu.game defensively so bare
// Object.create(Menu.prototype) QA fixtures keep working.
import { tr } from './i18n.js';
import { WEAPONS, ATTACHMENTS, SLOTS, PRIMARY_LIST, SECONDARY_LIST, computeStats, bodyTTK } from '../game/weapons/WeaponDefs.js';
import { SKINS, RARITIES, RARITY_META, skinsFor, skinById } from '../game/weapons/SkinDefs.js';
import { OPERATORS, operatorById } from '../game/operators/OperatorDefs.js';
import {
  DEFAULT_PROFILE, CALLING_CARDS, AVATARS, RANK_FRAMES, CARD_BY_ID, AVATAR_BY_ID, FRAME_BY_ID,
  COMPETITIVE_RANKS, rankForRp, cardStyle, cardMotif,
} from '../game/profile/ProfileDefs.js';
import { DIFFICULTY } from '../game/bots/Bot.js';
import {
  esc, NAV, MODE_ORDER, MODE_META, levelInfo, rankName, ROOM_MAPS, WEAPON_CATS, ROMAN, ATTACH_LABELS, BLUEPRINTS,
  SLOT_NAMES, LOADOUT_SLOT_COUNT,
} from './menuShared.js';

const swatch = (colors) => `--sw1:${colors[0]};--sw2:${colors[1]};--sw3:${colors[2]}`;
const weaponCat = (id) => WEAPON_CATS.find((c) => c.classes.includes(WEAPONS[id]?.cls))?.id || 'ar';
const catWeapons = (cat) => {
  const list = cat === 'pistol' ? SECONDARY_LIST : PRIMARY_LIST;
  return list.filter((id) => weaponCat(id) === cat);
};
export const careerCredits = (c = {}) => Math.floor((c.xp || 0) * 0.15 + (c.kills || 0) * 10 + (c.wins || 0) * 100);
export const avatarStyle = (id) => {
  const a = AVATAR_BY_ID[id] || AVATARS[0];
  return `--av1:${a.colors[0]};--av2:${a.colors[1]}`;
};
export const frameStyle = (id) => {
  const f = FRAME_BY_ID[id] || RANK_FRAMES[0];
  return `--fr1:${f.colors[0]};--fr2:${f.colors[1]};--fra:${f.accent}`;
};

function modeCardsHtml(menu, mini = false) {
  const selected = MODE_META[menu.lobbyMode] ? menu.lobbyMode : 'tdm';
  return MODE_ORDER.map((act, i) => {
    const n = NAV.find((x) => x.act === act) || { label: act, sub: '' };
    const meta = MODE_META[act];
    const on = act === selected;
    return `<button type="button" class="mode-card ${meta.art} ${on ? 'sel' : ''}" data-mode="${act}" aria-pressed="${on}" style="--i:${i}">
      <span class="mode-top"><span class="mode-idx">0${i + 1}</span><span class="mode-tag">${tr(meta.tag)}</span></span>
      <span class="mode-art" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="mode-name">${tr(n.label)}</span>
      <span class="mode-desc">${tr(mini ? meta.desc : n.sub)}</span>
      <span class="mode-pick">${on ? tr('SELECTED') : tr('SELECT MODE')}</span>
    </button>`;
  }).join('');
}

function wcard(id, slotLabel) {
  const wid = WEAPONS[id] ? id : 'm4';
  const def = WEAPONS[wid];
  const lo = this?.s?.loadout || {};
  const { att } = computeStats(wid, { ...def.defaults, ...(lo.attachments?.[wid] || {}) });
  const list = SLOTS.filter((sl) => att[sl]).map((sl) => `<span>${esc(tr(ATTACHMENTS[att[sl]]?.name ?? ''))}</span>`).join('');
  return `<div class="wcard" data-act="gunsmith"><div class="slotlbl">${tr(slotLabel)}</div><div class="wn">${esc(def.name)}</div><div class="wc">${esc(tr(def.cls))}</div><div class="atts">${list || `<span class="dim">${tr('No attachments')}</span>`}</div></div>`;
}

// ---------------------------------------------------------------- Lobby (home)
export function homePage(menu) {
  const s = menu.s || {};
  const paused = !!menu.paused && !!(menu.game?.started);
  const touch = !!menu.game?.input?.touchMode;
  const lo = s.loadout || {};
  const career = s.career || {};
  const selMode = MODE_META[menu.lobbyMode] ? menu.lobbyMode : 'tdm';
  const selNav = NAV.find((n) => n.act === selMode) || NAV[0];
  const primary = WEAPONS[lo.primary] ? lo.primary : 'm4';
  const secondary = WEAPONS[lo.secondary] ? lo.secondary : 'p226';
  const def = WEAPONS[primary];
  const skin = skinById(s.skins?.[primary]);
  const prof = s.profile || DEFAULT_PROFILE;
  const op = operatorById(prof.operator);
  const L = levelInfo(career.xp || 0);
  const credits = careerCredits(career);
  const ver = menu._appVersionText ? menu._appVersionText() : 'v2.0.0';
  const range = menu.paused && menu.game?.mode?.range;
  const d = DIFFICULTY[s.botDifficulty]?.label ?? '';
  return `<div class="lobby codm-lobby">
    <div class="update-slot" data-update-slot>${menu._updateBannerHtml ? menu._updateBannerHtml() : ''}</div>
    <header class="lobby-top">
      <button type="button" class="lb-profile" data-act="profile" aria-label="${tr('Profile')}">
        <span class="lb-av" style="${avatarStyle(prof.avatar)};${frameStyle(prof.frame)}"><i>${esc((prof.name || 'G').slice(0, 1).toUpperCase())}</i></span>
        <span class="hero-profile" id="lobbyProfile"></span>
      </button>
      <div class="lb-actions">
        <span class="lb-cur" title="${tr('Credits')}"><i class="cur-ico" aria-hidden="true"></i><b>${credits.toLocaleString()}</b><small>CR</small></span>
        <button type="button" class="lb-ico ${s.musicEnabled === false ? 'muted' : ''}" data-act="audio" aria-label="${tr('Music')}" title="${tr('Music')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="6.5" cy="18" r="2.6" fill="currentColor"/><circle cx="16.5" cy="16" r="2.6" fill="currentColor"/></svg></button>
        <button type="button" class="lb-ico" data-act="settings" aria-label="${tr('Settings')}" title="${tr('Settings')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8a4 4 0 100 8 4 4 0 000-8zm9 4l-2.1-.6-.6-1.5 1.1-1.9-1.4-1.4-1.9 1.1-1.5-.6L14 4.5h-4l-.6 2.1-1.5.6-1.9-1.1-1.4 1.4 1.1 1.9-.6 1.5L3 12l2.1.6.6 1.5-1.1 1.9 1.4 1.4 1.9-1.1 1.5.6.6 2.1h4l.6-2.1 1.5-.6 1.9 1.1 1.4-1.4-1.1-1.9.6-1.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg></button>
        <span class="lb-ver">${esc(ver)}</span>
        <button type="button" class="lb-ico lb-menu" data-act="nav-toggle" aria-label="${tr('Menu')}" title="${tr('Menu')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
      </div>
    </header>
    <section class="lobby-mid">
      <div class="hero-art" aria-hidden="true"><i></i><i></i><i></i><span class="hero-grid"></span></div>
      <div class="stage-slot lobby-stage" data-stage="lobby" aria-hidden="true"></div>
      <div class="stage-caption">
        <span class="cap-op">${esc(op.name)} <em>${tr(op.role)}</em></span>
        <span class="cap-wpn"><b>${esc(def.name)}</b><em class="r-${skin.rarity}">${esc(tr(skin.name))}</em></span>
      </div>
      <div class="hero-copy">
        <span class="hero-kicker">${tr('CALL OF FORCES')} <b>${tr('DEPOT SECTOR')}</b></span>
        <h2 class="hero-title">${tr('CALL OF FORCES')}</h2>
        <p class="hero-sub">${tr('Choose a mode, lock in your loadout and deploy into the yard.')} <span class="hero-map">${tr('Call of Forces Depot')}</span></p>
        <div class="lobby-loadout-strip">${wcard.call(menu, primary, 'PRIMARY')}${wcard.call(menu, secondary, 'SECONDARY')}</div>
        <div class="hero-brief">
          ${range
            ? `<span><b>${tr('Shooting Range')}</b> · ${touch ? tr('Tap Scoreboard for stats') : tr('Hold Tab for stats')}</span>`
            : `<span><b>${tr('Bots')} · ${esc(d)}</b> · ${s.botCount}v${s.botCount} ${tr('Team modes')} · ${touch ? tr('Tap Map in the top bar for routes.') : tr('Hold M for the route map.')}</span>`}
        </div>
        ${paused ? `<button type="button" class="lobby-resume" data-act="resume">${tr('Resume')} · ${tr('Back to the fight')}</button>` : ''}
      </div>
    </section>
    <section class="lobby-modes" aria-label="${tr('Game modes')}">
      <div class="lobby-modes-head"><h3>${tr('SELECT MODE')}</h3><button type="button" class="modes-room-link" data-act="room"><span>${tr('MATCH ROOM')}</span><i aria-hidden="true">›</i></button></div>
      <div class="mode-grid">${modeCardsHtml(menu)}</div>
    </section>
    <nav class="lobby-dock" role="group" aria-label="${tr('Field panels')}">
      <button type="button" class="dock-btn" data-act="loadout"><i class="di di-loadout" aria-hidden="true"></i><b>${tr('LOADOUT')}</b><small>${tr('Gunsmith')}</small></button>
      <button type="button" class="dock-btn" data-act="operators"><i class="di di-ops" aria-hidden="true"></i><b>${tr('OPERATORS')}</b><small>${tr('8 kits')}</small></button>
      <button type="button" class="dock-btn" data-act="armory"><i class="di di-armory" aria-hidden="true"></i><b>${tr('ARMORY')}</b><small>${tr('Camos')}</small></button>
      <button type="button" class="dock-btn" data-act="profile"><i class="di di-profile" aria-hidden="true"></i><b>${tr('PROFILE')}</b><small>${tr('Kill card')}</small></button>
      <button type="button" class="lobby-start" data-act="start"><span class="start-eyebrow">${tr('DEPLOY')}</span><span class="start-ico" aria-hidden="true">▶</span><span class="start-txt">${tr('START')}</span><span class="start-mode">${tr(selNav.label)}</span></button>
    </nav>
  </div>`;
}

// ---------------------------------------------------------------- Match / Ranked room
export function roomPage(menu) {
  const s = menu.s || {};
  const ranked = menu.roomRanked === true;
  const career = s.career || {};
  const rank = rankForRp(career.rp || 0);
  const mode = MODE_META[menu.lobbyMode] ? menu.lobbyMode : 'tdm';
  const mapId = ROOM_MAPS.some((m) => m.id === menu.roomMap) ? menu.roomMap : 'depot';
  const size = Math.min(8, Math.max(2, Math.round(Number(s.botCount) || 6)));
  const op = operatorById((s.profile || DEFAULT_PROFILE).operator);
  return `<div class="room codm-sub" data-rank="${rank.name}">
    <header class="sub-top">
      <button type="button" class="sub-back" data-act="home" aria-label="${tr('Lobby')}">‹ ${tr('LOBBY')}</button>
      <h2 class="sub-title">${tr('MATCH ROOM')}</h2>
      <div class="seg room-toggle" role="group" aria-label="${tr('Match type')}">
        <button type="button" class="${!ranked ? 'on' : ''}" data-room-ranked="0" aria-pressed="${!ranked}">${tr('CASUAL')}</button>
        <button type="button" class="${ranked ? 'on' : ''}" data-room-ranked="1" aria-pressed="${ranked}">${tr('RANKED')}</button>
      </div>
    </header>
    <div class="room-body">
      <section class="room-stage">
        <div class="stage-slot" data-stage="room" aria-hidden="true"></div>
        <div class="room-stage-tag"><b>${esc(op.name)}</b><span>${ranked ? `${tr('RANKED')} · ${tr(rank.name)} ${ROMAN[rank.division - 1]}` : tr('CASUAL')}</span></div>
      </section>
      <section class="room-side">
        <div class="room-block ladder-block">
          <h3>${tr('Ranked ladder')}</h3>
          <div class="rank-ladder">${COMPETITIVE_RANKS.map((r) => `<span class="rl ${r.name === rank.name ? 'on' : ''}" style="--rc:${r.color}">${tr(r.name)}</span>`).join('<i aria-hidden="true">›</i>')}</div>
          <div class="rank-now"><b style="color:${rank.color}">${tr(rank.name)} ${ROMAN[rank.division - 1]}</b><span>${rank.rp.toLocaleString()} RP${rank.next ? ` · ${(rank.nextAt - rank.rp).toLocaleString()} ${tr('to')} ${tr(rank.next)}` : ` · ${tr('MAX RANK')}`}</span></div>
          <div class="rpbar"><i style="width:${(rank.frac * 100).toFixed(1)}%;background:${rank.color}"></i></div>
        </div>
        <div class="room-block">
          <h3>${tr('Mode')}</h3>
          <div class="room-opts modes">${MODE_ORDER.map((act) => {
            const n = NAV.find((x) => x.act === act);
            const meta = MODE_META[act];
            return `<button type="button" class="room-opt mode-opt ${meta.art} ${act === mode ? 'on' : ''}" data-mode="${act}" aria-pressed="${act === mode}"><b>${tr(n.label)}</b><small>${tr(meta.tag)}</small></button>`;
          }).join('')}</div>
        </div>
        <div class="room-block">
          <h3>${tr('Map')}</h3>
          <div class="room-opts maps">${ROOM_MAPS.map((m) => `<button type="button" class="room-opt map-opt ${m.id === mapId ? 'on' : ''}" data-room-map="${m.id}" aria-pressed="${m.id === mapId}"><i class="map-art" aria-hidden="true"></i><b>${tr(m.name)}</b><small>${tr(m.desc)}</small><em>${tr(m.tag)}</em></button>`).join('')}</div>
        </div>
        <div class="room-block room-two">
          <div><h3>${tr('Team size')}</h3><div class="room-opts sizes">${[3, 4, 5, 6, 7, 8].map((n) => `<button type="button" class="room-pill ${size === n ? 'on' : ''}" data-room-size="${n}" aria-pressed="${size === n}">${n}v${n}</button>`).join('')}</div></div>
          <div><h3>${tr('Bot difficulty')}</h3><div class="room-opts diffs">${Object.entries(DIFFICULTY).map(([k, d]) => `<button type="button" class="room-pill ${s.botDifficulty === k ? 'on' : ''}" data-seg="botDifficulty" data-v="${k}" aria-pressed="${s.botDifficulty === k}">${tr(d.label)}</button>`).join('')}</div></div>
        </div>
      </section>
    </div>
    <footer class="room-actions">
      <div class="room-brief">${ranked
        ? `${tr('Ranked')} · ${tr(rank.name)} ${ROMAN[rank.division - 1]} · +${120}–${180} RP`
        : tr('Casual · no RP change')} · ${esc(DIFFICULTY[s.botDifficulty]?.label ?? '')} · ${size}v${size}</div>
      <button type="button" class="room-start" data-room-start><span>${tr('START MATCH')}</span><small>${esc(tr(ROOM_MAPS.find((m) => m.id === mapId)?.name || 'Depot Compound'))} · ${esc(tr(NAV.find((n) => n.act === mode)?.label || 'Team Deathmatch'))}</small></button>
    </footer>
    <div class="deploy-overlay" data-deploy-overlay aria-live="polite"><span class="deploy-count" aria-hidden="true"></span><span class="deploy-label">${tr('DEPLOY')}</span></div>
  </div>`;
}

// ---------------------------------------------------------------- Loadout / Gunsmith
export function gunsmithPage(menu) {
  const s = menu.s || {};
  const lo = s.loadout || { primary: 'm4', secondary: 'p226', attachments: {} };
  const slotted = Array.isArray(s.loadoutSlots) && s.loadoutSlots.length ? s.loadoutSlots : [];
  const active = Math.min(LOADOUT_SLOT_COUNT - 1, Math.max(0, Number.isInteger(s.activeSlot) ? s.activeSlot : 0));
  const slot = slotted[active] || { name: SLOT_NAMES[active], primary: 'm4', secondary: 'p226', attachments: {}, skin: 'factory' };
  const cur = WEAPONS[menu.gsWeapon] ? menu.gsWeapon : (WEAPONS[lo.primary] ? lo.primary : 'm4');
  menu.gsWeapon = cur;
  const def = WEAPONS[cur];
  // Older saves can request no optic even on a model with a fixed one.
  const st = computeStats(cur, { ...def.defaults, ...(lo.attachments?.[cur] || {}) });
  const { att } = st;
  const base = computeStats(cur, {});
  const cat = WEAPON_CATS.some((c) => c.id === menu.gsCat) ? menu.gsCat : weaponCat(cur);
  const tab = menu.gsTab === 'blueprint' ? 'blueprint' : 'camo';
  const equippedSkin = skinById(s.skins?.[cur]);
  const equippedCount = Object.keys(s.skins || {}).length;

  const list = catWeapons(cat).map((id) => {
    const w = WEAPONS[id];
    const slotName = w.slot;
    const eq = lo[slotName] === id;
    return `<button type="button" class="wbtn ${id === cur ? 'sel' : ''} ${eq ? 'eq' : ''}" data-gs-weapon="${id}" data-gs-slot="${slotName}"><span class="wn">${esc(w.name)}</span><small>${esc(tr(w.cls))}</small>${eq ? `<em>${tr('EQUIPPED')}</em>` : ''}</button>`;
  }).join('');

  const slotsHtml = SLOTS.map((slotId) => {
    const opts = def.attachments.filter((a) => ATTACHMENTS[a].slot === slotId);
    if (!opts.length) return '';
    return `<div class="slot"><h4>${tr(ATTACH_LABELS[slotId] || slotId)}</h4>
      ${slotId === 'optic' && def.fixedOptic ? '' : `<button type="button" class="att ${!att[slotId] ? 'sel' : ''}" data-gs-att="${slotId}" data-gs-val="">${tr('None')}</button>`}
      ${opts.map((a) => `<button type="button" class="att ${att[slotId] === a ? 'sel' : ''}" data-gs-att="${slotId}" data-gs-val="${a}">${esc(tr(ATTACHMENTS[a].name))}</button>`).join('')}
    </div>`;
  }).join('');

  const bar = (label, v, b, max, invert = false, fmt = (x) => x) => {
    const pct = Math.min(100, (v / max) * 100), bp = Math.min(100, (b / max) * 100);
    const better = invert ? v < b : v > b;
    const cls = Math.abs(v - b) < 1e-6 ? '' : better ? 'delta-up' : 'delta-down';
    return `<span>${tr(label)}</span><div class="barbg"><i style="width:${Math.min(pct, bp)}%"></i>${cls ? `<i class="${cls}" style="left:${Math.min(pct, bp)}%;width:${Math.abs(pct - bp)}%"></i>` : ''}</div><span class="sv ${cls}">${fmt(v)}</span>`;
  };
  const burst = st.modes[0] === 'burst';
  const seconds = (x) => x.toFixed(2) + 's';
  const ttk = [8, 25, 50].map((distance) => {
    const { shots, ms } = bodyTTK(st, distance);
    return `<div class="ttk-point"><span>${distance} m</span><span><b>${ms}</b>ms</span><span>${shots} ${shots === 1 ? 'shot' : 'shots'}</span></div>`;
  }).join('');

  const camoPanel = `<div class="gs-camo-grid">${SKINS.map((sk) => `<button type="button" class="camo-chip r-${sk.rarity} ${equippedSkin.id === sk.id ? 'on' : ''}" data-gs-camo="${sk.id}" style="${swatch(sk.swatch)}" title="${esc(tr(sk.desc))}"><i></i><span>${esc(tr(sk.name))}</span></button>`).join('')}</div>
    <button type="button" class="gs-armory-link" data-act="armory">${tr('Open Armory')} · ${SKINS.length} ${tr('finishes')} ›</button>`;
  const bpPanel = `<div class="gs-bp-list">${BLUEPRINTS.map((bp) => `<button type="button" class="bp-card" data-gs-blueprint="${bp.id}"><b>${esc(tr(bp.name))}</b><small>${esc(tr(bp.desc))}</small><em>${esc(tr(skinById(bp.skin).name))}</em></button>`).join('')}</div>`;

  const slotButtons = Array.from({ length: LOADOUT_SLOT_COUNT }, (_, i) => {
    const sl = slotted[i] || { name: SLOT_NAMES[i], primary: 'm4', secondary: 'p226', attachments: {}, skin: 'factory' };
    return `<button type="button" class="lo-slot ${i === active ? 'on' : ''}" data-slot-select="${i}" aria-pressed="${i === active}"><span class="lo-slot-i">0${i + 1}</span><b>${esc(sl.name || SLOT_NAMES[i])}</b><small>${esc(WEAPONS[sl.primary]?.name || '')}</small></button>`;
  }).join('');

  return `<div class="gs-page codm-sub" data-tab="${tab}">
    <header class="sub-top gs-top">
      <button type="button" class="sub-back" data-act="home" aria-label="${tr('Lobby')}">‹ ${tr('LOBBY')}</button>
      <h2 class="sub-title">${tr('LOADOUT')} <span class="dim">· ${tr('Primary')} / ${tr('Secondary')}</span></h2>
      <div class="gs-tabs seg" role="tablist">
        <button type="button" class="${tab === 'camo' ? 'on' : ''}" data-gs-tab="camo" role="tab" aria-selected="${tab === 'camo'}">${tr('CAMO')}</button>
        <button type="button" class="${tab === 'blueprint' ? 'on' : ''}" data-gs-tab="blueprint" role="tab" aria-selected="${tab === 'blueprint'}">${tr('BLUEPRINT')}</button>
      </div>
    </header>
    <div class="gs-slots-row">
      <div class="lo-slots" role="group" aria-label="${tr('Loadout slots')}">${slotButtons}</div>
      <div class="lo-rename"><input type="text" maxlength="16" data-slot-name value="${esc(slot.name || SLOT_NAMES[active])}" aria-label="${tr('Slot name')}" spellcheck="false"><button type="button" class="mini-btn" data-slot-rename>${tr('RENAME')}</button></div>
    </div>
    <div class="gs-body">
      <section class="card gs-preview-card">
        <div class="gs-preview">
          <div class="stage-slot gs-stage" data-stage="loadout" aria-hidden="true"></div>
          <span class="gs-preview-hint">${tr('Drag to rotate')}</span>
          <div class="gs-preview-meta"><b>${esc(def.name)}</b><span class="dim">· ${esc(tr(def.cls))}</span><em class="r-${equippedSkin.rarity}">${esc(tr(equippedSkin.name))}</em>${equippedSkin.reactive ? `<i class="reactive-tag">${tr('REACTIVE')} ${equippedSkin.reactive.join('/')}</i>` : ''}</div>
        </div>
        <div class="gs-tab-panel">${tab === 'camo' ? camoPanel : bpPanel}</div>
        <div class="gs-cats" role="tablist" aria-label="${tr('Weapon categories')}">${WEAPON_CATS.map((c) => `<button type="button" class="gs-cat ${c.id === cat ? 'on' : ''}" data-cat="${c.id}" role="tab" aria-selected="${c.id === cat}">${tr(c.label)}</button>`).join('')}</div>
        <div class="wlist">${list || `<span class="dim">${tr('No weapons')}</span>`}</div>
        <div class="wlist-sub"><span class="dim">${tr('Equipped')}: ${esc(WEAPONS[lo.primary]?.name || '')} / ${esc(WEAPONS[lo.secondary]?.name || '')}</span></div>
      </section>
      <section class="card gs-attach-card">
        <h3>${tr('Attachments')} <span class="dim">· ${esc(def.name)}</span></h3>
        <div class="slots">${slotsHtml}</div>
      </section>
      <section class="card gs-stats-card">
        <h3>${tr('Performance')}</h3>
        <div class="stats">
          ${bar(st.pellets > 1 ? 'Per pellet' : 'Damage', st.damage[0], base.damage[0], 130, false, () => st.damage.join('→'))}
          ${bar('Falloff', st.range[1], base.range[1], 160, false, () => st.range.map(Math.round).join('–') + 'm')}
          ${bar(burst ? 'Burst rate' : 'Fire rate', burst ? st.burstRpm : st.rpm, burst ? base.burstRpm : base.rpm, 1100, false, (x) => x + ' rpm')}
          ${bar('ADS time', st.ads, base.ads, 0.6, true, (x) => Math.round(x * 1000) + 'ms')}
          ${bar('Recoil control', 2 - st.vRecoilMul, 2 - base.vRecoilMul, 1.4, false, (x) => Math.round(x * 100) + '%')}
          ${bar('Mobility', st.mobility, base.mobility, 1.1, false, (x) => Math.round(x * 100) + '%')}
          ${bar('Magazine', st.mag, base.mag, 100)}
          ${bar(st.tube ? 'Per shell' : 'Tac reload', st.tacReload || st.shellReload, base.tacReload || base.shellReload, 6, true, seconds)}
          ${st.tube ? '' : bar('Empty reload', st.emptyReload, base.emptyReload, 6, true, seconds)}
          ${bar(st.pellets > 1 ? 'Pellet spread' : 'Hip spread', st.hipSpread, base.hipSpread, 7, true, (x) => x.toFixed(1) + '°')}
          ${bar('ADS spread', st.adsSpread, base.adsSpread, st.pellets > 1 ? 7 : 1, true, (x) => x.toFixed(2) + '°')}
        </div>
        <div class="ttk">
          <div class="ttk-label"><span>${tr('Ideal body TTK · 100 HP')} · ${tr(st.modes[0])}${st.pellets > 1 ? tr(' · all pellets') : ''}</span>
            ${st.modes.length > 1 ? `<span>${tr('Also')} ${st.modes.slice(1).map(tr).join(' / ')}</span>` : ''}${st.suppressed ? `<span class="sup">${tr('Suppressed')}</span>` : ''}</div>
          ${ttk}
        </div>
      </section>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Operators
export function operatorsPage(menu) {
  const s = menu.s || {};
  const prof = s.profile || DEFAULT_PROFILE;
  const cur = operatorById(prof.operator);
  const activeId = menu.opPreview && OPERATORS.some((o) => o.id === menu.opPreview) ? menu.opPreview : cur.id;
  return `<div class="sub-page operators-page codm-sub">
    <header class="sub-top">
      <button type="button" class="sub-back" data-act="home" aria-label="${tr('Lobby')}">‹ ${tr('LOBBY')}</button>
      <h2 class="sub-title">${tr('OPERATORS')}</h2>
      <span class="sub-count">${OPERATORS.length} ${tr('KITS')} · ${tr('ACTIVE')}: ${esc(cur.name)}</span>
    </header>
    <div class="sub-body ops-body">
      <div class="ops-stage">
        <div class="stage-slot" data-stage="lobby" aria-hidden="true"></div>
        <div class="ops-stage-meta"><em class="r-${operatorById(activeId).rarity}">${tr(RARITY_META[operatorById(activeId).rarity].name)}</em><b>${esc(operatorById(activeId).name)}</b><span>${esc(tr(operatorById(activeId).role))}</span><small>${esc(tr(operatorById(activeId).desc))}</small></div>
      </div>
      <div class="ops-grid">${OPERATORS.map((op) => {
        const on = op.id === cur.id;
        const rm = RARITY_META[op.rarity];
        return `<button type="button" class="op-card r-${op.rarity} ${on ? 'on' : ''} ${op.id === activeId ? 'previewing' : ''}" data-op-id="${op.id}" style="${swatch(op.swatch)};--rc:${rm.color}" aria-pressed="${on}">
          <span class="op-portrait" aria-hidden="true" style="${swatch(op.swatch)}"><i class="op-fig"></i><i class="op-glow" style="background:${op.accent}"></i></span>
          <span class="op-info"><em style="color:${rm.color}">${tr(rm.name)}</em><b>${esc(op.name)}</b><small>${esc(tr(op.role))}</small></span>
          <span class="${on ? 'op-on' : 'op-pick'}">${on ? tr('ACTIVE') : tr('EQUIP')}</span>
        </button>`;
      }).join('')}</div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Armory
export function armoryPage(menu) {
  const s = menu.s || {};
  const lo = s.loadout || { primary: 'm4' };
  const wpId = WEAPONS[menu.armoryWeapon] ? menu.armoryWeapon : (WEAPONS[lo.primary] ? lo.primary : 'm4');
  menu.armoryWeapon = wpId;
  const def = WEAPONS[wpId];
  const equipped = skinById(s.skins?.[wpId]);
  const list = skinsFor(wpId);
  const st = (sk) => `${swatch(sk.swatch)};--rc:${RARITY_META[sk.rarity].color}`;
  const card = (sk) => `<button type="button" class="skin-card r-${sk.rarity} ${sk.id === equipped.id ? 'on' : ''}" data-skin-id="${sk.id}" style="${st(sk)}" title="${esc(tr(sk.desc))}" aria-pressed="${sk.id === equipped.id}">
      <span class="skin-art sh-${sk.shader}"><i></i><i></i><i></i></span>
      <span class="skin-info"><em>${tr(RARITY_META[sk.rarity].name)}</em><b>${esc(tr(sk.name))}</b><small>${esc(tr(sk.desc))}</small></span>
      <span class="skin-tags">${sk.reactive ? `<span class="skin-reactive" title="${esc((sk.stages || []).join(' → '))}">${tr('REACTIVE')} · ${sk.reactive.join(' / ')} ${tr('KILLS')}</span>` : ''}${sk.animated ? `<span class="skin-anim">${tr('ANIMATED')}</span>` : ''}${sk.modelPath ? `<span class="skin-model">CuiGames</span>` : ''}</span>
      ${sk.id === equipped.id ? `<span class="skin-on">${tr('EQUIPPED')}</span>` : ''}
    </button>`;
  return `<div class="sub-page armory-page codm-sub">
    <header class="sub-top">
      <button type="button" class="sub-back" data-act="home" aria-label="${tr('Lobby')}">‹ ${tr('LOBBY')}</button>
      <h2 class="sub-title">${tr('ARMORY')}</h2>
      <span class="sub-count">${SKINS.length} ${tr('FINISHES')} · ${RARITIES.length} ${tr('RARITIES')}</span>
    </header>
    <div class="arm-body">
      <aside class="arm-weapons" aria-label="${tr('Weapons')}">${Object.values(WEAPONS).map((w) => `<button type="button" class="arm-w ${w.id === wpId ? 'on' : ''}" data-arm-weapon="${w.id}" aria-pressed="${w.id === wpId}"><b>${esc(w.name)}</b><small>${esc(tr(w.cls))}</small></button>`).join('')}</aside>
      <div class="arm-main">
        <div class="arm-head">
          <div class="arm-title"><em>${esc(tr(def.cls))}</em><b>${esc(def.name)}</b><span>${tr('Equipped finish')}: <em class="r-${equipped.rarity}">${esc(tr(equipped.name))}</em></span></div>
          <div class="arm-preview r-${equipped.rarity}" style="${st(equipped)}"><div class="arm-gun sh-${equipped.shader}"><i class="g-barrel"></i><i class="g-body"></i><i class="g-stock"></i><i class="g-mag"></i><i class="g-grip"></i><i class="g-sheen"></i></div></div>
        </div>
        <div class="arm-groups">${RARITIES.map((r) => {
          const meta = RARITY_META[r];
          const items = list.filter((sk) => sk.rarity === r);
          return `<section class="arm-group r-${r}"><h3 style="--rc:${meta.color}"><i></i>${tr(meta.name)}<small>${items.length}</small></h3><div class="arm-grid">${items.map(card).join('')}</div></section>`;
        }).join('')}</div>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- Profile
export function killCardHtml(prof, career, opts = {}) {
  const p = { ...DEFAULT_PROFILE, ...(prof || {}) };
  const c = career || {};
  const L = levelInfo(c.xp || 0);
  const rank = rankForRp(c.rp || 0);
  const card = CARD_BY_ID[p.card] || CALLING_CARDS[0];
  const av = AVATAR_BY_ID[p.avatar] || AVATARS[0];
  return `<div class="kc-card" style="${cardStyle(p.card)};${frameStyle(p.frame)};${avatarStyle(p.avatar)}">
    <div class="kc-motif" aria-hidden="true">${cardMotif(p.card)}</div>
    <div class="kc-shine" aria-hidden="true"></div>
    <div class="kc-head">
      <span class="kc-av" data-kc-av style="${avatarStyle(p.avatar)}"><i>${esc((p.name || 'G').slice(0, 1).toUpperCase())}</i><b style="${frameStyle(p.frame)}"></b></span>
      <span class="kc-id"><b data-kc-name>${esc(p.name)}</b><small>LVL ${L.lvl} · ${esc(tr(rankName(L.lvl)))}</small><em>${esc(tr(card.name))}</em></span>
      <span class="kc-rank" style="--rc:${rank.color}"><i>${esc(tr(rank.name))}</i><small>${ROMAN[rank.division - 1]}</small></span>
    </div>
    <div class="kc-stats"><span><b>${(c.kills || 0).toLocaleString()}</b>${tr('KILLS')}</span><span><b>${((c.kills || 0) / Math.max(1, c.deaths || 0)).toFixed(2)}</b>${tr('K/D')}</span><span><b>${c.wins || 0}</b>${tr('WINS')}</span><span><b>${opts.weapon || ''}</b>${tr('WEAPON')}</span></div>
  </div>`;
}

export function profilePage(menu) {
  const s = menu.s || {};
  const prof = { ...DEFAULT_PROFILE, ...(s.profile || {}) };
  const c = s.career || {};
  const L = levelInfo(c.xp || 0);
  const rank = rankForRp(c.rp || 0);
  const peak = COMPETITIVE_RANKS.find((r) => r.name === c.peakRank) || rank;
  const kd = ((c.kills || 0) / Math.max(1, c.deaths || 0)).toFixed(2);
  const acc = c.shots ? Math.round((c.hits / c.shots) * 100) : 0;
  const counts = {};
  for (const slot of (s.loadoutSlots || [])) counts[slot.primary] = (counts[slot.primary] || 0) + 1;
  const favId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || s.loadout?.primary || 'm4';
  const fav = WEAPONS[favId] || WEAPONS.m4;
  const favSkin = skinById(s.skins?.[favId]);
  const stat = (label, value, hint = '', i = 0) => `<div class="cs" style="--i:${i}"><span>${tr(label)}</span><b>${value}</b>${hint ? `<small>${hint}</small>` : ''}</div>`;
  return `<div class="sub-page profile-page codm-sub">
    <header class="sub-top">
      <button type="button" class="sub-back" data-act="home" aria-label="${tr('Lobby')}">‹ ${tr('LOBBY')}</button>
      <h2 class="sub-title">${tr('PROFILE')}</h2>
      <span class="sub-count">${tr('LVL')} ${L.lvl} · ${esc(tr(rankName(L.lvl)))}</span>
    </header>
    <div class="prof-body">
      <section class="prof-left">
        <div class="card prof-card">
          <h3>${tr('Identity')}</h3>
          <div class="prof-name-row">
            <span class="lb-av" style="${avatarStyle(prof.avatar)};${frameStyle(prof.frame)}"><i>${esc((prof.name || 'G').slice(0, 1).toUpperCase())}</i></span>
            <input type="text" maxlength="16" data-profile-name value="${esc(prof.name)}" aria-label="${tr('Player name')}" spellcheck="false" autocomplete="off">
            <button type="button" class="mini-btn" data-profile-save>${tr('SAVE')}</button>
          </div>
          <div class="prof-killcard">${killCardHtml(prof, c, { weapon: fav.name })}</div>
          <div class="prof-pick">
            <h4>${tr('Calling cards')} <small>${CALLING_CARDS.length}</small></h4>
            <div class="cc-grid">${CALLING_CARDS.map((cd) => `<button type="button" class="cc-pick ${cd.id === prof.card ? 'on' : ''}" data-card="${cd.id}" style="${cardStyle(cd.id)};--rc:${RARITY_META[cd.rarity]?.color || '#ffb347'}" aria-pressed="${cd.id === prof.card}"><i>${cardMotif(cd.id)}</i><span>${esc(tr(cd.name))}</span><em>${tr(RARITY_META[cd.rarity]?.name || cd.rarity)}</em></button>`).join('')}</div>
          </div>
          <div class="prof-pick two">
            <div><h4>${tr('Avatars')}</h4><div class="av-grid">${AVATARS.map((a) => `<button type="button" class="av-pick ${a.id === prof.avatar ? 'on' : ''}" data-avatar="${a.id}" style="${avatarStyle(a.id)}" aria-label="${esc(a.name)}" aria-pressed="${a.id === prof.avatar}"><i>${esc(a.name.slice(0, 1))}</i></button>`).join('')}</div></div>
            <div><h4>${tr('Rank frames')}</h4><div class="fr-grid">${RANK_FRAMES.map((f) => `<button type="button" class="fr-pick ${f.id === prof.frame ? 'on' : ''}" data-frame="${f.id}" style="${frameStyle(f.id)};--rc:${f.accent}" aria-pressed="${f.id === prof.frame}"><i></i><span>${esc(tr(f.name))}</span></button>`).join('')}</div></div>
          </div>
        </div>
      </section>
      <section class="prof-right">
        <div class="card prof-career">
          <h3>${tr('Career')}</h3>
          <div class="career-grid">
            ${stat('Kills', (c.kills || 0).toLocaleString(), '', 0)}
            ${stat('Deaths', (c.deaths || 0).toLocaleString(), '', 1)}
            ${stat('K/D', kd, '', 2)}
            ${stat('Wins', (c.wins || 0).toLocaleString(), '', 3)}
            ${stat('Matches', (c.matches || 0).toLocaleString(), '', 4)}
            ${stat('Headshots', (c.headshots || 0).toLocaleString(), '', 5)}
            ${stat('Accuracy', acc + '%', `${c.hits || 0} / ${c.shots || 0}`, 6)}
            ${stat('Longest Streak', (c.bestStreak || 0).toLocaleString(), '', 7)}
            ${stat('Favorite Gun', esc(fav.name), esc(tr(fav.cls)) + ' · ' + esc(tr(favSkin.name)), 8)}
            ${stat('Current Rank', `<em style="color:${rank.color}">${esc(tr(rank.name))} ${ROMAN[rank.division - 1]}</em>`, `${rank.rp.toLocaleString()} RP`, 9)}
            ${stat('Peak Rank', `<em style="color:${peak.color}">${esc(tr(peak.name))}</em>`, `${(c.rp || 0).toLocaleString()} RP`, 10)}
            ${stat('Total XP', (c.xp || 0).toLocaleString(), `${L.into.toLocaleString()} / ${L.need.toLocaleString()} ${tr('to next level')}`, 11)}
          </div>
          <div class="xpbar big"><i style="transform:scaleX(${L.frac.toFixed(3)})"></i></div>
          <div class="xptxt"><span>${tr('LVL')} ${L.lvl} · ${esc(tr(rankName(L.lvl)))}</span><span class="dim">${L.into.toLocaleString()} / ${L.need.toLocaleString()} ${tr('XP')}</span></div>
        </div>
        <div class="card prof-rankcard">
          <h3>${tr('Competitive ladder')}</h3>
          <div class="rank-ladder">${COMPETITIVE_RANKS.map((r) => `<span class="rl ${r.name === rank.name ? 'on' : ''}" style="--rc:${r.color}">${tr(r.name)}</span>`).join('<i aria-hidden="true">›</i>')}</div>
          <div class="rpbar"><i style="width:${(rank.frac * 100).toFixed(1)}%;background:${rank.color}"></i></div>
        </div>
      </section>
    </div>
  </div>`;
}
