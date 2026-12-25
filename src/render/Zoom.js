import { clamp, DEG, smoothstep } from '../core/MathUtil.js';

// Detachable optics keep the model and the peripheral view. Only integrated
// optics use the full-screen mask. The variable view always uses this mask.
export function scopeView(stats, settings) {
  if (stats?.overlay) return 'overlay';
  if (!stats?.scope) return null;
  if (settings?.scopeMode === 'pip') return 'lens';
  return stats.fixedOptic ? 'overlay' : 'framed';
}

// Shared with the circular HUD mask. In units of viewport height the old
// inset diameter is its radius/depth divided by tan(view FOV / 2).
export const SCOPE_DIAMETER_VMIN = 92;
export function scopeFrameScale(insetSlope, viewFov, aspect) {
  const insetDiameter = insetSlope / Math.tan(viewFov * DEG / 2);
  const maskDiameter = SCOPE_DIAMETER_VMIN / 100 * Math.min(1, aspect);
  return maskDiameter / insetDiameter;
}

// The camera, foreground and HUD follow the same transition in both directions.
export const OVERLAY_START = 0.8;
export const OVERLAY_FULL = 0.92;
export const overlayBlend = t => smoothstep(clamp((t - OVERLAY_START) / (OVERLAY_FULL - OVERLAY_START), 0, 1));
export const lensBlend = t => smoothstep(clamp((t - 0.16) / 0.55, 0, 1));
