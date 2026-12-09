# Pixel Kart

A family-friendly, cartoony pixel-art kart racer built as a mobile-first PWA. It renders in the
style of SNES "Mode 7" racers: a flat pseudo-3D ground plane, parallax skies and billboard sprites,
drawn at low resolution and scaled up crisply. It has no dependencies and no build step: plain ES
modules, Canvas 2D and WebAudio.

## Run it

```bash
python3 -m http.server 8080      # or any static file server
# open http://localhost:8080 (landscape)
```

On iPhone, open the page in Safari, then use **Share → Add to Home Screen**. The service worker
caches everything, so single-player works offline after the first load. The game needs to be served
over `http://localhost` or `https://` for the service worker and tilt steering to work.

## What's in the game

| Area | Details |
| --- | --- |
| **Worlds** | 8 themed worlds (Sunny Meadow, Lava Peaks, Frozen Fjords, Neon City, Jungle Jamboree, Sky Islands, Pirate Cove, and Rainbow Road, which you unlock). Each world has Easy, Medium and Hard tracks plus a **Retro** track drawn with a 4-shade handheld palette. That makes 32 tracks. |
| **World hazards** | Lava pits and rickety bridges with falling rocks · ice patches (Frost and Grip wheels ignore them), penguins and snowstorms · traffic and sharp city-block turns · mud pits, vine jumps and wild animals · floating islands with gaps, ramps, gliders and wind gusts · boardwalks, water and cannon fire · meteors on a road with no guardrails |
| **Racers** | Blaze (balanced), Frost (ice grip), Zippy (acceleration), Rocky (smashes obstacles), Chef Marco (Pasta Shots), DJ Beat (drift-release on the music's beat for bigger boosts), Captain Whiskers (grapples rivals ahead), Luna (hover, ignores rough terrain) |
| **Karts** | 5 chassis, 6 wheel types, 4 gliders, 10 paints, 5 decals, 5 horns. Parts change speed, acceleration, weight and handling. Karts are voxel models rendered from 16 angles. |
| **Items** | Speed Boost, Triple Coins, Shield, homing Missile, Bomb, Freeze Ray, Giant, Mini, Lightning, Magnet, and Pasta Shot (Marco only). Item odds depend on race position. |
| **Modes** | Grand Prix (4-race cups with points and trophies) · Time Trial (with a ghost of your best run) · Versus (2 players, same-device split screen, 0–6 CPUs) · Coin Dash (60 seconds) · Boss Rush (4 giant bosses back to back) |
| **Driving** | Auto-accelerate. Hold Drift while turning to charge a 3-tier mini-turbo. Hold Drift on "2" for a rocket start. Tap Drift in mid-air off a ramp for a trick boost. |
| **Controls** | On-screen buttons or tilt steering (with sensitivity, invert and re-center options). There is also keyboard support for testing on desktop. |
| **Progression** | Race coins (1st: 50, 2nd: 30, 3rd: 20, plus coins you collect) unlock racers (100–500) and parts (30–200). Cup trophies unlock 100cc and 150cc. A hidden ⭐ star coin on every track pays 25 coins. Achievements also unlock Whiskers and Luna. |
| **Polish** | Replays (watch any race, save up to 5) · photo mode (orbit, zoom, filters, share) · daily challenges · friends leaderboards · colorblind modes · UI scale · auto resolution scaling |
| **Audio** | Procedurally generated chiptune per world, bit-crushed engine sounds, retro SFX, and short character voice lines (using the device's speech synthesizer) |

## Keyboard (desktop testing)

- **Single player:** ←/→ or A/D steer · Space/Shift drift · X/Enter item · ↓ brake · H horn · P pause
- **Versus:** P1 A/D, E drift, Q item · P2 ←/→, `.` drift, Enter item

## Cloud save and friends

Saves live in `localStorage`. You can sync them across devices in two ways:

1. **Save code:** Settings → *Copy save code* on one device, then *Paste save code* on the other.
2. **Sync server:** run `node server/sync-server.mjs` (no dependencies, stores saves in a JSON
   file, port 8787). Then enter its URL and a private key under Settings → Cloud save and use
   Upload/Download. Put it behind HTTPS if the game is served over HTTPS.

Friends leaderboards don't need a server either. *Records → Share my time* produces a signed code,
and friends paste it with *Add friend's code*.

## Project layout

```
index.html, style.css      app shell + menu styling
manifest.webmanifest, sw.js  PWA manifest + offline service worker
js/main.js      boot, main loop, sessions (GP / TT / VS / Coin Dash / Boss Rush), replays, photo mode
js/race.js      race simulation: physics, drifting, AI, items, hazards, laps, ghost/replay recording
js/track.js     procedural track generator (1024² terrain map, distance field, features, objects)
js/renderer.js  Mode 7 renderer, parallax panoramas, billboards, particles, retro filter
js/sprites.js   procedural pixel art: voxel karts, items, decor, hazards, HUD icons
js/hud.js       in-canvas HUD with a hand-made 5x7 pixel font, minimap
js/ui.js        DOM menus and touch-control layouts
js/input.js     multi-touch buttons, tilt, keyboard
js/audio.js     WebAudio chiptune sequencer, SFX, engines, voice lines
js/save.js      profile, unlocks, daily challenges, leaderboard codes, cloud sync
js/data.js      worlds, racers, parts, items, bosses
server/sync-server.mjs  optional cloud-save server
tools/make_icons.py     regenerates the PWA icons
```

Tracks are generated deterministically from their IDs, so every player gets the same 32 layouts.
The game draws at about 390×180 internally and drops to 132–156 lines on slow devices when
Graphics is set to Auto.
