# Call of Forces — Tactical FPS

**CALL OF FORCES • Created by Gab**

A CODM-inspired mobile tactical first-person shooter built with **three.js r186**, **Rapier** physics,
**Recast/Detour** navigation, **pmndrs/postprocessing + N8AO**, **AMD FSR 1** upscaling and **Capacitor 6**
for Android. Version **2.0.0**.

```bash
npm ci
npm run dev      # local dev server at http://localhost:5173
npm test         # gameplay, routing, visibility, audio, UI and release checks (Node 24)
```

Android APKs are built, signed and published only through GitHub Actions
(`.github/workflows/build-apk.yml`) using the persistent Call of Forces keystore secrets. The workflow
runs the test suite, builds the web bundle, creates the Capacitor Android project, patches the immersive
landscape shell, verifies the signed release APK and publishes the `v2.0.0` GitHub release.

## What is in v2.0.0

- **Smart Benchmark — Best High FPS**: every preset/feature pass is measured (mean FPS, P95 frame time,
  low FPS, clarity) and the winning configuration is recommended with exact toggles and APPLY / KEEP buttons.
- **CODM-style interface**: tactical lobby with a live 3D operator and skinned weapon stage, Match Room
  (Casual / Ranked ladder, maps, team size, difficulty, 3-2-1-DEPLOY), Loadout/Gunsmith (5 slots,
  drag-to-rotate preview, stat deltas, camo and blueprint tabs), Operators, Armory and Profile.
- **Cinematic loading**: skippable brand splash, staged boot progress with rotating reticle, tips,
  ember particles and a match-start VS briefing card.
- **Operators & finishes**: 8 operators (Vanguard, Dune, Frostbite, Spectre, Jackal, Carbon, Crimson,
  Phantom) and 18 weapon skins across Common, Rare, Epic, Legendary and Mythic rarities with reactive
  Mythic stages at 1, 3 and 5 kills.
- **Elimination presentation**: pooled rarity bursts, top-centre banners with medals, rarity kill feed,
  killer kill card on death and an MVP podium on the post-match screen.
- **Audio**: fully 2D procedural WebAudio score (never positional), master compressor limiter, voice
  capping, safe lifecycle suspend/resume and separate Master / Music / SFX / UI sliders.
- **Controls**: editable touch HUD with pointer-capture dragging, SAVE / CANCEL / RESET DEFAULTS, live
  switches for Left Fire, Lean buttons, ADS/Crouch toggle, gyro, aim assist, scale and opacity.

## Controls

| Action | Keyboard / mouse |
| --- | --- |
| Move / look | WASD + mouse |
| Fire / ADS / reload | Left click / Right click / R |
| Crouch / prone / jump / slide | C / Z / Space / C while sprinting |
| Sprint / tactical sprint | Shift / double-tap Shift |
| Lean | Q / E |
| Map / scoreboard / inspect | M / Tab / I |
| Pause menu | Esc; T opens Gunsmith while dead |

Touch controls are enabled automatically on touch devices and can be forced from Settings.

## Credits & licences

Game design and development: **Gab**. See the in-game Credits page and
[docs/CODM_ASSETS_GUIDE.md](docs/CODM_ASSETS_GUIDE.md) for optional community asset sources.
Bundled third-party licences remain in `LICENSE` and `THIRD_PARTY_LICENSES.md`.

## Documentation

- [CHANGELOG.md](CHANGELOG.md) — release history
- [docs/CODM_ASSETS_GUIDE.md](docs/CODM_ASSETS_GUIDE.md) — optional community models, icons, particles and VFX
- [docs/QA_REPORT.md](docs/QA_REPORT.md) — historical playtest notes (superseded where v2.0.0 changed behaviour)
