# ⚔️ Eldergrove — Curse of the Crystal Guardian

A 3D fantasy action-adventure that runs entirely in your browser. Explore a
procedurally generated island, battle goblins and arcane wisps, recover the
five Ancient Crystals, and slay the Crystal Guardian that wakes when the last
crystal is claimed.

**▶ Play it now: [eldergrove-three.vercel.app](https://eldergrove-three.vercel.app)**

![Eldergrove screenshot](docs/screenshot.png)

## Play

No build step, no dependencies to install — Three.js is vendored. Just serve
the folder over HTTP (ES modules can't load from `file://`):

```bash
# from the repo root — any static server works
python3 -m http.server 8000
# then open http://localhost:8000
```

## Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` | Move (camera-relative) |
| Mouse | Look around (click to capture the pointer) |
| Mouse wheel | Zoom camera |
| Left click | Sword slash |
| Right click / `Q` | Hurl a fireball (costs mana) |
| `Space` | Jump |
| `Shift` | Sprint |
| `M` | Mute / unmute sound |
| `Esc` | Pause |

## The Quest

1. **Recover the five Ancient Crystals** scattered across the isle — each is
   guarded, and marked on your minimap.
2. When the last crystal is claimed, **the Crystal Guardian awakens** at the
   Elder Ruins in the island's heart.
3. **Slay the Guardian** to free Eldergrove.

Defeated foes drop hearts and mana orbs and grant experience — level up to
hit harder and survive longer. Death is not the end: rise again at your
campfire and keep your progress.

## Features

- Procedural island terrain with beaches, forests, rocky peaks and ancient
  ruins — every tree, rock and blade of grass placed by a seeded RNG
- Full day/night cycle: wandering sun and moon, sunsets, stars, drifting
  clouds, fireflies and glowing mushrooms after dark
- Third-person action combat: sword arcs, fireballs with AoE explosions,
  knockback, hit-flashes and particle effects
- Three foes: goblin skirmishers, ranged arcane wisps, and a boss golem with
  stomp shockwaves and lobbed boulders
- RPG progression: XP, levels, regenerating health/mana, pickups
- Fully procedural audio — ambient wind, generative music, and every sound
  effect synthesized with WebAudio (no audio files)
- HUD with health/mana/XP bars, quest tracker, boss bar and a live minimap

## Tech

- [Three.js](https://threejs.org/) r160 (vendored in `vendor/`)
- Plain ES modules — no bundler, no framework, no assets
- `src/world.js` — terrain, sky, flora, crystals · `src/player.js` — hero +
  combat · `src/enemies.js` — AI + boss · `src/fx.js` — particles ·
  `src/audio.js` — synthesized sound · `src/hud.js` — UI · `src/main.js` —
  game loop and state
