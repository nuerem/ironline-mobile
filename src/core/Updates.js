// In-app update lookup for Call of Forces releases.
// Pure parsing/comparison helpers stay testable without a network or native shell.

export const UPDATE_OWNER = 'nuerem';
export const UPDATE_REPO = 'ironline-mobile';
export const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`;
export const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`;
export const UPDATE_APK_NAME = 'CallOfForces-v2.0.0.apk';
export const UPDATE_APK_URL = `${UPDATE_RELEASES_URL}/download/${UPDATE_APK_NAME}`;
export const UPDATE_DISMISS_KEY = 'ironline.updateDismissed';

function httpsUrl(value, fallback) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' ? url.href : fallback;
  } catch { return fallback; }
}

/** Build code from the release tag (v1.0.6, build-6, plain number) or the release notes build marker. */
export function parseBuildNumber(tag) {
  const text = String(tag ?? '').trim();
  if (!text) return NaN;
  const plain = text.replace(/^v/i, '').trim();
  const whole = /^(?:build[-_. ]?)?(\d+)$/i.exec(plain);
  if (whole) return Number(whole[1]);
  const last = plain.split(/[+\-]/)[0].split('.').pop();
  return /^\d+$/.test(last) ? Number(last) : NaN;
}

export function releaseBuildNumber(release) {
  const fromTag = parseBuildNumber(release?.tag_name);
  if (Number.isFinite(fromTag) && fromTag > 0) return fromTag;
  const marker = /(?:^|\n)\s*(?:android\s+)?(?:build(?:\s*code)?|versionCode)\s*[:#=-]?\s*(\d+)\b/i.exec(String(release?.body || ''));
  return marker ? Number(marker[1]) : NaN;
}

/** Normalize a GitHub releases/latest payload into the fields the menu needs. */
export function parseRelease(data) {
  if (!data || typeof data !== 'object' || data.draft === true) return null;
  const tag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
  if (!tag) return null;
  const build = releaseBuildNumber(data);
  if (!Number.isFinite(build) || build <= 0) return null;
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const apkAssets = assets.filter((asset) =>
    asset && typeof asset.browser_download_url === 'string' &&
    /\.apk(?:$|[?#])/i.test(String(asset.name || asset.browser_download_url)));
  const apk = apkAssets.find((asset) => /callofforces/i.test(String(asset.name || ''))) || apkAssets[0];
  return {
    tag,
    build,
    versionName: tag.replace(/^v/i, ''),
    title: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : `Call of Forces ${tag}`,
    notes: typeof data.body === 'string' ? data.body.trim() : '',
    releaseUrl: httpsUrl(data.html_url, UPDATE_RELEASES_URL),
    apkUrl: httpsUrl(apk?.browser_download_url, UPDATE_APK_URL),
    apkName: typeof apk?.name === 'string' && apk.name ? apk.name : UPDATE_APK_NAME,
    publishedAt: typeof data.published_at === 'string' ? data.published_at : '',
  };
}

/** Return the release when its build code is newer than the installed build. */
export function updateAvailable(currentBuild, release) {
  const current = Number(currentBuild);
  const latest = Number(release?.build);
  if (!Number.isFinite(current) || current <= 0) return null;
  if (!Number.isFinite(latest) || latest <= current) return null;
  return release;
}

export async function fetchLatestRelease({ fetchImpl, signal, timeoutMs = 8000 } = {}) {
  const request = fetchImpl || globalThis.fetch?.bind(globalThis);
  if (typeof request !== 'function') throw new Error('Network unavailable');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal) {
    if (signal.aborted) abort();
    else signal.addEventListener?.('abort', abort, { once: true });
  }
  const timer = setTimeout(abort, Math.max(1, timeoutMs));
  try {
    const response = await request(UPDATE_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response || response.ok !== true) {
      const status = response?.status ? ` (${response.status})` : '';
      throw new Error(`Release lookup failed${status}`);
    }
    const release = parseRelease(await response.json());
    if (!release) throw new Error('Latest release has no usable Android build');
    return release;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', abort);
  }
}

export async function checkForUpdate({ currentBuild, fetchImpl, signal, timeoutMs } = {}) {
  const release = await fetchLatestRelease({ fetchImpl, signal, timeoutMs });
  return { current: Number(currentBuild) || 0, release, update: updateAvailable(currentBuild, release) };
}

/** Version values baked into production bundles by Vite (see vite.config.js). */
export function bakedAppVersion() {
  let version = '2.0.0';
  let build = 0;
  try {
    if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__) version = __APP_VERSION__;
  } catch { /* development build without Vite defines */ }
  try {
    if (typeof __APP_BUILD__ !== 'undefined') {
      const value = Number(__APP_BUILD__);
      if (Number.isFinite(value) && value > 0) build = Math.floor(value);
    }
  } catch { /* development build without Vite defines */ }
  return { version, build };
}

/** Prefer the native Android versionName/versionCode; fall back to the baked bundle values. */
export async function currentAppVersion(native) {
  const baked = bakedAppVersion();
  let info = null;
  try { info = await native?.appInfo?.(); } catch { info = null; }
  const nativeBuild = info && info.build !== undefined && info.build !== null && info.build !== ''
    ? Number(info.build) : NaN;
  const version = info && typeof info.version === 'string' && info.version ? info.version : baked.version;
  return {
    version,
    build: Number.isFinite(nativeBuild) && nativeBuild > 0 ? Math.floor(nativeBuild) : baked.build,
    native: !!info,
  };
}
