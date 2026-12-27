// Shared constants + helpers for the Call of Forces v2 menu pages.
import { tr } from './i18n.js';

export const LOADOUT_SLOT_COUNT = 5;
export const SLOT_NAMES = ['CUSTOM 1', 'CUSTOM 2', 'CUSTOM 3', 'CUSTOM 4', 'CUSTOM 5'];

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Sidebar navigation. Order and labels are part of the launch QA contract (keys 1–4, 01..04).
export const NAV = [
  { act: 'tdm', label: 'Team Deathmatch', sub: 'Two squads · first to 50', play: true },
  { act: 'control', label: 'Depot Control', sub: 'Hold the courtyard · 45s to win', play: true },
  { act: 'ffa', label: 'Free For All', sub: 'Every operator for themselves', play: true },
  { act: 'range', label: 'Shooting Range', sub: 'Moving targets · ∞ ammo', play: true },
  { act: 'gunsmith', label: 'Gunsmith', sub: 'Loadout & attachments' },
  { act: 'settings', label: 'Settings', sub: 'Mouse · video · audio · bots' },
  { act: 'controls', label: 'Controls', sub: 'Keys & field notes' },
  { act: 'credits', label: 'Credits', sub: 'Assets & licences' },
];
export const MODE_ORDER = ['tdm', 'control', 'ffa', 'range'];
export const MODE_META = {
  tdm: { tag: 'MULTIPLAYER', art: 'tdm', desc: '6v6 team deathmatch' },
  control: { tag: 'RANKED MATCH', art: 'control', desc: 'Depot Control · objective' },
  ffa: { tag: 'FREE FOR ALL', art: 'ffa', desc: 'Every operator for themselves' },
  range: { tag: 'SHOOTING RANGE', art: 'range', desc: 'Solo · moving targets' },
};

export const QUALITY_NAMES = ['Low', 'Medium', 'High', 'Ultra'];
const RANKS = ['RECRUIT', 'PRIVATE', 'SPECIALIST', 'CORPORAL', 'SERGEANT', 'STAFF SGT', 'LIEUTENANT', 'CAPTAIN', 'MAJOR', 'COLONEL', 'COMMANDER'];
export const rankName = (lvl) => RANKS[Math.min(RANKS.length - 1, Math.floor((lvl - 1) / 3))];

// Career levels: each level needs a bit more XP than the last.
export function levelInfo(xp) {
  let lvl = 1, need = 1200, acc = 0;
  while (xp >= acc + need && lvl < 99) { acc += need; lvl++; need = Math.round(need * 1.12); }
  return { lvl, into: xp - acc, need, frac: (xp - acc) / need };
}

export const ROOM_MAPS = [
  { id: 'depot', name: 'Depot Compound', desc: 'Containers, catwalks and the east yard bridge.', tag: 'CQC · BRIDGE' },
  { id: 'east', name: 'East Yard', desc: 'Open ramps and long sightlines across the containers.', tag: 'MID · LONG' },
  { id: 'night', name: 'Night Depot', desc: 'Low light close-quarters around the warehouse.', tag: 'LOW LIGHT' },
];

export const ROOM_SIZES = [2, 3, 4, 5, 6, 7, 8];

export const WEAPON_CATS = [
  { id: 'ar', label: 'AR', classes: ['Assault Rifle', 'Battle Rifle'] },
  { id: 'smg', label: 'SMG', classes: ['SMG', 'Marksman SMG'] },
  { id: 'lmg', label: 'LMG', classes: ['LMG'] },
  { id: 'sniper', label: 'Sniper', classes: ['Sniper Rifle', 'Marksman Rifle'] },
  { id: 'shotgun', label: 'Shotgun', classes: ['Shotgun'] },
  { id: 'pistol', label: 'Pistol', classes: ['Pistol'] },
];

export const ROMAN = ['I', 'II', 'III'];
export const ATTACH_LABELS = { optic: 'Optic', muzzle: 'Muzzle', barrel: 'Barrel', underbarrel: 'Grip', magazine: 'Magazine', laser: 'Laser' };

export function budgetNote(mode) {
  if (mode === 'lean') return tr('Limit output to 1600 × 900 and reduce decorative effects. Keeps gameplay feedback.');
  if (mode === 'full') return tr('Use the selected quality without extra resolution or effect limits.');
  return tr('Adjust output resolution and effects to the quality preset.');
}

export const BLUEPRINTS = [
  { id: 'assault', name: 'Assault', desc: 'Balanced recoil and ADS speed.', skin: 'coyote', picks: { muzzle: 'compensator', underbarrel: 'vgrip', magazine: 'extmag' } },
  { id: 'stealth', name: 'Stealth', desc: 'Suppressed, quiet and mobile.', skin: 'olive', picks: { muzzle: 'suppressor', underbarrel: 'agrip', laser: 'laser' } },
  { id: 'marksman', name: 'Marksman', desc: 'Range and stability first.', skin: 'tiger', picks: { barrel: 'longbarrel', underbarrel: 'bipod', magazine: 'extmag' } },
];
