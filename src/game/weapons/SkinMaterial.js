import * as THREE from 'three';
import { reactiveBoost } from './SkinDefs.js';

const SHADER_MODES = { none: 0, digital: 1, stripes: 2, damascus: 3, diamond: 4, magma: 5, cyber: 6, prism: 7, void: 8 };

const FRAG_HEADER = /* glsl */`
uniform float uSkinTime; uniform vec3 uSkinA; uniform vec3 uSkinB; uniform float uSkinMode; uniform float uSkinStage;
varying vec3 vSkinPos;
float skHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123); }
float skNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skHash(i), skHash(i + vec3(1, 0, 0)), f.x), mix(skHash(i + vec3(0, 1, 0)), skHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(skHash(i + vec3(0, 0, 1)), skHash(i + vec3(1, 0, 1)), f.x), mix(skHash(i + vec3(0, 1, 1)), skHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

const FRAG_BODY = /* glsl */`
vec3 skCol = vec3(0.0); float skGlow = 0.0; float skMixAmt = 0.0;
{
  int mode = int(uSkinMode + 0.5);
  float t = uSkinTime;
  if (mode == 1) {
    // Digital pixel camouflage.
    vec3 cell = floor(vSkinPos * 42.0 + vec3(0.0, 0.0, 0.0));
    float h = skHash(floor(cell / vec3(2.0, 2.0, 2.0)));
    skCol = mix(uSkinA, uSkinB, step(0.5, h));
    skCol *= 0.8 + 0.35 * skHash(cell);
    skMixAmt = 0.62;
  } else if (mode == 2) {
    // Tiger stripe.
    float w = sin(vSkinPos.y * 95.0 + vSkinPos.z * 42.0 + skNoise(vSkinPos * 20.0) * 6.5);
    float stripe = smoothstep(0.05, 0.42, w);
    skCol = mix(uSkinB, uSkinA, stripe);
    skMixAmt = 0.68;
  } else if (mode == 3) {
    // Damascus: slow swirling iridescent bands.
    float a = sin(vSkinPos.y * 38.0 + sin(vSkinPos.z * 25.0 + t * 0.8) * 2.4) * sin(vSkinPos.x * 34.0 + vSkinPos.z * 21.0 - t * 0.5);
    float band = smoothstep(-0.25, 0.65, a);
    vec3 irid = 0.5 + 0.5 * cos(t * 0.8 + vSkinPos * 17.0 + vec3(0.0, 2.1, 4.2));
    skCol = mix(uSkinB, uSkinA, band) * (0.65 + 0.55 * irid);
    skMixAmt = 0.66;
    skGlow = 0.22 + 0.3 * band;
  } else if (mode == 4) {
    // Diamond facets catching cold sparks.
    vec3 g = floor(vSkinPos * 32.0);
    float h = skHash(g);
    float spark = pow(max(0.0, sin(t * 2.4 + h * 40.0)), 8.0);
    skCol = mix(uSkinB, uSkinA, h) * 1.1;
    skMixAmt = 0.58;
    skGlow = 0.35 + spark * 1.8;
  } else if (mode == 5) {
    // Magma: dark crust with glowing molten veins.
    float n = skNoise(vSkinPos * 13.0 + vec3(0.0, -t * 0.55, 0.0));
    float vein = smoothstep(0.5, 0.62, n);
    float pulse = 0.7 + 0.3 * sin(t * 3.2 + n * 12.0);
    skCol = mix(uSkinB, uSkinA, vein);
    skMixAmt = 0.55;
    skGlow = 0.18 + vein * 2.4 * pulse;
  } else if (mode == 6) {
    // Cyber: crawling neon grid + scan line.
    vec3 p = vSkinPos * 44.0;
    p.z += t * 6.0;
    vec3 f = abs(fract(p) - 0.5);
    float line = max(smoothstep(0.43, 0.5, f.x), smoothstep(0.43, 0.5, f.y));
    float scan = smoothstep(0.38, 0.5, abs(fract(vSkinPos.y * 7.0 - t * 0.9) - 0.5));
    skCol = uSkinB * 0.7 + uSkinA * (line + scan * 0.6);
    skMixAmt = 0.5;
    skGlow = 0.18 + line * 2.6 + scan * 0.6;
  } else if (mode == 7) {
    // Prism: refracted facets cycling through the spectrum.
    vec3 irid = 0.5 + 0.5 * cos(t * 1.3 + vSkinPos * 22.0 + vec3(0.0, 2.1, 4.2));
    vec3 facet = floor(vSkinPos * 27.0);
    float h = skHash(facet);
    float shard = step(0.6, h);
    skCol = mix(uSkinA, uSkinB, h) * (0.55 + 0.85 * irid);
    skMixAmt = 0.5 + 0.3 * shard;
    skGlow = 0.4 + shard * 1.0 + 0.35 * sin(t * 2.6 + h * 30.0);
  } else if (mode == 8) {
    // Void: light-devouring swirl with a violet singularity ring.
    float ang = atan(vSkinPos.z - 0.02, vSkinPos.x + 0.02);
    float rad = length(vSkinPos.xz + vec2(0.02, 0.0));
    float swirl = sin(ang * 3.0 + rad * 44.0 - t * 3.4);
    float ring = smoothstep(0.15, 0.9, swirl) * smoothstep(0.03, 0.1, rad);
    skCol = mix(uSkinB, uSkinA, ring);
    skMixAmt = 0.7;
    skGlow = 0.16 + ring * 2.8;
  }
}
diffuseColor.rgb = mix(diffuseColor.rgb, skCol, skMixAmt);
`;

/**
 * Clone a weapon material and apply a finish recipe. Authored normal/AO/roughness maps are kept:
 * the tint multiplies the existing base colour, while the finish shader only layers pattern and
 * emissive energy on top. Factory returns null so the caller keeps the untouched shared material.
 */
export function makeSkinMaterial(base, skin, { stage = 0, time = 0 } = {}) {
  if (!base || !skin || skin.id === 'factory' || !skin.tint) return null;
  const m = base.clone();
  // Carry over the patch flags so applyGunLook stays active on the clone.
  m.userData = { ...base.userData };
  const [tr, tg, tb] = skin.tint;
  m.color.r = Math.min(4, m.color.r * tr);
  m.color.g = Math.min(4, m.color.g * tg);
  m.color.b = Math.min(4, m.color.b * tb);
  if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
    if (skin.metalness > 0) m.metalness = Math.min(1, Math.max(m.metalness ?? 0, skin.metalness));
    if (skin.roughness > 0) m.roughness = Math.min(1, Math.max(0.06, skin.roughness));
    if (skin.emissive && skin.emissive !== '#000000') {
      m.emissive = new THREE.Color(skin.emissive);
      m.emissiveIntensity = (skin.emissiveStrength || 0.5) + reactiveBoost(skin, stage);
    }
  }
  const mode = SHADER_MODES[skin.shader] ?? 0;
  if (mode > 0) {
    const prev = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey?.bind(m);
    const uTime = { value: time };
    const uStage = { value: stage };
    const uA = { value: new THREE.Color(skin.shaderA || '#ffffff') };
    const uB = { value: new THREE.Color(skin.shaderB || '#222222') };
    const uMode = { value: mode };
    m.userData.skinUniforms = { uSkinTime: uTime, uSkinStage: uStage };
    m.onBeforeCompile = (sh, renderer) => {
      prev?.call(m, sh, renderer);
      sh.uniforms.uSkinTime = uTime;
      sh.uniforms.uSkinA = uA;
      sh.uniforms.uSkinB = uB;
      sh.uniforms.uSkinMode = uMode;
      sh.uniforms.uSkinStage = uStage;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSkinPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkinPos = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG_HEADER)
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAG_BODY)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (uSkinMode > 0.5) totalEmissiveRadiance += skCol * skGlow * (0.85 + 0.95 * uSkinStage);');
    };
    m.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|skin' + mode;
  }
  m.needsUpdate = true;
  return m;
}

/** Update stage/time uniforms on a material list created by makeSkinMaterial. */
export function updateSkinUniforms(materials, { time, stage } = {}) {
  if (!materials) return;
  for (const m of materials) {
    const u = m?.userData?.skinUniforms;
    if (!u) continue;
    if (time !== undefined) u.uSkinTime.value = time;
    if (stage !== undefined) u.uSkinStage.value = stage;
  }
}
