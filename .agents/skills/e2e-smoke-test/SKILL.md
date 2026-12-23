---
name: e2e-smoke-test
description: >-
  Run Poggle Party's static integrity checks and headless Playwright E2E smoke
  test suite before committing any changes, or whenever verifying that every
  page, modal, game mode, and core gameplay experience still works end-to-end.
---

# Poggle Party E2E Smoke Test

Run this workflow **before committing or pushing any changes** to confirm every
screen, modal, game mode, and core experience works without runtime errors.

## Quick Run

From the repository root:

```bash
python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py
```

By default, the script starts its own ephemeral HTTP server on `127.0.0.1:0` and
shuts it down when finished. To run against an already-running dev server:

```bash
python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py --url http://127.0.0.1:8000
```

Expected result: exit code `0`, `3/3` static checks passing, `11/11` E2E
scenarios passing, `0` page/console errors, and `0` failed local requests.

## What the Smoke Test Verifies

### Phase A — Static Integrity

| Check | Coverage |
| :--- | :--- |
| JS syntax | `node --check` on every root `*.js` file (`app.js`, `audio.js`, `avatars.js`, `data.js`, `engine.js`, `live-room.js`, `multiplayer.js`, `qr.js`, `storage.js`, `sw.js`) |
| PWA manifest | `manifest.json` parses cleanly and defines `name`, `short_name`, `start_url`, `display`, and non-empty `icons` |
| Service worker parity | Every local `./` script, stylesheet, and manifest in `index.html` appears in `sw.js` `CORE_ASSETS` and `app.js` `MODULAR_ASSETS`, every entry exists on disk, and `sw.js` bypasses non-allowlisted cross-origin APIs |

### Phase B — Headless Chromium E2E Scenarios

| # | Area | Verified Experience |
| :- | :--- | :--- |
| 1 | Boot & Lobby (`#screenLobby`) | Dictionary loads (>80,000 words), lobby visible, other screens hidden, `#start` button in viewport, no horizontal overflow (390×844), `app-booting` cleared & seasonal theme class applied |
| 2 | Lobby Mode Controls | Switching `Party`, `Survival`, and `Daily` toggles the right panels (including 7-day history in Daily and `#survivalDiffSection` 3-difficulty selector in Survival) |
| 3 | Lobby Modals | Help (`#helpModal`), Profile/Avatar (`#avatarPickerModal` nickname save + avatar pick), and Settings (`#settingsModal` SFX/chime toggles, sound/voice toggles, patch notes) |
| 4 | Achievements (`#screenAchievements`) | 120 total cards, 20 cards under each filter (`easy`, `difficult`, `grindy`, `silly`, `live`, `daily`), no horizontal overflow (390×844), back navigation |
| 5 | Party Gameplay (`#screenGame`) | 4×4 board with 16 tiles, 3-player roster, 0 dead tiles, swipe valid word, duplicate word warning, keyboard word submission, `Escape` clear, typing in mid-game modal input doesn't hijack board, 90° clockwise rotation, hint, pause/resume overlay, in-game menu |
| 6 | Scoreboard (`#screenScoreboard`) | 3-page tabs (`Results`, `Almost`, `Missed`), podium with nickname, mini-board path tracing, `Rematch` reusing exact board, `New Board`, exit to lobby |
| 7 | Survival Mode | Select `Hard` (`data-surv-skill="pro"`), Stage 1 renders 16 active tiles + 20 locked outer slots inside 6×6 grid, 0 dead tiles, escalating drain & decaying boost math, Stage 3 expansion, 3s blinking `.tile-swap-warn` pre-swap warning & clean swap with 0 dead tiles, `Hard` in scoreboard subline |
| 8 | Daily Puzzle | Daily lobby `#btnOpenDailyLeaderboard` & `#dailyLeaderboardModal` (Today/Yesterday tabs, no overflow), deterministic seeded 4×4 board matches `createSeededRng("poggle_daily_" + dateKey)`, swipe submission, scoreboard `#dailyRankCard`, `DailyLeaderboardUI.rankEntries` tie-break/Top-100 cap, `DailyLeaderboardUI.resolveWithProfiles` canonical UID name/avatar resolution, isolated Daily achievements + `evaluateDailyRank` check |
| 9 | Stats & Persistence (`#screenStats`) | Full page reload keeps saved nickname and match history; JSON export/import buttons absent; `party`, `survival`, `daily`, and `all` filters each return recorded rounds |
| 10 | Desktop & Large Boards | 1280×800 viewport with 5×5 (25 tiles) and 6×6 (36 tiles) Party boards, 0 dead tiles, no horizontal overflow |
| 11 | Live Play Multiplayer | `window.LiveParty` initializes and parses `?room=` / bare room codes; no sign-in UI or `#inputQrImage`; `#btnOpenPartyRoom` opens `#partyRoomModal` directly to `Join` tab with compact code/camera row + `#openRoomsList` and `✕` header button; `Host` tab shows Public/Private visibility toggle (defaults Public) + Create button with no overflow (390×844); `sortAndFilterOpenRooms` filters private/full/stale (>20 min) rooms and sorts silently by timezone proximity then recency; QR SVG `0°` & `90°` decode round-trip for `?room=K7M4XP`; deterministic `buildBotsForRound` (3-bot cap); Lobby Win Stars idempotency & tie award; Live Play achievement evaluation check (isolated, restores `localStorage`); second context deep link `?room=K7M4XP` strips URL param, opens `#partyPanelJoin`, pre-fills `#roomJoinInput`, and triggers `#avatarPickerModal` requiring a custom name (rejects `"You"`) |

## Manual / Visual Checks (for UI, CSS, or Audio Changes)

When modifying layout, styling, animations, or audio cues, also check:

- Visual spacing, typography, and seasonal decorations on mobile (~390×844) and desktop (~1280×800).
- Swipe SVG trail alignment across tiles and responsive board sizing during orientation/resize.
- Soft Keys vs. Creamy letter SFX, Chord vs. Minimal word chimes, and built-in British voiceover playback on a real browser with audio output.

## Service Worker Cache Checklist

Whenever editing `index.html`, `styles.css`, `app.js`, `storage.js`, `live-room.js`, `multiplayer.js`, `qr.js`, `engine.js`, `audio.js`,
`avatars.js`, `data.js`, `manifest.json`, or `firebase-applet-config.json`:

1. Bump `CACHE_NAME` in `sw.js` (e.g. `poggle-party-pwa-v64` → `v65`) and `APP_VERSION` in `app.js`.
2. Confirm any newly added local script/stylesheet/asset is listed in `sw.js`
   `CORE_ASSETS` and `app.js` `MODULAR_ASSETS` (enforced by Static Check 3).

## Troubleshooting

- **Missing Playwright**: Install with `pip install playwright && playwright install chromium` (already preinstalled on the project cloud VM).
- **Stale cached assets in a browser**: Bypass cache / unregister the service worker in DevTools, or bump `CACHE_NAME` in `sw.js`.
- **Offline / sandboxed Google Fonts TLS errors**: `smoke_test.py` intercepts `fonts.googleapis.com` and `fonts.gstatic.com` with empty CSS so third-party font network issues do not mask real app errors, while keeping same-origin request and JS error checks strict.
