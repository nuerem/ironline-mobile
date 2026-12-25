import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { initLanguage, toggleLanguage, tr, zh } from '../../src/ui/i18n.js';

globalThis.window = {};
const hooks = registerHooks({ load: (url, ctx, next) => url.endsWith('.css')
  ? { source: '', format: 'module', shortCircuit: true } : next(url, ctx) });
const { Menu, DEFAULT_SETTINGS } = await import('../../src/ui/Menu.js');
const { HUD, MEDALS } = await import('../../src/ui/HUD.js');
const { DepotMap } = await import('../../src/ui/DepotMap.js');
const { BENCH_STEPS } = await import('../../src/render/Benchmark.js');
hooks.deregister();

function fixture() {
  const storage = new Map();
  globalThis.localStorage = { getItem: key => storage.get(key), setItem: (key, val) => storage.set(key, val) };
  const elements = new Map();
  function node() {
    return Object.assign(new EventTarget(), {
      classList: { add() {}, remove() {}, toggle() {}, contains: () => true },
      setAttribute() {}, focus() {}, style: {}, dataset: {}, querySelectorAll: () => [],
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
  return { game, storage, template };
}

test('Simplified Chinese is the default and only the language preference changes on toggle', () => {
  const { storage } = fixture();
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.equal(tr('Team Deathmatch'), '团队死斗');
  assert.equal(tr('constructor'), 'constructor');
  toggleLanguage();
  assert.equal(document.documentElement.lang, 'en');
  assert.deepEqual([...storage], [['ironline.language', 'en']]);
  initLanguage();
  assert.equal(tr('Team Deathmatch'), 'Team Deathmatch');
  storage.set('ironline.language', 'unknown');
  initLanguage();
  assert.ok(zh);
  globalThis.localStorage = { getItem() { throw Error(); }, setItem() { throw Error(); } };
  initLanguage();
  toggleLanguage();
  assert.equal(zh, false);
});

test('Chinese menu retains launch IDs, keys, settings and current page across language changes', t => {
  const { game, template } = fixture();
  t.mock.method(Menu.prototype, 'bindPage', () => {});
  const menu = new Menu(game);
  menu.open(false);
  const sidebar = template.innerHTML;
  for (const [id, label] of Object.entries({ tdm: '团队死斗', control: '仓库争夺', ffa: '个人混战', range: '训练靶场' })) {
    assert.ok(sidebar.includes('data-act="' + id + '"') && sidebar.includes(label));
  }
  assert.ok(sidebar.includes('English') && sidebar.includes('>01<'));
  assert.match(menu.main.innerHTML, /当前装备.*主武器/);
  assert.match(menu.controlsHtml(), /<kbd>W<\/kbd><kbd>A<\/kbd><kbd>S<\/kbd><kbd>D<\/kbd>/);
  assert.match(menu.gunsmithHtml(), /已装备/);
  menu.open(true, 'settings');
  assert.match(menu.main.innerHTML, /aria-label="鼠标灵敏度"/);
  assert.match(menu.main.innerHTML, /自动.*低.*中.*高.*极高/);
  menu.action('language');
  assert.equal(menu.page, 'settings');
  assert.ok(menu.paused);
  assert.match(menu.el.querySelector('.side').innerHTML, /简体中文/);
  assert.match(menu.main.innerHTML, /aria-label="Sensitivity"/);
  assert.deepEqual(game.settings, DEFAULT_SETTINGS);
});

test('switching languages on the results screen does not grant XP twice', t => {
  const { game } = fixture();
  t.mock.method(Menu.prototype, 'bindPage', () => {});
  t.mock.method(globalThis, 'setTimeout', () => {});
  const menu = new Menu(game);
  menu.showEnd('VICTORY');
  assert.match(menu.main.innerHTML, /胜利/);
  assert.match(menu.main.innerHTML, /双杀/);
  assert.match(menu.main.innerHTML, /West &amp; East/);
  menu.action('language');
  assert.match(menu.main.innerHTML, /VICTORY/);
  menu.action('language');
  assert.deepEqual(game.settings.career, { matches: 1, wins: 1, kills: 2, deaths: 1, xp: 700 });
});

test('HUD banners, medals, route sheets and benchmark steps follow the selected locale', () => {
  fixture();
  const hud = Object.assign(Object.create(HUD.prototype), { el: { banner: {} } });
  hud.banner('DEPOT CONTROL');
  assert.match(hud.el.banner.innerHTML, /仓库争夺/);
  for (const { title } of Object.values(MEDALS)) assert.notEqual(tr(title), title);
  for (const { name } of BENCH_STEPS) assert.notEqual(tr(name), name);
  const map = new DepotMap(document.body);
  map.mount();
  assert.match(map.root.innerHTML, /depot-routes\.zh-CN\.svg/);
  assert.match(map.root.innerHTML, /办公楼二层/);
  toggleLanguage();
  map.mount();
  assert.match(map.root.innerHTML, /depot-routes\.svg/);
  assert.match(map.root.innerHTML, /Office upper floor/);
});
