// Capacitor and touch-device bridge. No native plugin is imported statically:
// desktop browsers and the Node test harness keep a safe no-op fallback.

function ua() {
  try { return String(globalThis.navigator?.userAgent || ''); } catch { return ''; }
}

export function isNativePlatform() {
  try {
    const cap = globalThis.window?.Capacitor;
    if (!cap) return false;
    if (typeof cap.isNativePlatform === 'function') return !!cap.isNativePlatform();
    if (typeof cap.getPlatform === 'function') {
      const platform = cap.getPlatform();
      return platform === 'android' || platform === 'ios';
    }
    return !!cap.platform && cap.platform !== 'web';
  } catch { return false; }
}

export function hasCoarsePointer() {
  try {
    const mm = globalThis.matchMedia ?? globalThis.window?.matchMedia;
    return typeof mm === 'function' && mm.call(globalThis.window ?? globalThis, '(pointer: coarse)').matches === true;
  } catch { return false; }
}

/** True on Android/iOS touch devices or inside the Capacitor native shell. */
export function isTouchDevice() {
  try {
    if (isNativePlatform()) return true;
    const agent = ua();
    if (/android|iphone|ipad|ipod/i.test(agent)) return true;
    if (hasCoarsePointer()) return true;
    const maxTouch = Number(globalThis.navigator?.maxTouchPoints) || 0;
    return maxTouch > 0 && /mobile|tablet/i.test(agent);
  } catch { return false; }
}

export function prefersReducedMotion() {
  try { return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  catch { return false; }
}

/** Auto on touch devices, forced by true, disabled by false. */
export function touchControlsEnabled(settings) {
  if (settings?.touchControls === false) return false;
  if (settings?.touchControls === true) return true;
  return isTouchDevice();
}

const HAPTIC_KINDS = {
  light: 'impact-light', shot: 'impact-light', hit: 'impact-light', reload: 'selection',
  medium: 'impact-medium', heavy: 'impact-heavy', damage: 'impact-heavy', grenade: 'impact-heavy',
  kill: 'success', warning: 'warning', success: 'success',
};

export class NativeBridge {
  constructor() {
    this.ready = false;
    this.native = false;
    this._listeners = { pause: new Set(), resume: new Set() };
    this._active = true;
    this._lastHaptic = new Map();
    this._initPromise = null;
    this.plugins = {};
  }

  onPause(fn) { if (typeof fn === 'function') this._listeners.pause.add(fn); return () => this._listeners.pause.delete(fn); }
  onResume(fn) { if (typeof fn === 'function') this._listeners.resume.add(fn); return () => this._listeners.resume.delete(fn); }

  /** Native package versionName/versionCode from @capacitor/app, or null on the web. */
  async appInfo() {
    if (!this.native) return null;
    try { return await this.plugins.app?.App?.getInfo?.() ?? null; }
    catch { return null; }
  }

  _emit(kind) {
    if (kind === 'pause' && !this._active) return;
    if (kind === 'resume' && this._active) return;
    this._active = kind === 'resume';
    for (const fn of this._listeners[kind]) {
      try { fn(); } catch (error) { console.warn('native lifecycle handler failed', error); }
    }
  }

  init() {
    if (this._initPromise) return this._initPromise;
    this.native = isNativePlatform();
    if (!this.native) return Promise.resolve(false);
    this._initPromise = (async () => {
      const load = (name) => {
        if (name === '@capacitor/app') return import('@capacitor/app').catch(() => null);
        if (name === '@capacitor/haptics') return import('@capacitor/haptics').catch(() => null);
        if (name === '@capacitor/screen-orientation') return import('@capacitor/screen-orientation').catch(() => null);
        if (name === '@capacitor/status-bar') return import('@capacitor/status-bar').catch(() => null);
        return Promise.resolve(null);
      };
      const [app, haptics, orientation, status] = await Promise.all([
        load('@capacitor/app'), load('@capacitor/haptics'), load('@capacitor/screen-orientation'), load('@capacitor/status-bar'),
      ]);
      this.plugins = { app, haptics, orientation, status };
      try {
        app?.App?.addListener?.('appStateChange', ({ isActive }) => this._emit(isActive ? 'resume' : 'pause'));
        app?.App?.addListener?.('pause', () => this._emit('pause'));
        app?.App?.addListener?.('resume', () => this._emit('resume'));
      } catch (error) { console.warn('native app lifecycle unavailable', error); }
      try {
        const lock = orientation?.ScreenOrientation?.lock;
        if (lock) {
          await Promise.resolve(lock({ orientation: 'landscape' })).catch(() =>
            Promise.resolve(lock('landscape')).catch(() => {}));
        }
      } catch { /* Orientation lock is best effort in the native shell. */ }
      try {
        await status?.StatusBar?.setOverlaysWebView?.({ overlay: true });
        await status?.StatusBar?.setBackgroundColor?.({ color: '#000000' });
        const dark = status?.Style?.Dark ?? 'DARK';
        await status?.StatusBar?.setStyle?.({ style: dark });
      } catch { /* Status bar styling is best effort. */ }
      this.ready = true;
      return true;
    })();
    return this._initPromise;
  }

  /** Safe no-op haptic trigger. Shot spam is coalesced so it stays a tap, not a buzz. */
  async haptic(kind = 'light', settings) {
    if (settings?.haptics === false || settings?.touchHaptics === false) return false;
    if (!this.ready || !this.native) return false;
    const mapped = HAPTIC_KINDS[kind] || kind;
    const now = globalThis.performance?.now?.() ?? Date.now();
    const last = this._lastHaptic.get(mapped) ?? -1e9;
    const minGap = mapped === 'impact-light' || mapped === 'selection' ? 24 : 45;
    if (now - last < minGap) return false;
    this._lastHaptic.set(mapped, now);
    const plugin = this.plugins.haptics;
    if (!plugin?.Haptics) return false;
    try {
      if (mapped === 'selection') await plugin.Haptics.selectionChanged();
      else if (mapped === 'success' || mapped === 'warning' || mapped === 'error') {
        const type = mapped === 'success' ? (plugin.NotificationType?.Success ?? 'SUCCESS')
          : mapped === 'warning' ? (plugin.NotificationType?.Warning ?? 'WARNING')
            : (plugin.NotificationType?.Error ?? 'ERROR');
        await plugin.Haptics.notification({ type });
      } else {
        const style = mapped === 'impact-heavy' ? (plugin.ImpactStyle?.Heavy ?? 'HEAVY')
          : mapped === 'impact-medium' ? (plugin.ImpactStyle?.Medium ?? 'MEDIUM')
            : (plugin.ImpactStyle?.Light ?? 'LIGHT');
        await plugin.Haptics.impact({ style });
      }
      return true;
    } catch { return false; }
  }
}

export const nativeBridge = new NativeBridge();

export function triggerHaptic(kind, settings) {
  return nativeBridge.haptic(kind, settings).catch(() => false);
}

export function initNative() {
  return nativeBridge.init().catch(() => false);
}
