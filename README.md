# Poggle Party

An offline-ready, mobile-first word-search party game (`v62`) built with zero dependencies as a static Progressive Web App (PWA).

**Play live:** https://prestontai.github.io/boggleparty/

## Screenshots

<table>
  <tr>
    <td align="center">
      <img src="docs/screenshots/lobby.png" alt="Poggle Party Lobby" width="200" /><br />
      <sub><strong>Lobby</strong></sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/gameplay.png" alt="Poggle Party Gameplay with active word trail" width="200" /><br />
      <sub><strong>Gameplay</strong></sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/results.png" alt="Poggle Party Results Podium" width="200" /><br />
      <sub><strong>Results Podium</strong></sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/missed-words.png" alt="Poggle Party Missed Words and Path Tracer" width="200" /><br />
      <sub><strong>Missed Words &amp; Path Tracer</strong></sub>
    </td>
  </tr>
</table>

> *Screenshots automatically reflect the active seasonal theme (Christmas shown above).*

## Features

- **Three Game Modes:**
  - **Party Mode:** Play solo or against 1–3 bots (`Easy`, `Med`, `Hard`) on `4×4`, `5×5`, or `6×6` grids with `30s`–`180s` timers and `3+`, `4+`, or `5+` minimum word lengths.
  - **Survival Mode:** Start with `30s` on a centered `4×4` board; valid words add time while the board expands from `4×4` → `5×5` → `6×6` and then swaps 3 random tiles every `12s`.
  - **Daily Puzzle:** Deterministic offline `4×4` `90s` board seeded by date so everyone gets the same daily challenge, with streak tracking and a past-7-days history strip.
- **84,040-Word Offline Dictionary & Zero Dead Letters:** Compressed prefix-encoded word bank (`data.js`) and trie solver (`engine.js`) ensure every tile on every board participates in at least one valid word.
- **Smooth Multi-Input Controls:** Precision 8-way swipe gestures with inscribed-circle hitboxes and a live Ice-Cyan SVG rubber-band trail, tap selection, or full keyboard play (`A–Z`, `Enter` to submit, `Space` to rotate `90°`, `Esc` to clear, `Backspace` to undo).
- **3-Page Swipeable Results:** Review **Results** (podium + `2×` unique word bonus + newly unlocked achievements), **Almost** (extensions of words you found), and **Missed** words — tap any word to trace its numbered path on the mini board, then jump straight into a **Rematch** (same board) or **New Board**.
- **Progression & Personalization:** `80` achievements across 4 categories (`Easy`, `Difficult`, `Grindy`, `Silly`), `8` custom cartoon SVG avatars with custom nicknames (1–10 chars), and local lifetime stats/history with **Export / Import JSON** backup.
- **Built-In Audio & British Voiceovers:** `12` embedded British voiceover MP3 clips (including rapid-streak callouts) plus customizable tile SFX (`Soft Keys` / `Creamy`) and word chimes (`Chord` / `Minimal`).
- **Auto-Seasonal Themes & Offline PWA:** Automatically applies seasonal styling (Chinese New Year, Spring, Summer, Fall, Halloween, Thanksgiving, Christmas, Classic) and caches core assets offline via a service worker (`sw.js`).

## Local Development

No build step or package manager is required. Serve the repository root with any static HTTP server:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8000/index.html` in your browser.

### Architecture

| File | Purpose |
| :--- | :--- |
| [index.html](index.html) | App markup for all 5 screens (`Lobby`, `Game`, `Scoreboard`, `Stats`, `Achievements`) and modals |
| [styles.css](styles.css) | Custom game styling, tile visuals, animations, and seasonal themes |
| [app.js](app.js) | UI state, swipe/tap/keyboard input, bots, results pager, history, achievements, settings, and patch notes |
| [engine.js](engine.js) | Dictionary trie loader, seeded RNG, board generator, dead-tile repair, and solver |
| [data.js](data.js) | Prefix-encoded 84,040-word dictionary and common-word dataset |
| [audio.js](audio.js) | Web Audio SFX synthesizer and 12 embedded base64 British voiceover clips |
| [avatars.js](avatars.js) | 8 cartoon SVG avatars, nickname persistence, and promo cards |
| [manifest.json](manifest.json) | PWA web app manifest |
| [sw.js](sw.js) | Offline-first service worker cache (`CACHE_NAME = "poggle-party-pwa-v62"`) |

## Testing Before Committing

Before committing or pushing any changes, run the self-contained static + headless Playwright E2E smoke test suite:

```bash
python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py
```

To run it against an already-running local server:

```bash
python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py --url http://127.0.0.1:8000
```

The suite verifies JavaScript syntax, `manifest.json` PWA fields, `sw.js` `CORE_ASSETS` parity, and 10 end-to-end headless Chromium scenarios covering every screen, modal, game mode, input method, results tab, reload persistence, and mobile (`390×844`) + desktop (`1280×800`) layout fit. See [AGENTS.md](AGENTS.md) and [.agents/skills/e2e-smoke-test/SKILL.md](.agents/skills/e2e-smoke-test/SKILL.md) for the full checklist and troubleshooting notes.

> **Service worker cache note:** When modifying any cached app asset (`index.html`, `styles.css`, `*.js`, `manifest.json`), bump `CACHE_NAME` in [sw.js](sw.js) so installed PWAs fetch the update.
