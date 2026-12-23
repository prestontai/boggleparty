# Poggle Party — Agent Guidelines

## Mandatory Pre-Commit E2E Smoke Test

Before committing or pushing **any** changes to this repository, run the
self-contained static + headless Playwright E2E smoke test suite:

```bash
python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py
```

Require exit code `0` (`3/3` static checks, `11/11` E2E scenarios, zero
page/console errors, and zero failed local requests). If any check fails, fix the
issue and re-run before committing.

For the full coverage table, manual/visual UI & audio checklist, and
troubleshooting tips, activate the `e2e-smoke-test` skill at
`.agents/skills/e2e-smoke-test/SKILL.md`.

## Service Worker Cache Hygiene

When modifying any cached app asset (`index.html`, `styles.css`, `app.js`,
`storage.js`, `live-room.js`, `multiplayer.js`, `qr.js`, `engine.js`,
`audio.js`, `avatars.js`, `data.js`, `manifest.json`, `firebase-applet-config.json`):

- Bump `CACHE_NAME` in `sw.js` (and `APP_VERSION` in `app.js`) so installed PWAs pick up updates.
- Keep `CORE_ASSETS` in `sw.js` and `MODULAR_ASSETS` in `app.js` in sync with all local `./` script, stylesheet,
  and manifest references in `index.html` (verified automatically by
  `smoke_test.py`).

## Visual & Audio Verification

For layout, CSS, animation, or audio changes, supplement `smoke_test.py` with a
visual check on mobile (`390×844`) and desktop (`1280×800`) viewports and verify
sound/voiceover behavior (see `.agents/skills/e2e-smoke-test/SKILL.md`).

## Git Workflow

- Work on feature branches and open pull requests against `main` (do not push
  directly to `main`).
