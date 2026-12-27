import { tr } from './i18n.js';
import { MEDALS, BANNER_MEDALS, medalSvg } from './medals.js';
import { skinById, RARITY_META } from '../game/weapons/SkinDefs.js';
import { triggerHaptic } from '../core/Native.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Stylised weapon-class pictograms for the elimination banner. */
export function weaponSvg(cls, size = 46) {
  const kind = /sniper/i.test(cls || '') ? 'sniper' : /shotgun/i.test(cls || '') ? 'shotgun'
    : /smg|machine pistol/i.test(cls || '') ? 'smg' : /pistol/i.test(cls || '') ? 'pistol'
      : /lmg/i.test(cls || '') ? 'lmg' : 'rifle';
  const body = {
    rifle: '<path d="M3 13h27l3-3h6v5h9v4h-8l-2 3h-9l-2 6h-5l1-6h-4l-3 5H8l3-8H3z"/><path d="M37 17h10v2H37z" opacity=".65"/>',
    smg: '<path d="M5 12h22l4-2h7v5h6v4h-7l-3 4H18l-2 7h-5l1-7H6z"/><path d="M23 22h6v8h-6z" opacity=".7"/>',
    lmg: '<path d="M2 12h26l3-3h6v5h10v4H38l-3 4H20l-2 7h-5l1-8H4z"/><circle cx="24" cy="26" r="4.5"/><path d="M12 18h8v3h-8z" opacity=".7"/>',
    sniper: '<path d="M2 14h38l4-2h6v4h-5l-1 3H16l-2 7h-4l1-7H2z"/><rect x="19" y="8" width="15" height="4" rx="1.5"/><path d="M26 12v2M33 12v2" stroke="currentColor" stroke-width="2"/>',
    shotgun: '<path d="M2 13h40l5-2v4l-5 1H22l-3 5H8l3-6H2z"/><path d="M18 16h8v4h-8z" opacity=".8"/><path d="M12 21l-3 8h5l2-8z"/>',
    pistol: '<path d="M14 10h22v7h-4l-2 5h-7l-1 10h-6l1-11h-5l-2-6h4z"/><path d="M27 17h6v2h-6z" opacity=".7"/>',
  }[kind];
  return `<svg class="wpn-svg ${kind}" width="${size}" height="${Math.round(size * 0.5)}" viewBox="0 0 52 32" fill="currentColor" aria-hidden="true">${body}</svg>`;
}

/**
 * Top-centre animated elimination banner (CODM style): medal icons, weapon pictogram, victim,
 * finish rarity stripe and escalating chime / haptic feedback. Owns a small presentation queue so
 * multi-kills chain cleanly without re-triggering layout.
 */
export class KillBanner {
  constructor(game, root) {
    this.game = game;
    this.el = document.createElement('div');
    this.el.id = 'killBanner';
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    root.appendChild(this.el);
    this.queue = [];
    this.cur = null;
    this.t = 0;
  }

  reset() {
    this.queue.length = 0;
    this.cur = null;
    this.t = 0;
    this.el.className = '';
    this.el.innerHTML = '';
  }

  /** Queue one elimination presentation. */
  push(entry, { silent = false } = {}) {
    if (!entry) return;
    const medals = [...new Set(entry.medals || [])].filter((k) => MEDALS[k] && BANNER_MEDALS.includes(k));
    this.queue.push({ ...entry, medals, silent });
    if (this.queue.length > 4) this.queue.shift();
  }

  _present(e) {
    const skin = skinById(e.skinId || 'factory');
    const rarity = RARITY_META[skin.rarity] || RARITY_META.common;
    const g = this.game;
    const isHigh = e.medals.some((m) => ['quad', 'fury', 'unstoppable', 'nuclear'].includes(m)) || (e.streak || 0) >= 8;
    const tier = e.medals.reduce((m, k) => Math.max(m, MEDALS[k].tier), 0);
    const main = e.medals.find((k) => ['nuclear', 'unstoppable', 'quad', 'triple', 'double', 'fury'].includes(k));
    const tag = main ? tr(MEDALS[main].title) : tr('ENEMY DOWN');
    const card = g.settings?.profile?.card || 'midnight';
    const award = e.victim === 'award';
    const medalHtml = e.medals.map((k, i) => `<span class="kb-medal t${MEDALS[k].tier}" style="--i:${i}">${medalSvg(k, 40)}<em>${esc(tr(MEDALS[k].title))}</em></span>`).join('');
    const wp = `<span class="kb-ico">${e.type === 'melee' ? '<b class="ic knife"></b>' : e.type === 'grenade' ? '<b class="ic frag"></b>' : e.type === 'fall' ? '<b class="ic fall"></b>' : weaponSvg(e.cls)}</span>`;
    const footer = award
      ? `<div class="kb-award"><b>${esc(e.awardTitle || '')}</b><span>${esc(e.awardSub || '')}</span></div>`
      : `<div class="kb-main">${wp}<span class="kb-weapon">${esc(tr(e.weapon || ''))}</span>${e.headshot ? `<span class="kb-hs">${esc(tr('HEADSHOT'))}</span>` : ''}<span class="kb-x" aria-hidden="true">›</span><span class="kb-victim"><i class="sk"></i>${esc(e.victim || '')}</span></div>
         ${e.distance >= 30 ? `<div class="kb-dist">${Math.round(e.distance)} M</div>` : ''}`;
    this.el.className = `on r-${skin.rarity}${isHigh ? ' high' : ''}${award ? ' award' : ''}`;
    this.el.dataset.card = card;
    this.el.innerHTML = `<div class="kb-stripe"></div>
      <div class="kb-top"><span class="kb-tag">${esc(tag)}</span><span class="kb-rarity">${esc(tr(rarity.name))}${skin.id !== 'factory' ? ` · ${esc(skin.name)}` : ''}</span></div>
      ${footer}
      ${medalHtml ? `<div class="kb-medals">${medalHtml}</div>` : ''}
      ${e.streak >= 2 ? `<div class="kb-streak">${tr('STREAK')} <b>×${e.streak}</b></div>` : ''}`;
    // Re-trigger the entry animation.
    this.el.classList.remove('in'); void this.el.offsetWidth; this.el.classList.add('in');
    this.t = award ? 2.0 : (e.medals.length > 1 ? 1.5 : 1.2);

    if (!e.silent) {
      const level = Math.min(5, 1 + tier + Math.min(2, Math.max(0, (e.medals.length - 1))));
      try { g.audio?.killChime?.(level, !!e.headshot); } catch { /* audio optional */ }
      try { triggerHaptic(level >= 4 ? 'heavy' : level >= 2 ? 'medium' : 'light', g.settings); } catch { /* native optional */ }
    }
  }

  update(dt) {
    if (this.cur) {
      this.t -= dt;
      if (this.t <= 0.3 && !this.el.classList.contains('out')) this.el.classList.add('out');
      if (this.t <= 0) {
        this.el.className = '';
        this.el.innerHTML = '';
        this.cur = null;
      }
    }
    if (!this.cur && this.queue.length) {
      this.cur = this.queue.shift();
      this._present(this.cur);
    }
  }
}
