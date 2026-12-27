# Call of Forces — CODM-Style Community Asset Guide

Call of Forces v2.0.0 ships with complete procedural and bundled art, so the game runs offline without
any extra downloads. The sources below are optional community assets you can use to extend weapon
finishes, operators, icons, particles and muzzle/shell VFX. Always read and follow each source's
licence before redistributing anything.

## 1. Base FPS reference and fallback content

- **MoLing14725/Magdump** — https://github.com/MoLing14725/Magdump
  Fork of https://github.com/cktang88/3d-fps. Useful as a reference for browser FPS structure, weapon
  data conventions and fallback weapon meshes. Keep the upstream MIT licence notice when reusing code.
- **Call of Forces profile / loadout extensions** — weapon `SkinDefs.js` entries accept an optional
  `modelPath` pointing at a local GLB placed under `public/assets/weapons/`. Existing normal, AO and
  roughness maps stay untouched when a community model replaces only the visual mesh.

## 2. Free FPS weapon models

- **CuiGames Free FPS Weapons (itch.io collection)** — https://itch.io/c/8384147/cuigames-free-fps-weapons
  Low-poly stylised rifles, SMGs, shotguns and pistols with clean topology. Export as GLB, convert to a
  Y-up right-handed mesh facing `-Z`, then reference it from a `SkinDefs.js` finish via `modelPath`.
- **Magdump / 3d-fps weapon arms** — see the Magdump repository above for first-person arm rigs and
  animation reference clips compatible with three.js `AnimationMixer`.

## 3. Operators and soldiers

- **Special Forces Soldier free 3D model (mint.gg)** — https://mint.gg/free-3d-models/special-forces-soldier
  Rigged tactical operator suitable for conversion to GLB. Match the existing `soldier_tac.glb` /
  `soldier.glb` skeleton and clip names (`idle`, `walk`, `run`, `crouch`, `prone`) to reuse bot and
  lobby stage animations.
- **Synicon military collection (Sketchfab)** — https://sketchfab.com/synicon/collections/military-9edab17c22894825b22cf3f82ed7e279
  Military props, gear and soldier references. Check each model's individual Sketchfab licence and
  download format (glTF/GLB preferred).

Operators in `src/game/operators/OperatorDefs.js` accept an optional `modelPath`;
`src/game/bots/Character.js` applies each operator's accent colours, helmet silhouette and gear
tints to bots and first-person sleeves automatically.

## 4. Particles, smoke and dust

- **Calinou/kenney-particle-pack (GitHub)** — https://github.com/Calinou/kenney-particle-pack
  CC0 particle sprites (smoke, fire, sparks, flares) ready for `THREE.Points` or sprite atlases.
- **Kenney Smoke Particles** — https://kenney.nl/assets/smoke-particles
  CC0 smoke sprite sheets useful for muzzle smoke, grenade trails and ambient depot dust.

The bundled v2.0.0 elimination bursts and embers are pooled and procedural; dropping a downloaded
sprite sheet into `public/assets/fx/` is optional and does not require code changes unless you want
to replace the default burst textures.

## 5. Icons and HUD glyphs

- **game-icons/icons (GitHub)** — https://github.com/game-icons/icons
  CC BY 3.0 SVG icon set. Candidate icons for medals, loadout slots, optics and attachment categories.
- **nodinh/kenney-icon-font (GitHub)** — https://github.com/nodinh/kenney-icon-font
  CC0 icon font for HUD buttons, touch controls and armory filters.

Existing in-game UI icons (weapon silhouettes, medal SVGs, touch glyphs) are inline SVG/CSS and require
no font download.

## 6. Muzzle and shell VFX

- **OpenVFX — Muzzle / Shell Spiral** — https://openvfx.ai/effects/muzzle/shell-spiral/
  Reference effect sheet for muzzle flash spirals and ejecting shell trails. Use it to tune timing and
  colour falloff for the pooled muzzle flash, shell casings and elimination burst shaders in
  `src/render/Effects.js`.

## 7. Integrating an asset safely

1. Confirm the licence allows redistribution inside the signed APK; add an attribution line to the
   in-game Credits page and this guide when required (for example CC BY).
2. Keep file sizes mobile friendly: target under 1.5 MB per weapon GLB and 3 MB per operator GLB,
   embedded textures at 512–1024 px, and no `.zip` archives in `public/` (CI rejects `.zip` files in
   `dist/`).
3. Place files under `public/assets/...` using relative paths (`./assets/...`) so Capacitor's local
   server resolves them identically on the web and Android WebView.
4. Run `npm test` before pushing; CI builds, signs and publishes the APK from the `v2.0.0` tag.

*CALL OF FORCES • Created by Gab*
