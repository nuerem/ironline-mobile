# Changelog

All notable changes to Call of Forces are recorded here.

## v2.0.0 — Call of Forces Tactical Overhaul

### Identity and release
- App name **Call of Forces**, application ID `com.gab.callofforces`, developer credit **Gab**
  (`CALL OF FORCES • Created by Gab`).
- Android `versionName` `2.0.0`, `versionCode` from `github.run_number`, release tag `v2.0.0`.
- CI publishes the debug artifact `CallOfForces-v2.0.0-debug-apk`, the signed release artifact
  `CallOfForces-v2.0.0-release-apk` and the `CallOfForces-v2.0.0.apk` release asset.
- Immersive landscape shell with `shortEdges` cutout support, disabled WebView overscroll glow,
  long-press selection and scrollbars.

### Audio
- Rebuilt music playback as a strict 2D bus graph
  (`source -> musicGain -> masterGain -> DynamicsCompressor -> destination`) so positional audio,
  camera movement and Panner/AudioListener updates can never remove or detune the soundtrack.
- Fixed `updateListener()` and Panner parameter updates to clamp NaN/Infinity values and normalize
  direction vectors; world emitters use `inverse` distance modelling with clamped `refDistance`/`maxDistance`.
- Low-latency `AudioContext({ latencyHint: 'interactive' })`, relative asset paths, resume on every
  touch/pointer/click gesture, and safe `visibilitychange` + Capacitor `appStateChange` suspend/resume
  that keeps the single looping music source alive.
- Added master compressor limiting, voice capping and persisted Master / Music / SFX / UI volume sliders.

### Interface
- WebView app lock (fixed viewport, no page scrolling, no tap highlight, no overscroll).
- Tactical dark gunmetal visual language with amber-gold and cyan accents, Barlow Condensed + Rajdhani.
- New lobby with live 3D operator and skinned weapon stage, profile chip, credits, music, settings,
  version, slanted MULTIPLAYER / RANKED MATCH / SHOOTING RANGE tiles, LOADOUT / OPERATORS / ARMORY /
  PROFILE dock and glowing DEPLOY / START action.
- Match Room with Casual/Ranked toggle, Rookie-to-Legendary ladder, mode/map/team-size/difficulty
  selectors and a 3-2-1-DEPLOY countdown.
- Loadout/Gunsmith with 5 persisted slots, renaming, weapon categories, drag-to-rotate 3D preview,
  stat bars with green/red deltas, six attachment slots plus CAMO and BLUEPRINT tabs.
- Operators, Armory and Profile pages with editable name, 8 calling cards, avatars, rank frames,
  full career grid and live Kill Card preview.
- Cinematic loading: skippable 1.5 s brand splash, staged boot screen (engine, weapons, operators,
  shaders, audio, ready) with rotating reticle, ember particles, tips, beveled progress bar and
  flash/zoom reveal into the lobby; match-start VS / map briefing card.

### Gameplay cosmetics
- 18 weapon finishes in `src/game/weapons/SkinDefs.js` across all 11 weapons while preserving
  normal/AO/roughness maps: Common (Factory, Coyote Tan, Olive Drab, Arctic Snow, Woodland Digital),
  Rare (Tiger Stripe, Urban Digital, Bloodhound Red, Cobalt Blue), Epic (Gold, Platinum, Damascus),
  Legendary (Diamond, Magma Pulse, Cyber Grid), Mythic (Prism Shatter, Void Matter).
- Animated shaders for Damascus, Diamond, Magma Pulse, Cyber Grid, Prism Shatter and Void Matter;
  Mythic finishes evolve at 1, 3 and 5+ kills in a match.
- 8 operators (Vanguard, Dune, Frostbite, Spectre, Jackal, Carbon, Crimson, Phantom) applied to bots
  and first-person sleeves, with automatic bot operator variety.
- Pooled rarity elimination bursts, top-centre elimination banner with SVG icon, weapon, victim,
  medals (Headshot, One-Shot, Longshot, Backstab, Revenge, Double/Triple/Quad Kill, Fury, Unstoppable,
  Nuclear), escalating chimes and haptics; rarity-styled kill feed; death kill card and MVP podium.

### Performance
- 60 FPS target with 30/60/Unlimited selector, DPR caps 1.0/1.25/1.5, Android-safe defaults
  (N8AO, god rays, viewmodel shadows and GPU-to-CPU light readbacks off), real shader precompile
  during the boot screen and pooled effects.
- Smart Benchmark measures each preset/feature pass and recommends the best high-FPS configuration
  with exact toggles, gain summary, top frame-time hogs and APPLY BEST SETTINGS / KEEP CURRENT.

### Controls and HUD editor
- Edit Mode fully isolates gameplay input and uses pointer capture with exact pointer IDs, fallback
  window listeners, normalized percentage positions and safe-area clamping.
- HUD editor SAVE / CANCEL / RESET DEFAULTS, selected outline, drag indicator and live scale/opacity
  controls for the selected button.
- Root-caused control switching bugs: settings listeners were re-bound on repeated partial renders and
  pointer state was lost across re-renders; switches now update live without restarting or stuck pointers.
- Fixed HUD layout buttons not moving because gameplay pointer handlers and missing `touch-action:none`
  / `user-select:none` cancelled pointer drags.
