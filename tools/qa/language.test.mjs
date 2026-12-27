// node --test tools/qa/language.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as i18n from '../../src/ui/i18n.js';
import { initLanguage, tr } from '../../src/ui/i18n.js';

globalThis.window = {};
const hooks = registerHooks({ load: (url, ctx, next) => url.endsWith('.css')
  ? { source: '', format: 'module', shortCircuit: true } : next(url, ctx) });
const { Menu, DEFAULT_SETTINGS } = await import('../../src/ui/Menu.js');
const { HUD, MEDALS } = await import('../../src/ui/HUD.js');
const { DepotMap } = await import('../../src/ui/DepotMap.js');
const { BENCH_STEPS } = await import('../../src/render/Benchmark.js');
hooks.deregister();

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;

function textFiles(relative) {
  const files = [];
  const walk = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = join(path, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(?:js|mjs|css|html|svg|md|json)$/.test(entry.name)) files.push(full);
    }
  };
  walk(join(ROOT, relative));
  return files;
}

function fixture() {
  const storage = new Map();
  const writes = [];
  globalThis.localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, val) => { writes.push(key); storage.set(key, val); },
  };
  const elements = new Map();
  function node() {
    return Object.assign(new EventTarget(), {
      classList: { add() {}, remove() {}, toggle() {}, contains: () => true },
      setAttribute(name, value) { (this.attributes ??= {})[name] = String(value); }, focus() {}, style: {}, dataset: {}, querySelectorAll: () => [],
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, node());
        return elements.get(selector);
      },
    });
  }
  const template = { content: { firstChild: node() } };
  globalThis.document = Object.assign(new EventTarget(), {
    documentElement: {}, body: { appendChild() {} },
    createElement: tag => tag === 'template' ? template : node(),
  });
  initLanguage();
  const player = { team: 0, name: 'You', stats: { kills: 2, deaths: 1, assists: 0, score: 200 } };
  const game = { settings: structuredClone(DEFAULT_SETTINGS), renderer: {}, player,
    mode: { name: 'TEAM DEATHMATCH', teams: true, score: [50, 41] },
    hud: { show() {}, scoreboard() {}, refreshLanguage() {} },
    matchStats: { shots: 4, hits: 2, medals: { double: 1 }, headshots: 0, bestStreak: 2 },
    actors: [player, { ...player, team: 1, name: 'West & East' }],
  };
  return { game, storage, writes, template };
}

test('Call of Forces boots English-only with no language toggle or stored language', () => {
  const { storage, writes } = fixture();
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(document.title, 'Call of Forces — Tactical FPS');
  assert.equal(tr('Team Deathmatch'), 'Team Deathmatch');
  assert.equal(tr('Depot Control'), 'Depot Control');
  assert.equal(tr('constructor'), 'constructor');
  assert.equal(tr(''), '');
  assert.equal(tr(undefined), undefined);
  assert.deepEqual(Object.keys(i18n).sort(), ['initLanguage', 'tr']);
  assert.equal(i18n.toggleLanguage, undefined);
  assert.equal(i18n.zh, undefined);
  assert.equal(storage.size, 0, 'booting must not save a language preference');
  assert.deepEqual(writes, []);
  // Blocked storage and a missing document must not break the English boot.
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  initLanguage();
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(document.title, 'Call of Forces — Tactical FPS');
  const doc = globalThis.document;
  delete globalThis.document;
  assert.doesNotThrow(() => initLanguage());
  globalThis.document = doc;
});

test('English lobby and sidebar keep launch IDs, mode cards, keys and settings', t => {
  const { game, template } = fixture();
  t.mock.method(Menu.prototype, 'bindPage', () => {});
  const menu = new Menu(game);
  menu.open(false);
  const sidebar = template.innerHTML;
  for (const [id, label] of Object.entries({
    tdm: 'Team Deathmatch', control: 'Depot Control', ffa: 'Free For All', range: 'Shooting Range',
    gunsmith: 'Gunsmith', settings: 'Settings', controls: 'Controls', credits: 'Credits',
  })) {
    assert.ok(sidebar.includes('data-act="' + id + '"') && sidebar.includes(label), id);
  }
  assert.ok(sidebar.includes('>01<') && sidebar.includes('>04<'));
  assert.ok(!sidebar.includes('data-act="language"'), 'language toggle removed');
  assert.match(sidebar, /CALL OF FORCES/);
  assert.doesNotMatch(sidebar, CJK);

  const home = menu.main.innerHTML;
  assert.match(home, /class="lobby-start" data-act="start"/);
  assert.match(home, />START</);
  assert.match(home, /class="hero-title">CALL OF FORCES</);
  const cards = [...home.matchAll(/class="mode-card ([a-z]+)( sel)?\s*" data-mode="([a-z]+)"/g)];
  assert.deepEqual(cards.map(m => [m[3], !!m[2]]), [
    ['tdm', true], ['control', false], ['ffa', false], ['range', false],
  ]);
  assert.match(home, /class="start-mode">Team Deathmatch</);
  assert.match(home, /M4A1/);
  assert.match(home, /Call of Forces Depot/);
  assert.doesNotMatch(home, CJK);
  assert.match(menu.el.querySelector('#lobbyProfile').innerHTML, /LVL/);
  assert.match(menu.el.querySelector('#lobbyProfile').innerHTML, /RECRUIT/);
  assert.match(menu.el.querySelector('#menuProfile').innerHTML, /LVL/);

  // Mode cards drive lobbyMode and the START action.
  menu.lobbyMode = 'control';
  menu.renderPage();
  assert.match(menu.main.innerHTML, /class="mode-card control sel" data-mode="control" aria-pressed="true"/);
  assert.match(menu.main.innerHTML, /class="start-mode">Depot Control</);
  const played = [];
  t.mock.method(menu, 'play', (act) => { played.push(act); return Promise.resolve(); });
  menu.action('start');
  menu.lobbyMode = 'unknown';
  menu.action('start');
  menu.action('ffa');
  assert.deepEqual(played, ['control', 'tdm', 'ffa']);

  assert.match(menu.controlsHtml(), /<kbd>W<\/kbd><kbd>A<\/kbd><kbd>S<\/kbd><kbd>D<\/kbd>/);
  assert.match(menu.controlsHtml(), /Field notes/);
  assert.match(menu.gunsmithHtml(), /EQUIPPED/);
  assert.match(menu.gunsmithHtml(), /Primary/);
  menu.open(true, 'settings');
  assert.match(menu.main.innerHTML, /aria-label="Sensitivity"/);
  assert.match(menu.main.innerHTML, /Auto.*Low.*Medium.*High.*Ultra/);
  assert.match(menu.main.innerHTML, /data-seg="touchLayout"/);
  assert.match(menu.main.innerHTML, /data-touch-edit/);
  assert.match(menu.main.innerHTML, /data-touch-edit-status/);
  assert.match(menu.main.innerHTML, /data-touch-reset/);
  assert.doesNotMatch(menu.main.innerHTML, CJK);
  const before = menu.main.innerHTML;
  menu.action('language');
  assert.equal(menu.page, 'settings');
  assert.ok(menu.paused);
  assert.equal(menu.main.innerHTML, before);
  assert.deepEqual(game.settings, DEFAULT_SETTINGS);
});

test('results screen keeps English copy and cannot re-award XP', t => {
  const { game, writes } = fixture();
  t.mock.method(Menu.prototype, 'bindPage', () => {});
  t.mock.method(globalThis, 'setTimeout', () => {});
  const menu = new Menu(game);
  menu.showEnd('VICTORY');
  const html = menu.main.innerHTML;
  assert.match(html, /<div class="rtxt">VICTORY<\/div>/);
  assert.match(html, /DOUBLE KILL/);
  assert.match(html, /West &amp; East/);
  assert.match(html, /\+700 XP/);
  assert.match(html, /TEAM DEATHMATCH/);
  assert.doesNotMatch(html, CJK);
  for (const act of ['language', 'locale', 'zh']) menu.action(act);
  assert.equal(menu.page, 'end');
  assert.equal(menu.main.innerHTML, html);
  assert.deepEqual(game.settings.career, { matches: 1, wins: 1, kills: 2, deaths: 1, xp: 700, headshots: 0, shots: 4, hits: 2, bestStreak: 2, rp: 0, peakRank: 'Rookie' });
  assert.deepEqual(writes, ['ironline.settings'], 'only the settings key is ever saved');
});

test('HUD banners, medals, benchmark steps and the single route sheet stay English', () => {
  fixture();
  const hud = Object.assign(Object.create(HUD.prototype), { el: { banner: {} } });
  hud.banner('DEPOT CONTROL');
  assert.match(hud.el.banner.innerHTML, /DEPOT CONTROL/);
  assert.doesNotMatch(hud.el.banner.innerHTML, CJK);
  for (const { title } of Object.values(MEDALS)) assert.equal(tr(title), title);
  for (const { name } of BENCH_STEPS) assert.equal(tr(name), name);
  const map = new DepotMap(document.body);
  map.mount();
  assert.match(map.root.innerHTML, /depot-routes\.svg/);
  assert.doesNotMatch(map.root.innerHTML, /zh-CN/);
  assert.equal(map.root.attributes['aria-label'], 'Call of Forces Depot route map');
  assert.match(map.root.innerHTML, /Call of Forces Depot/);
  assert.match(map.root.innerHTML, /Office upper floor/);
  assert.doesNotMatch(map.root.innerHTML, CJK);
  assert.equal(existsSync(new URL('../../docs/depot-routes.svg', import.meta.url)), true);
  assert.equal(existsSync(new URL('../../docs/depot-routes.zh-CN.svg', import.meta.url)), false);
});

test('shipped UI, metadata and docs contain no Chinese copy or locale branch', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Call of Forces — Tactical FPS<\/title>/);
  assert.match(html, /<meta name="application-name" content="Call of Forces"/);
  assert.match(html, /CALL OF FORCES/);
  const files = [join(ROOT, 'index.html'), join(ROOT, 'README.md'), ...textFiles('src'), ...textFiles('docs')];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, CJK, file);
    assert.doesNotMatch(text, /ironline\.language|lang="zh-CN"|toggleLanguage/, file);
  }
});
