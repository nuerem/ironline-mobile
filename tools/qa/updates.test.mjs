// node --test tools/qa/updates.test.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import {
  UPDATE_API_URL, UPDATE_APK_URL, UPDATE_DISMISS_KEY, UPDATE_RELEASES_URL,
  bakedAppVersion, checkForUpdate, currentAppVersion, fetchLatestRelease,
  parseBuildNumber, parseRelease, releaseBuildNumber, updateAvailable,
} from '../../src/core/Updates.js';

globalThis.window = {};
const hooks = registerHooks({ load: (url, ctx, next) => url.endsWith('.css')
  ? { source: '', format: 'module', shortCircuit: true } : next(url, ctx) });
const { Menu, DEFAULT_SETTINGS } = await import('../../src/ui/Menu.js');
const { nativeBridge } = await import('../../src/core/Native.js');
hooks.deregister();

const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
const APK_URL = 'https://github.com/nuerem/ironline-mobile/releases/download/v1.0.42/CallOfForces-Mobile.apk';
const RELEASE_URL = 'https://github.com/nuerem/ironline-mobile/releases/tag/v1.0.42';
const API_RELEASE = {
  tag_name: 'v1.0.42',
  name: 'Call of Forces 1.0.42',
  draft: false,
  prerelease: false,
  body: 'Signed release APK.\nBuild: 42',
  html_url: RELEASE_URL,
  published_at: '2026-12-27T06:00:00Z',
  assets: [
    { name: 'CallOfForces-Mobile.apk.sha256', browser_download_url: `${APK_URL}.sha256` },
    { name: 'CallOfForces-Mobile.apk', browser_download_url: APK_URL },
  ],
};

function menuFor(update) {
  return Object.assign(Object.create(Menu.prototype), {
    s: structuredClone(DEFAULT_SETTINGS),
    game: { input: { touchMode: false }, mode: {}, renderer: {} },
    paused: false,
    lobbyMode: 'tdm',
    update: {
      current: { version: '1.0.41', build: 41 }, latest: null, available: null,
      checking: false, checked: false, failed: false, dismissed: 0,
      ...update,
    },
  });
}

test('release build numbers and tags parse from the Android release convention', () => {
  for (const [tag, expected] of [
    ['v1.0.42', 42], ['1.0.42', 42], ['v1.0.42-rc1', 42], ['build-7', 7], ['v9', 9],
  ]) assert.equal(parseBuildNumber(tag), expected, String(tag));
  assert.equal(parseBuildNumber('v1.0.0'), 0);
  for (const invalid of ['', null, undefined, 'nightly', 'v1.0.x']) {
    assert.ok(Number.isNaN(parseBuildNumber(invalid)), String(invalid));
  }
  assert.equal(releaseBuildNumber({ tag_name: 'nightly', body: 'Notes\nVersionCode: 12' }), 12);
  assert.equal(releaseBuildNumber({ tag_name: 'v2.0.0', body: '## Call of Forces 2.0.0\n\nAndroid build 42 · commit abc123' }), 42);
  assert.equal(releaseBuildNumber({ tag_name: 'v1.0.5', body: 'Build: 99' }), 5);
  assert.ok(Number.isNaN(releaseBuildNumber({ tag_name: 'nightly', body: 'No marker' })));
});

test('GitHub release payloads select the signed APK and stay on trusted URLs', () => {
  const release = parseRelease(API_RELEASE);
  assert.equal(release.tag, 'v1.0.42');
  assert.equal(release.build, 42);
  assert.equal(release.versionName, '1.0.42');
  assert.equal(release.title, 'Call of Forces 1.0.42');
  assert.equal(release.apkUrl, APK_URL);
  assert.equal(release.apkName, 'CallOfForces-Mobile.apk');
  const workflowRelease = parseRelease({
    ...API_RELEASE,
    tag_name: 'v2.0.0',
    body: '## Call of Forces 2.0.0\n\nAndroid build 42 · commit abc123',
  });
  assert.equal(workflowRelease.build, 42);
  assert.equal(updateAvailable(41, workflowRelease), workflowRelease);
  assert.equal(release.releaseUrl, RELEASE_URL);
  assert.equal(release.notes, 'Signed release APK.\nBuild: 42');

  assert.equal(parseRelease({ ...API_RELEASE, draft: true }), null);
  assert.equal(parseRelease({ ...API_RELEASE, tag_name: '' }), null);
  assert.equal(parseRelease({ ...API_RELEASE, tag_name: 'nightly', body: '' }), null);
  assert.equal(parseRelease(null), null);
  assert.equal(parseRelease({ ...API_RELEASE, assets: [] }).apkUrl, UPDATE_APK_URL);
  const unsafe = parseRelease({
    ...API_RELEASE,
    html_url: 'javascript:alert(1)',
    assets: [{ name: 'CallOfForces-Mobile.apk', browser_download_url: 'http://example.test/app.apk' }],
  });
  assert.equal(unsafe.releaseUrl, UPDATE_RELEASES_URL);
  assert.equal(unsafe.apkUrl, UPDATE_APK_URL);
});

test('only a release build newer than the installed build reports an update', () => {
  const release = parseRelease(API_RELEASE);
  assert.equal(updateAvailable(41, release), release);
  assert.equal(updateAvailable(42, release), null);
  assert.equal(updateAvailable(43, release), null);
  for (const invalid of [0, -1, NaN, 'dev', null, undefined]) {
    assert.equal(updateAvailable(invalid, release), null, String(invalid));
  }
  assert.equal(updateAvailable(1, null), null);
  const minimal = { build: 2 };
  assert.equal(updateAvailable(1, minimal), minimal);
});

test('release lookup uses the latest GitHub release endpoint and reports failures quietly', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push([url, options]);
    return { ok: true, status: 200, json: async () => API_RELEASE };
  };
  const result = await checkForUpdate({ currentBuild: 41, fetchImpl });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], UPDATE_API_URL);
  assert.equal(calls[0][1].headers.Accept, 'application/vnd.github+json');
  assert.equal(calls[0][1].cache, 'no-store');
  assert.ok(calls[0][1].signal instanceof AbortSignal);
  assert.equal(result.release.build, 42);
  assert.equal(result.update, result.release);

  const current = await checkForUpdate({ currentBuild: 42, fetchImpl });
  assert.equal(current.update, null);
  await assert.rejects(() => fetchLatestRelease({ fetchImpl: async () => ({ ok: false, status: 403 }) }),
    /Release lookup failed \(403\)/);
  await assert.rejects(() => fetchLatestRelease({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ tag_name: 'nightly' }) }) }),
    /no usable Android build/);
  await assert.rejects(() => fetchLatestRelease({
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('request aborted')), { once: true });
    }),
  }), /request aborted/);
});

test('native app info wins over baked version values and falls back safely', async () => {
  const baked = bakedAppVersion();
  assert.equal(typeof baked.version, 'string');
  assert.ok(baked.version.length > 0);
  assert.equal(baked.build, 0);
  assert.deepEqual(await currentAppVersion({ appInfo: async () => ({ version: '1.2.42', build: '42' }) }),
    { version: '1.2.42', build: 42, native: true });
  assert.deepEqual(await currentAppVersion({ appInfo: async () => ({ version: '1.2.42', build: 'bad' }) }),
    { version: '1.2.42', build: 0, native: true });
  assert.deepEqual(await currentAppVersion({ appInfo: async () => { throw new Error('offline'); } }),
    { ...baked, native: false });
  assert.deepEqual(await currentAppVersion(null), { ...baked, native: false });
});

test('the menu checks GitHub Releases, updates its state and shows a newer build', async () => {
  const originalAppInfo = nativeBridge.appInfo;
  const originalFetch = globalThis.fetch;
  try {
    nativeBridge.appInfo = async () => ({ version: '1.0.41', build: '41' });
    let fetchCalls = 0;
    globalThis.fetch = async (url) => {
      fetchCalls++;
      assert.equal(url, UPDATE_API_URL);
      return { ok: true, status: 200, json: async () => API_RELEASE };
    };
    const menu = menuFor({ dismissed: 0 });
    menu.el = { classList: { contains: () => false } };
    const result = await menu.checkForUpdate({ manual: true });
    assert.equal(fetchCalls, 1);
    assert.equal(result.release.build, 42);
    assert.equal(menu.update.current.build, 41);
    assert.equal(menu.update.latest.build, 42);
    assert.equal(menu.update.available.build, 42);
    assert.equal(menu.update.checked, true);
    assert.equal(menu.update.checking, false);
    assert.equal(menu.update.failed, false);
    assert.match(menu.homeHtml(), /class="update-banner" data-update-banner/);

    // With no installed release build, launch-time checks stay quiet and make no request.
    nativeBridge.appInfo = async () => ({ version: '1.0.0', build: '0' });
    fetchCalls = 0;
    const dev = menuFor({});
    dev.el = { classList: { contains: () => false } };
    assert.equal(await dev.checkForUpdate(), null);
    assert.equal(fetchCalls, 0);
    assert.equal(dev.update.checked, false);

    // A failed manual check reports the error without leaving the button stuck.
    fetchCalls = 0;
    globalThis.fetch = async () => { fetchCalls++; throw new Error('offline'); };
    nativeBridge.appInfo = async () => ({ version: '1.0.41', build: '41' });
    const offline = menuFor({});
    offline.el = { classList: { contains: () => false } };
    assert.equal(await offline.checkForUpdate({ manual: true }), null);
    assert.equal(fetchCalls, 1);
    assert.equal(offline.update.failed, true);
    assert.equal(offline.update.checking, false);
    assert.match(offline.settingsHtml(), /Could not reach the release server\. Try again\./);
  } finally {
    nativeBridge.appInfo = originalAppInfo;
    globalThis.fetch = originalFetch;
  }
});

test('lobby shows the signed APK update notice and Settings exposes update checks', () => {
  const release = parseRelease(API_RELEASE);
  const menu = menuFor({
    current: { version: '1.0.41', build: 41 }, latest: release, available: release,
    checked: true,
  });
  const home = menu.homeHtml();
  assert.match(home, /class="update-banner" data-update-banner/);
  assert.match(home, /UPDATE AVAILABLE · v1\.0\.42/);
  assert.match(home, /Signed APK ready to install over your current version\./);
  assert.match(home, new RegExp(`href="${APK_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  assert.match(home, /target="_blank" rel="noopener noreferrer"/);
  assert.match(home, /data-update-dismiss/);
  assert.doesNotMatch(home, CJK);

  const settings = menu.settingsHtml();
  assert.match(settings, /<h3>Updates<\/h3>/);
  assert.match(settings, /data-update-installed>v1\.0\.41 · build 41</);
  assert.match(settings, /data-update-latest>v1\.0\.42 · build 42</);
  assert.match(settings, /data-update-check/);
  assert.match(settings, /Check for updates/);
  assert.match(settings, /data-update-settings-download/);
  assert.match(settings, /Download APK/);
  assert.match(settings, /data-update-status[^>]*>Update available · v1\.0\.42</);
  assert.doesNotMatch(settings, CJK);

  // No notice when up to date, while a newer release is ignored only after being dismissed.
  menu.update.latest = release;
  menu.update.available = null;
  menu.update.checked = true;
  assert.doesNotMatch(menu.homeHtml(), /class="update-banner"/);
  assert.match(menu.settingsHtml(), /You are running the latest version\./);
  menu.update.available = release;
  menu.update.dismissed = 42;
  assert.doesNotMatch(menu.homeHtml(), /class="update-banner"/);

  // Dismissing persists the build number for later launches.
  const stored = new Map();
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => { stored.set(key, String(value)); },
  };
  const dismissMenu = menuFor({ latest: release, available: release, checked: true });
  dismissMenu.el = { classList: { contains: () => false } };
  dismissMenu.dismissUpdate();
  assert.equal(stored.get(UPDATE_DISMISS_KEY), '42');
  assert.equal(dismissMenu.update.dismissed, 42);
  assert.doesNotMatch(dismissMenu.homeHtml(), /class="update-banner"/);

  // Error and checking states are plain English status text.
  const failed = menuFor({ checked: true, failed: true });
  assert.match(failed.settingsHtml(), /Could not reach the release server\. Try again\./);
  assert.match(menuFor({ checking: true }).settingsHtml(), /data-update-check disabled>Checking\.\.\.</);
});
