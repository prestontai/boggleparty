# Poggle Party

Offline-capable, zero-build word game PWA with **84,040** words, **Party**, **Survival**, **Daily Puzzle**, **120 Achievements**, **Daily Ranking (Top 10)**, **Live Play** (online QR & link multiplayer), and built-in British voiceover callouts.

## Features

- **Game Modes:**
  - **Party Mode:** `4×4`, `5×5`, or `6×6` grids, `30s–180s` timers, `3+`/`4+`/`5+` minimum word lengths, solo or against up to 3 bots (`Easy`, `Med`, `Hard`) with **2× Unique** word bonuses.
  - **Live Play (Multiplayer):** Opens to **Join** with an **Open Rooms** list (including live rounds with `30s+` left for mid-round joining), room code/link entry, and live camera QR scanner; host **Public** or **Private** Party Rooms (up to 10 players online; internally supports 10 human players + `0–3` deterministic bots = 13 max) with automatic name/avatar onboarding, lobby win stars (`★`), auto-rejoin on accidental refresh, a synced 3-2-1 countdown, live leaderboard, true `2× Unique` word scoring, and post-round emoji reactions (`😂 😡 😏 🫩`, plus deterministic bot reactions including bot-only `🤖`).
  - **Survival Mode:** Pick `Easy`, `Med`, or `Hard` calibrated to bot pace. Starts on a centered `4×4` board inside a `6×6` frame (`45s` clock); escalating clock drain and decaying word boosts ramp pressure across 4 directional expansions (`Up → Right → Down → Left` to `6×6`) with blinking warnings before tiles swap.
  - **Daily Puzzle:** Deterministic seeded `4×4` (`90s`, `3+`) board shared by everyone each day, tracking streaks, 7-day history (points + `#rank`), and a **Daily Ranking** (Top 10 official 1st-try scores with Today & Yesterday tabs, plus pinned rank gap if `#11+`).
- **84,040-Word Offline Dictionary & Zero Dead Letters:** Compressed prefix-encoded word bank (`data.js`) and trie solver (`engine.js`) ensure every tile on every board participates in at least one valid word.
- **Tactile Controls & Feedback:** 8-way swipe with inscribed-circle hitboxes and rubber-band trail, tap-to-spell, full keyboard support (`Enter` submit, `Space` rotate `90°`, `Esc` clear), hints, pause/resume, wake lock, and seasonal themes.
- **Built-in Audio & British Voiceovers:** Procedural Web Audio SFX (`Soft Keys` / `Creamy`), `Chord` / `Minimal` word chimes, and 23 lazy-loaded binary British woman MP3 voiceover clips (12 core + 11 multiplayer host callouts) cached persistently across app updates.
- **Progression & Personalization:** `120` achievements across 6 categories (`Easy`, `Difficult`, `Grindy`, `Silly`, `Live Play`, `Daily`), `9` avatars (8 cartoon SVG avatars + custom Blooper cat photo) with custom nicknames (1–10 chars), and local lifetime stats/history stored in `localStorage` + `IndexedDB`.

## Screenshots

| Lobby | Gameplay |
| :---: | :---: |
| ![Poggle Party Lobby](docs/screenshots/lobby.png) | ![Poggle Party Gameplay](docs/screenshots/gameplay.png) |

| Results | Missed Words & Path Tracing |
| :---: | :---: |
| ![Poggle Party Results](docs/screenshots/results.png) | ![Poggle Party Missed Words](docs/screenshots/missed-words.png) |

## Architecture

Zero-build static PWA (no bundler or `npm` install needed; precompiled `tailwind.css`):

| File | Purpose |
| :--- | :--- |
| [index.html](index.html) | Markup for all 5 screens (`Lobby`, `Game`, `Scoreboard`, `Stats`, `Achievements`) and modals |
| [tailwind.css](tailwind.css) | Precompiled static Tailwind CSS v3.4.17 utility stylesheet (zero runtime CDN compiler) |
| [styles.css](styles.css) | Custom theme tokens, 3D tile states, animations, and 7 seasonal themes |
| [app.js](app.js) | Game state, swipe/tap/keyboard input, bots, scoreboard, seasonal themes, settings, and patch notes |
| [storage.js](storage.js) | Shared formatting/escaping helpers, `DailyStore`, `HistoryStore`, `AchievementsStore`, and `DailyLeaderboardUI` |
| [live-room.js](live-room.js) | Live Play UI controller (QR hosting/scanning, invite links, win stars, name gate, room sync) |
| [multiplayer.js](multiplayer.js) | Firebase Auth (silent Anonymous Auth) & Firestore real-time client module (`window.LiveParty`: Live Play & Daily Ranking) |
| [qr.js](qr.js) | Zero-dependency ISO/IEC 18004 QR code encoder & decoder (Versions 1–10) |
| [engine.js](engine.js) | Dictionary trie loader, seeded RNG, board generator, dead-tile repair, and solver |
| [data.js](data.js) | Compressed 84K word bank and common-word frequency list (no embedded audio) |
| [audio.js](audio.js) | Web Audio SFX synthesizer and lazy mode-aware loader for `audio/*.mp3` voiceover clips |
| [audio/](audio/) | 23 standalone binary British woman MP3 voiceover clips (12 core + 11 multiplayer) |
| [avatars.js](avatars.js) | 9 avatars (8 cartoon SVG + Blooper photo), nickname persistence, live profile sync, and promo cards |
| [sw.js](sw.js) | Offline service worker (`CACHE_NAME = "poggle-party-pwa-v88"`, persistent `poggle-party-audio-v1` cache, cross-origin API bypass) |
| [icons/](icons/) | SVG favicon, PNG app icons (`180`, `192`, `512`), and Open Graph link preview card (`og-card.png`) |
| [manifest.json](manifest.json) | PWA web app manifest |
| [firestore.rules](firestore.rules) | Cloud Firestore security rules for `/rooms`, `/players`, sealed `/submissions`, `/profiles`, and `/dailyScores` |
| [.github/workflows/smoke-test.yml](.github/workflows/smoke-test.yml) | GitHub Actions CI running static integrity checks and headless Chromium E2E smoke tests |

## Local Development

Serve the repo root over HTTP:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Testing & Verification

Before committing or pushing any changes, run the E2E smoke test suite:

```bash
python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py
```

This runs 3 static checks (`node --check` on all root `*.js` files, `manifest.json` schema, and `sw.js` `CORE_ASSETS` / `MODULAR_ASSETS` parity + API bypass guard) and 11 headless Chromium E2E scenarios covering Lobby, Mode Controls, Modals, Achievements, Party Gameplay, Scoreboard/Path Tracing/Rematch, Survival Mode, Daily Puzzle, Stats/Persistence, Desktop `5×5`/`6×6` boards, and Live Play multiplayer (zero-sign-in modal, QR `0°/90°` decode, deterministic `0–3` bots, and `?room=` deep links). See [.agents/skills/e2e-smoke-test/SKILL.md](.agents/skills/e2e-smoke-test/SKILL.md) for details.
