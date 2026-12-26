#!/usr/bin/env python3
"""Self-contained static + headless Playwright E2E smoke test for Poggle Party.

Usage:
    python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py
    python3 .agents/skills/e2e-smoke-test/scripts/smoke_test.py --url http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import re
import socketserver
import subprocess
import sys
import threading
import traceback
from pathlib import Path
from typing import Iterable
from urllib.parse import urlparse


def find_repo_root() -> Path:
    script_dir = Path(__file__).resolve().parent
    # .agents/skills/e2e-smoke-test/scripts -> repo root is 4 levels up
    candidate = script_dir.parents[3]
    if (candidate / "index.html").is_file() and (candidate / "sw.js").is_file():
        return candidate
    cwd = Path.cwd().resolve()
    if (cwd / "index.html").is_file() and (cwd / "sw.js").is_file():
        return cwd
    raise RuntimeError(f"Could not locate Poggle Party repo root from {script_dir} or {cwd}")


def run_static_checks(repo_root: Path) -> None:
    print("== Phase A: Static Integrity Checks ==")

    # 1. JavaScript syntax checks
    js_files = sorted(p for p in repo_root.glob("*.js") if p.is_file())
    if not js_files:
        raise AssertionError(f"No root *.js files found in {repo_root}")
    for js_file in js_files:
        res = subprocess.run(
            ["node", "--check", str(js_file)],
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode != 0:
            raise AssertionError(f"node --check failed for {js_file.name}:\n{res.stderr or res.stdout}")
    print(f"PASS [Static 1/3]: node --check passed for {len(js_files)} JS files ({', '.join(p.name for p in js_files)})")

    # 2. manifest.json required PWA fields
    manifest_path = repo_root / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for key in ("name", "short_name", "start_url", "display"):
        assert manifest.get(key), f"manifest.json missing non-empty '{key}'"
    icons = manifest.get("icons")
    assert isinstance(icons, list) and len(icons) > 0, "manifest.json must have non-empty 'icons' array"
    print("PASS [Static 2/3]: manifest.json valid with required PWA keys")

    # 3. sw.js CORE_ASSETS parity with index.html local scripts/stylesheets & disk files
    sw_text = (repo_root / "sw.js").read_text(encoding="utf-8")
    core_match = re.search(r"const\s+CORE_ASSETS\s*=\s*\[(.*?)\];", sw_text, re.DOTALL)
    assert core_match, "Could not parse CORE_ASSETS array in sw.js"
    core_assets = re.findall(r'["\']([^"\']+)["\']', core_match.group(1))
    assert core_assets, "CORE_ASSETS in sw.js is empty"

    core_set = set(core_assets)
    for asset in core_assets:
        if asset == "./":
            continue
        asset_path = asset.split("?", 1)[0].split("#", 1)[0]
        rel = asset_path[2:] if asset_path.startswith("./") else asset_path.lstrip("/")
        assert (repo_root / rel).is_file(), f"sw.js CORE_ASSETS entry '{asset}' missing on disk at {repo_root / rel}"

    index_html = (repo_root / "index.html").read_text(encoding="utf-8")
    app_js = (repo_root / "app.js").read_text(encoding="utf-8")
    sw_ver_match = re.search(r'const\s+CACHE_NAME\s*=\s*"poggle-party-pwa-(v\d+)"', sw_text)
    app_ver_match = re.search(r'const\s+APP_VERSION\s*=\s*"(v\d+)"', app_js)
    badge_ver_match = re.search(r'id="settingsVersionBadge"[^>]*>(v\d+)<', index_html)
    assert sw_ver_match and app_ver_match and badge_ver_match, (
        "Could not parse version strings in sw.js / app.js / index.html"
    )
    assert sw_ver_match.group(1) == app_ver_match.group(1) == badge_ver_match.group(1), (
        f"Version mismatch: sw.js={sw_ver_match.group(1)}, app.js={app_ver_match.group(1)}, badge={badge_ver_match.group(1)}"
    )
    cur_ver = app_ver_match.group(1)

    local_scripts_full = re.findall(r'<script[^>]+src=["\'](\./[^"\'#]+)["\']', index_html)
    local_styles_full = re.findall(r'<link[^>]+rel=["\']stylesheet["\'][^>]+href=["\'](\./[^"\'#]+)["\']', index_html)
    local_styles_full += re.findall(r'<link[^>]+href=["\'](\./[^"\'#]+)["\'][^>]+rel=["\']stylesheet["\']', index_html)
    local_manifests_full = re.findall(r'<link[^>]+rel=["\']manifest["\'][^>]+href=["\'](\./[^"\'#]+)["\']', index_html)
    for ver_ref in sorted(set(local_scripts_full + local_styles_full)):
        assert ver_ref.endswith(f"?v={cur_ver}"), (
            f"Local CSS/JS asset in index.html must be version-stamped with '?v={cur_ver}', got '{ver_ref}'"
        )

    referenced_full = sorted(set(local_scripts_full + local_styles_full + local_manifests_full))
    missing_from_sw = [ref for ref in referenced_full if ref not in core_set]
    assert not missing_from_sw, f"Local assets in index.html missing exact URL in sw.js CORE_ASSETS: {missing_from_sw}"
    assert "isCacheableExternalRequest" in sw_text and "isSameOrigin" in sw_text, (
        "sw.js must bypass non-allowlisted cross-origin APIs (Firestore / Firebase Auth)"
    )
    assert 'url.searchParams.has("nocache")' in sw_text and 'url.searchParams.has("v")' not in sw_text, (
        "sw.js must bypass 'nocache' (not 'v') so ?v=<version> assets cache offline"
    )

    referenced = sorted(set(ref.split("?", 1)[0] for ref in referenced_full))
    mod_match = re.search(r"const\s+MODULAR_ASSETS\s*=\s*\[(.*?)\];", app_js, re.DOTALL)
    assert mod_match, "Could not parse MODULAR_ASSETS array in app.js"
    mod_assets = set(re.findall(r'["\']([^"\']+)["\']', mod_match.group(1)))
    missing_from_mod = [ref for ref in referenced if ref not in mod_assets]
    assert not missing_from_mod, f"Local assets in index.html missing from app.js MODULAR_ASSETS: {missing_from_mod}"
    assert "SKIP_WAITING" in sw_text and "self.skipWaiting()" in sw_text, "sw.js must activate on SKIP_WAITING message"
    assert "AUDIO_CACHE_NAME" in sw_text and "k !== AUDIO_CACHE_NAME" in sw_text, (
        "sw.js must maintain and preserve persistent AUDIO_CACHE_NAME on activate"
    )
    audio_mp3s = list((repo_root / "audio").glob("*.mp3"))
    assert len(audio_mp3s) == 23, f"Expected 23 binary MP3 files in audio/, found {len(audio_mp3s)}"
    assert (repo_root / "live-room.js").read_text(encoding="utf-8").find("QR Image") == -1, (
        "Stale 'QR Image' fallback text should be removed from live-room.js"
    )
    for meta_needle in (
        'name="description"',
        'property="og:title"',
        'property="og:locale"',
        'property="og:image"',
        'property="og:image:secure_url"',
        'property="og:image:type"',
        'property="og:image:width"',
        'property="og:image:height"',
        'rel="apple-touch-icon"',
        'rel="icon"',
    ):
        assert meta_needle in index_html, f"index.html missing required share/icon tag: {meta_needle}"
    icon_refs = set(re.findall(r'href=["\'](\./icons/[^"\'?#]+)["\']', index_html))
    icon_refs.update(
        ic.get("src", "") for ic in icons if isinstance(ic, dict) and str(ic.get("src", "")).startswith("./icons/")
    )
    icon_refs.add("./icons/og-card-v2.jpg")
    for iref in sorted(icon_refs):
        rel = iref[2:]
        assert (repo_root / rel).is_file(), f"Icon/share asset '{iref}' missing on disk at {repo_root / rel}"
    og_size = (repo_root / "icons/og-card-v2.jpg").stat().st_size
    assert og_size < 300_000, f"icons/og-card-v2.jpg must be <300KB for Messenger/WhatsApp previews, got {og_size} bytes"
    rules_text = (repo_root / "firestore.rules").read_text(encoding="utf-8")
    assert "canJoinPlayingRoom" in rules_text, "firestore.rules must define canJoinPlayingRoom for mid-round joins"
    assert "match /saves/{playerUid}" in rules_text and "isValidSave" in rules_text, (
        "firestore.rules must protect /saves/{playerUid} with isValidSave"
    )
    assert "match /suggestions/{suggestionId}" in rules_text and "isValidSuggestion" in rules_text, (
        "firestore.rules must protect /suggestions/{suggestionId} with isValidSuggestion"
    )
    assert "data.status == 'new'" in rules_text, (
        "firestore.rules must enforce data.status == 'new' on suggestion create"
    )
    mp_text = (repo_root / "multiplayer.js").read_text(encoding="utf-8")
    assert 'status: "new"' in mp_text, (
        "multiplayer.js must write status: \"new\" when submitting suggestions"
    )
    print(f"PASS [Static 3/3]: sw.js CORE_ASSETS & app.js MODULAR_ASSETS cover all {len(referenced)} local index.html refs + API bypass guard + 23 audio MP3s + {len(icon_refs)} icon/share assets present")


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A002
        pass


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def start_ephemeral_server(repo_root: Path) -> tuple[ThreadingHTTPServer, threading.Thread, str]:
    handler = functools.partial(QuietHandler, directory=str(repo_root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread, f"http://127.0.0.1:{port}"


def is_hidden(page, selector: str) -> bool:
    return bool(page.locator(selector).evaluate("el => el.classList.contains('hidden')"))


def assert_visible(page, selector: str, label: str = "") -> None:
    loc = page.locator(selector)
    assert loc.is_visible(), f"Expected visible: {selector} {label}".strip()


def assert_hidden(page, selector: str, label: str = "") -> None:
    assert is_hidden(page, selector) or not page.locator(selector).is_visible(), (
        f"Expected hidden: {selector} {label}".strip()
    )


def assert_no_overflow(page, label: str) -> None:
    metrics = page.evaluate(
        "() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })"
    )
    assert metrics["scrollWidth"] <= metrics["innerWidth"] + 1, (
        f"Horizontal overflow in {label}: scrollWidth={metrics['scrollWidth']} > innerWidth={metrics['innerWidth']}"
    )


def assert_in_viewport(page, selector: str, label: str) -> None:
    box = page.locator(selector).bounding_box()
    assert box is not None, f"Element {selector} has no bounding box ({label})"
    vp = page.viewport_size
    assert vp is not None
    assert box["x"] >= -2 and box["y"] >= -2, f"{selector} clipped top/left in {label}: {box}"
    assert box["x"] + box["width"] <= vp["width"] + 2, f"{selector} overflows right in {label}: {box} vs {vp}"
    assert box["y"] + box["height"] <= vp["height"] + 2, f"{selector} overflows bottom in {label}: {box} vs {vp}"


def swipe_path(page, indices: Iterable[int]) -> None:
    pts = []
    for idx in indices:
        box = page.locator(f'.poggle-tile[data-idx="{idx}"]').bounding_box()
        assert box is not None, f"Missing bounding box for tile data-idx={idx}"
        pts.append((box["x"] + box["width"] / 2, box["y"] + box["height"] / 2))
    assert len(pts) >= 2, "Swipe path must contain at least 2 tiles"
    page.mouse.move(pts[0][0], pts[0][1])
    page.mouse.down()
    for x, y in pts[1:]:
        page.mouse.move(x, y, steps=4)
    page.mouse.up()


def pick_solved_word(page, *, exclude_words: set[str] | None = None, no_q: bool = False) -> tuple[str, list[int]]:
    exclude = list(exclude_words or set())
    result = page.evaluate(
        """({ exclude, noQ }) => {
          const excl = new Set(exclude);
          for (const [word, path] of State.solvedWords.entries()) {
            if (excl.has(word)) continue;
            if (noQ && word.includes('q')) continue;
            if (path && path.length >= 2) return { word, path };
          }
          return null;
        }""",
        {"exclude": exclude, "noQ": no_q},
    )
    assert result is not None, f"Could not find suitable solved word (no_q={no_q}, exclude={exclude})"
    return result["word"], result["path"]


def rotate_90_cw(board: list[str], size: int) -> list[str]:
    rotated = [""] * (size * size)
    for r in range(size):
        for c in range(size):
            rotated[c * size + (size - 1 - r)] = board[r * size + c]
    return rotated


def extract_round_count(text: str) -> int:
    m = re.search(r"(\d+)", text)
    assert m, f"Expected numeric round count in '{text}'"
    return int(m.group(1))


def wait_for_app_ready(page) -> None:
    page.wait_for_function(
        "() => typeof Dictionary !== 'undefined' && Dictionary.isReady() === true",
        timeout=15000,
    )


def run_e2e_checks(base_url: str) -> None:
    from playwright.sync_api import sync_playwright

    base_url = base_url.rstrip("/")
    parsed_base = urlparse(base_url)
    origin_prefix = f"{parsed_base.scheme}://{parsed_base.netloc}"

    page_errors: list[str] = []
    app_console_errors: list[str] = []
    local_failed_requests: list[str] = []

    print(f"\n== Phase B: Headless Chromium E2E Smoke Suite ({base_url}) ==")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(viewport={"width": 390, "height": 844})
            context.route(
                re.compile(r"^https?://fonts\.(googleapis|gstatic)\.com/"),
                lambda route: route.fulfill(status=200, content_type="text/css", body=""),
            )
            context.route(
                re.compile(r"^https?://(firestore|identitytoolkit|securetoken)\.googleapis\.com/"),
                lambda route: route.abort(),
            )
            page = context.new_page()
            page.set_default_timeout(10000)

            page.on("pageerror", lambda err: page_errors.append(str(err)))

            def on_console(msg) -> None:
                if msg.type != "error":
                    return
                loc = msg.location or {}
                loc_url = loc.get("url") or ""
                if loc_url.startswith(("http://", "https://")) and not loc_url.startswith(origin_prefix):
                    return
                app_console_errors.append(f"{msg.text} (url={loc_url})")

            def on_request_failed(req) -> None:
                if req.url.startswith(origin_prefix):
                    local_failed_requests.append(f"FAILED {req.url}: {req.failure}")

            def on_response(resp) -> None:
                if resp.url.startswith(origin_prefix) and resp.status >= 400:
                    local_failed_requests.append(f"HTTP {resp.status} {resp.url}")

            page.on("console", on_console)
            page.on("requestfailed", on_request_failed)
            page.on("response", on_response)

            # 1. Boot & Lobby
            page.goto(f"{base_url}/index.html", wait_until="domcontentloaded")
            wait_for_app_ready(page)
            dict_count = page.evaluate("() => Dictionary.count()")
            assert dict_count > 80000, f"Expected >80,000 dictionary words, got {dict_count}"
            assert_visible(page, "#screenLobby")
            for hidden_scr in ("#screenGame", "#screenScoreboard", "#screenStats", "#screenAchievements"):
                assert_hidden(page, hidden_scr)
            assert_visible(page, "#appHeader")
            assert page.locator("#btnHeaderLobby").count() == 0, "Expected #btnHeaderLobby removed"
            assert_visible(page, "#btnStartGame")
            assert_in_viewport(page, "#btnStartGame", "lobby mobile")
            assert_no_overflow(page, "lobby mobile")
            modal_parents_ok = page.evaluate(
                """() => {
                  const ids = ["helpModal", "settingsModal", "avatarPickerModal", "gameMenuModal",
                    "partyRoomModal", "leaveRoomConfirmModal", "dailyEndConfirmModal", "dailyLeaderboardModal"];
                  return ids.every(id => {
                    const el = document.getElementById(id);
                    return !!el && el.parentElement === document.body;
                  });
                }"""
            )
            assert modal_parents_ok, "Expected all 8 modals to be direct children of document.body (outside <main>)"
            boot_theme = page.evaluate(
                """() => {
                  const booting = document.documentElement.classList.contains("app-booting");
                  const active = getSeasonalThemeForToday();
                  const engineActive = ThemeEngine.getActiveThemeId();
                  const hasTheme = active === "classic" || document.body.classList.contains("theme-" + active);
                  return { booting, active, engineActive, hasTheme };
                }"""
            )
            assert not boot_theme["booting"], "Expected app-booting class cleared after boot"
            assert boot_theme["engineActive"] == boot_theme["active"], f"ThemeEngine mismatch: {boot_theme}"
            assert boot_theme["hasTheme"], f"Expected seasonal theme class applied: {boot_theme}"
            assert_hidden(page, "#swUpdateBanner")
            page.evaluate("() => SwUpdater.showBanner()")
            assert_visible(page, "#swUpdateBanner")
            assert_no_overflow(page, "lobby with update banner mobile")
            page.evaluate("() => document.getElementById('swUpdateBanner').classList.add('hidden')")
            cold_audio_reqs = page.evaluate(
                "() => performance.getEntriesByType('resource').filter(r => r.name.includes('/audio/')).map(r => r.name)"
            )
            assert len(cold_audio_reqs) == 0, f"Expected 0 /audio/ fetches on cold boot, got: {cold_audio_reqs}"
            print(f"PASS [1/11]: Boot & Lobby (Dictionary: {dict_count:,} words, theme='{boot_theme['active']}', 0 cold audio fetches, no overflow)")

            # 2. Lobby Mode Controls (Party / Survival / Daily)
            assert_visible(page, "#dailyUnplayedDot")
            assert_visible(page, "#btnLobbyLivePlay")
            assert page.evaluate("() => document.getElementById('lobbyMiddleSlot').classList.contains('mode-party')"), "Expected mode-party on #lobbyMiddleSlot in solo Party"
            mode_y_party = page.locator("#modeGroup").bounding_box()["y"]
            page.click('#modeGroup [data-mode="daily"]')
            mode_y_daily = page.locator("#modeGroup").bounding_box()["y"]
            assert abs(mode_y_daily - mode_y_party) <= 2, f"Expected #modeGroup anchored in Daily (party={mode_y_party}, daily={mode_y_daily})"
            assert_visible(page, "#dailyUnplayedDot")
            assert_hidden(page, "#btnLobbyLivePlay")
            assert page.evaluate("() => !document.getElementById('lobbyMiddleSlot').classList.contains('mode-party')"), "Expected mode-party removed in Daily"
            # Returning player with yesterday's streak & today unplayed: streak badge removed, only unplayed dot shows
            assert page.locator("#dailyStreakBadge").count() == 0, "Expected #dailyStreakBadge removed from Daily button"
            unplayed_dot_check = page.evaluate(
                """() => {
                    const yKey = DailyStore.getPast7DateKeys()[5];
                    localStorage.setItem('poggle_daily_meta_v1', JSON.stringify({
                        streak: 3, bestStreak: 3, lastDate: yKey,
                        days: { [yKey]: { firstScore: 50, bestScore: 50, words: 14, longest: 'apple' } }
                    }));
                    DailyStore.renderLobbyBadge();
                    const dot = document.getElementById('dailyUnplayedDot');
                    const dotVisible = !!dot && !dot.classList.contains('hidden');
                    localStorage.removeItem('poggle_daily_meta_v1');
                    DailyStore.renderLobbyBadge();
                    return dotVisible;
                }"""
            )
            assert unplayed_dot_check, "Expected #dailyUnplayedDot visible when yesterday played and today unplayed"
            assert_visible(page, "#dailySummaryPanel")
            assert_visible(page, "#dailyUnplayedView")
            assert_hidden(page, "#dailyCompletedView")
            assert_hidden(page, "#survivalSummaryPanel")
            assert_hidden(page, "#btnOpenDailyLeaderboard")
            assert_hidden(page, "#gridMinLenSection")
            assert_hidden(page, "#timerSection")
            assert_hidden(page, "#partyPlayersSection")
            assert_hidden(page, "#survivalDiffSection")
            assert page.locator("#dailyPanelTodayStatus").count() == 0, "Expected #dailyPanelTodayStatus removed"
            unplayed_text = page.locator("#dailyUnplayedView").text_content() or ""
            for token in ("4×4", "90s", "3+"):
                assert token in unplayed_text, f"Expected '{token}' in #dailyUnplayedView, got '{unplayed_text}'"
            assert (page.locator("#btnStartGame").text_content() or "").strip() == "PLAY DAILY PUZZLE", "Expected PLAY DAILY PUZZLE CTA when unplayed"

            page.click('#modeGroup [data-mode="survival"]')
            mode_y_surv = page.locator("#modeGroup").bounding_box()["y"]
            assert abs(mode_y_surv - mode_y_party) <= 2, f"Expected #modeGroup anchored in Survival (party={mode_y_party}, surv={mode_y_surv})"
            assert_hidden(page, "#dailySummaryPanel")
            assert_hidden(page, "#btnLobbyLivePlay")
            assert page.evaluate("() => !document.getElementById('lobbyMiddleSlot').classList.contains('mode-party')"), "Expected mode-party removed in Survival"
            assert_visible(page, "#survivalSummaryPanel")
            assert_visible(page, "#gridMinLenSection")
            assert_hidden(page, "#gridPickerCol")
            assert_visible(page, "#minLenPickerCol")
            assert page.evaluate("() => document.getElementById('minLenPickerCol').classList.contains('col-span-2')"), "Expected col-span-2 on #minLenPickerCol in Survival"
            assert_hidden(page, "#timerSection")
            assert_hidden(page, "#partyPlayersSection")
            assert_visible(page, "#survivalDiffSection")
            assert page.locator("#survivalDiffGroup button").count() == 3, "Expected 3 survival difficulty buttons"
            assert (page.locator("#btnStartGame").text_content() or "").strip() == "START SURVIVAL", "Expected START SURVIVAL CTA"
            page.click('#survivalDiffGroup [data-surv-skill="casual"]')
            assert "Easy" in (page.locator("#survivalTierDesc").text_content() or ""), "Expected Easy description in #survivalTierDesc"
            page.click('#survivalDiffGroup [data-surv-skill="pro"]')
            assert "Hard" in (page.locator("#survivalTierDesc").text_content() or ""), "Expected Hard description in #survivalTierDesc"
            page.click('#survivalDiffGroup [data-surv-skill="sharp"]')
            assert "Med" in (page.locator("#survivalTierDesc").text_content() or ""), "Expected Med description in #survivalTierDesc"
            assert_no_overflow(page, "survival lobby mobile")

            # Verify compact iPhone SE (375x667) Survival lobby fits cleanly without overflow
            page.set_viewport_size({"width": 375, "height": 667})
            page.wait_for_timeout(120)
            assert_in_viewport(page, "#btnStartGame", "survival lobby 375x667")
            assert_no_overflow(page, "survival lobby 375x667")
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(120)

            page.click('#modeGroup [data-mode="party"]')
            assert_hidden(page, "#dailySummaryPanel")
            assert_hidden(page, "#survivalSummaryPanel")
            assert_visible(page, "#gridMinLenSection")
            assert_visible(page, "#gridPickerCol")
            assert page.evaluate("() => !document.getElementById('minLenPickerCol').classList.contains('col-span-2')"), "Expected col-span-2 removed in Party"
            assert_visible(page, "#timerSection")
            assert_visible(page, "#partyPlayersSection")
            assert_visible(page, "#btnLobbyLivePlay")
            assert page.evaluate("() => document.getElementById('lobbyMiddleSlot').classList.contains('mode-party')"), "Expected mode-party restored in Party"
            assert_hidden(page, "#survivalDiffSection")
            assert (page.locator("#btnStartGame").text_content() or "").strip() == "START ROUND", "Expected START ROUND CTA in Party"
            for vw, vh in ((375, 667), (430, 932), (390, 844)):
                page.set_viewport_size({"width": vw, "height": vh})
                page.wait_for_timeout(100)
                assert_in_viewport(page, "#btnStartGame", f"party lobby {vw}x{vh}")
                assert_no_overflow(page, f"party lobby {vw}x{vh}")
            page.click("#btnLobbyLivePlay")
            assert_visible(page, "#partyRoomModal")
            page.click("#btnClosePartyRoom")
            assert_hidden(page, "#partyRoomModal")
            print("PASS [2/11]: Lobby Mode Controls (Party / Survival / Daily)")

            # 3. Lobby Modals (Help, Profile/Avatar, Settings)
            page.click("#btnOpenHelp")
            assert_visible(page, "#helpModal")
            help_text = (page.locator("#helpModal").text_content() or "")
            assert "Live Play" in help_text and "emoji reactions" in help_text.lower(), (
                f"Expected Live Play guide in #helpModal, got: {help_text[:200]}"
            )
            page.locator("#suggestionBoxCard").scroll_into_view_if_needed()
            assert_visible(page, "#suggestionBoxCard")
            assert_visible(page, "#suggestionInput")
            assert_visible(page, "#suggestionCharCount")
            assert_visible(page, "#btnSendSuggestion")
            assert page.locator("#suggestionInput").get_attribute("maxlength") == "150", "Expected maxlength=150 on #suggestionInput"
            assert page.locator("#btnSendSuggestion").is_disabled(), "Expected Send disabled when suggestion is empty"
            assert (page.locator("#suggestionCharCount").text_content() or "").strip() == "0 / 150", "Expected initial counter 0 / 150"
            suggestion_ok = page.evaluate(
                """async () => {
                  const inp = document.getElementById("suggestionInput");
                  const cnt = document.getElementById("suggestionCharCount");
                  const btn = document.getElementById("btnSendSuggestion");
                  const st = document.getElementById("suggestionStatus");
                  const orig = window.LiveParty && window.LiveParty.submitSuggestion;
                  let captured = null;
                  try {
                    if (window.LiveParty) {
                      window.LiveParty.submitSuggestion = async (payload) => {
                        captured = payload;
                        return { ok: true, uid: "u-test" };
                      };
                    }
                    inp.value = "x".repeat(170);
                    inp.dispatchEvent(new Event("input", { bubbles: true }));
                    const clampedLen = inp.value.length;
                    const maxCls = cnt.classList.contains("suggestion-counter-max");
                    const maxTxt = (cnt.textContent || "").trim();
                    const btnEnabled = !btn.disabled;
                    btn.click();
                    await new Promise((r) => setTimeout(r, 80));
                    const sentOk = !!captured && captured.text.length === 150;
                    const cleared = inp.value === "" && (cnt.textContent || "").trim() === "0 / 150" && btn.disabled;
                    const hasSentMsg = (st.textContent || "").includes("Sent");
                    return { ok: clampedLen === 150 && maxCls && maxTxt === "150 / 150" && btnEnabled && sentOk && cleared && hasSentMsg, clampedLen, maxCls, maxTxt, btnEnabled, sentOk, cleared, hasSentMsg };
                  } finally {
                    if (window.LiveParty && orig) window.LiveParty.submitSuggestion = orig;
                    inp.value = "";
                    inp.dispatchEvent(new Event("input", { bubbles: true }));
                  }
                }"""
            )
            assert suggestion_ok.get("ok"), f"Suggestion Box check failed: {suggestion_ok}"
            page.click("#btnCloseHelp")
            assert_hidden(page, "#helpModal")

            # Verify popstate closes topmost modal (#leaveRoomConfirmModal before #partyRoomModal, and #dailyLeaderboardModal)
            page.evaluate(
                """() => {
                  document.getElementById('partyRoomModal').classList.remove('hidden');
                  document.getElementById('leaveRoomConfirmModal').classList.remove('hidden');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }"""
            )
            assert_hidden(page, "#leaveRoomConfirmModal")
            assert_visible(page, "#partyRoomModal")
            page.evaluate("() => window.dispatchEvent(new PopStateEvent('popstate'))")
            assert_hidden(page, "#partyRoomModal")
            page.evaluate(
                """() => {
                  document.getElementById('dailyLeaderboardModal').classList.remove('hidden');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }"""
            )
            assert_hidden(page, "#dailyLeaderboardModal")

            page.click("#btnOpenAvatarPicker")
            assert_visible(page, "#avatarPickerModal")
            page.fill("#nicknameInput", "SmokeTest")
            page.click("#btnSaveNickname")
            # Saving nickname auto-closes #avatarPickerModal (avatars.js:233)
            assert_hidden(page, "#avatarPickerModal")
            assert page.locator("#lobbyAvatarLabel").inner_text().strip() == "SmokeTest", (
                f"Expected lobby nickname 'SmokeTest', got '{page.locator('#lobbyAvatarLabel').inner_text()}'"
            )

            # Reopen and click a non-active avatar (selecting an avatar also auto-closes modal, avatars.js:273)
            page.click("#btnOpenAvatarPicker")
            assert_visible(page, "#avatarPickerModal")
            assert page.locator("#avatarPickerGrid [data-avatar-id]").count() == 9, "Expected 9 avatars in #avatarPickerGrid"
            blooper_btn = page.locator('#avatarPickerGrid [data-avatar-id="blooper"]')
            assert blooper_btn.count() == 1 and "Blooper" in (blooper_btn.text_content() or ""), "Expected Blooper avatar option"
            assert blooper_btn.locator('img[src^="data:image/jpeg;base64,"]').count() == 1, "Expected embedded JPEG data URI for Blooper avatar"
            hamster_btn = page.locator('#avatarPickerGrid [data-avatar-id="hamster"]')
            assert hamster_btn.count() == 1 and "Hamster" in (hamster_btn.text_content() or ""), "Expected Hamster avatar option"
            assert page.locator('#avatarPickerGrid [data-avatar-id="mochi_cat"]').count() == 0, "Expected mochi_cat removed from avatar picker"
            assert page.evaluate('() => AvatarStore.getSvgById("mochi_cat") === AvatarStore.getSvgById("shiba_pup")'), (
                "Expected retired mochi_cat ID to fall back to default shiba_pup SVG"
            )
            assert_no_overflow(page, "avatar picker modal mobile")
            other_avatar = page.locator("#avatarPickerGrid [data-avatar-id]:not(.avatar-opt-active)").first
            assert other_avatar.count() == 1, "Expected at least one non-active avatar option"
            other_id = other_avatar.get_attribute("data-avatar-id")
            other_avatar.click()
            assert_visible(page, "#avatarPickerModal")
            assert "avatar-opt-active" in (page.locator(f'#avatarPickerGrid [data-avatar-id="{other_id}"]').get_attribute("class") or ""), "Expected clicked avatar to gain .avatar-opt-active"
            page.click("#btnSaveNickname")
            assert_hidden(page, "#avatarPickerModal")
            assert page.locator("#lobbyAvatarLabel").inner_text().strip() == "SmokeTest", (
                f"Expected lobby nickname 'SmokeTest' preserved, got '{page.locator('#lobbyAvatarLabel').inner_text()}'"
            )

            page.click("#btnOpenSettings")
            assert_visible(page, "#settingsModal")
            page.click('#settingsSfxStyleGroup [data-sfx-style="creamy"]')
            page.click('#settingsSfxStyleGroup [data-sfx-style="classic"]')
            page.click('#settingsChimeModeGroup [data-chime-mode="minimal"]')
            page.click('#settingsChimeModeGroup [data-chime-mode="chord"]')
            page.click("#settingsBtnSound")
            assert "opacity-50-compat" in (page.locator("#settingsSfxStyleGroup").get_attribute("class") or ""), "Expected SFX group dimmed when Sound is off"
            page.click("#settingsBtnSound")
            assert "opacity-50-compat" not in (page.locator("#settingsSfxStyleGroup").get_attribute("class") or ""), "Expected SFX group undimmed when Sound is on"
            page.click("#settingsBtnVoice")
            page.click("#settingsBtnVoice")
            page.click("#settingsBtnHaptics")
            assert "Off" in (page.locator("#settingsBtnHaptics").text_content() or ""), "Expected Haptics: Off"
            page.click("#settingsBtnTheme")
            assert "Classic" in (page.locator("#settingsBtnTheme").text_content() or ""), "Expected Theme: Classic"
            page.click("#btnTogglePatchNotes")
            assert_visible(page, "#patchNotesPanel")
            assert page.locator("#patchNotesPanel").inner_text().strip() != "", "Patch notes panel is empty"
            page.click("#btnCloseSettings")
            assert_hidden(page, "#settingsModal")
            print("PASS [3/11]: Lobby Modals (Help, Profile/Avatar, Settings)")

            # 4. Achievements Screen
            page.click("#btnLobbyOpenAch")
            assert_visible(page, "#screenAchievements")
            assert_visible(page, "#btnAchBack")
            assert page.locator("#achievementsGrid > *").count() == 120, "Expected 120 achievements in 'all' view"
            assert_no_overflow(page, "achievements screen mobile")
            for cat in ("easy", "difficult", "grindy", "silly", "live", "daily"):
                btn = page.locator(f'#achFilterGroup [data-afilter="{cat}"]')
                btn.evaluate("el => el.scrollIntoView({ inline: 'center', block: 'nearest' })")
                btn.click()
                cnt = page.locator("#achievementsGrid > *").count()
                assert cnt == 20, f"Expected 20 achievements in '{cat}' filter, got {cnt}"
            all_btn = page.locator('#achFilterGroup [data-afilter="all"]')
            all_btn.evaluate("el => el.scrollIntoView({ inline: 'center', block: 'nearest' })")
            all_btn.click()
            assert page.locator("#achievementsGrid > *").count() == 120, "Expected 120 achievements after reset to 'all'"
            page.click("#btnAchBack")
            assert_visible(page, "#screenLobby")
            print("PASS [4/11]: Achievements Screen (120 total, 20 per category filter)")

            # 5. Party Mode Full Gameplay Loop
            page.click('#modeGroup [data-mode="party"]')
            page.click('#gridGroup [data-grid="4"]')
            page.click('#minLenGroup [data-minlen="3"]')
            page.click('#timerGroup [data-time="90"]')
            page.click('#playerCountGroup [data-players="3"]')
            page.click('#botSkillGroup [data-skill="sharp"]')
            page.click("#btnStartGame")

            assert_visible(page, "#screenGame")
            assert_hidden(page, "#appHeader")
            assert_visible(page, "#partyFeedCard")
            assert_hidden(page, "#soloHudScore")
            assert_hidden(page, "#soloHudWords")
            assert page.locator("#partyRoster > *").count() == 3, "Expected 3 players in #partyRoster"
            assert_hidden(page, "#survivalStrip")
            assert page.locator(".poggle-tile").count() == 16, "Expected 16 tiles on 4x4 Party board"
            solved_count = page.evaluate("() => State.solvedWords.size")
            dead_count = page.evaluate("() => getDeadTileIndices(State.solvedWords, 16, State.board).length")
            assert solved_count >= 10, f"Expected >=10 solved words, got {solved_count}"
            assert dead_count == 0, f"Expected 0 dead tiles, got {dead_count}"
            # Wait for the 0.42s diceRattle entrance animation on #boardWrap to settle before measuring bounds
            page.evaluate("() => Promise.all((document.getElementById('boardWrap')?.getAnimations() || []).map(a => a.finished.catch(() => {})))")
            assert_no_overflow(page, "party gameplay mobile")
            assert_in_viewport(page, "#boardWrap", "party gameplay mobile")

            # Swipe valid word
            word1, path1 = pick_solved_word(page)
            swipe_path(page, path1)
            assert page.evaluate("w => State.foundSet.has(w) && State.foundWords.length === 1", word1), (
                f"Swipe failed to submit valid word '{word1}'"
            )

            # Duplicate word check
            swipe_path(page, path1)
            assert page.evaluate("() => State.foundWords.length === 1"), "Duplicate word incremented foundWords"
            toast_text = page.locator("#feedbackToast").inner_text().lower()
            assert "already found" in toast_text, f"Expected duplicate feedback, got '{toast_text}'"

            # Keyboard word submission (exclude words with 'q' to avoid Qu auto-expansion)
            word2, _ = pick_solved_word(page, exclude_words={word1}, no_q=True)
            page.keyboard.type(word2)
            live_text = page.locator("#liveWordText").inner_text().strip()
            assert live_text != "", f"Expected #liveWordText non-empty after typing '{word2}'"
            page.keyboard.press("Enter")
            assert page.evaluate("w => State.foundSet.has(w) && State.foundWords.length === 2", word2), (
                f"Keyboard Enter failed to submit valid word '{word2}'"
            )

            # Keyboard clear
            single_char = page.evaluate("() => State.board.find(t => t && t.length === 1)")
            assert single_char, "Expected a single-letter tile for Escape clear check"
            page.keyboard.type(single_char.lower())
            page.keyboard.press("Escape")
            assert page.evaluate("() => State.selectedPath.length === 0"), "Escape did not clear selectedPath"

            # #gameAvatarBadge is non-interactive mid-game; typing inside modal input must not hijack board selection
            page.click("#gameAvatarBadge")
            assert_hidden(page, "#avatarPickerModal")
            page.evaluate("() => AvatarStore.openModal()")
            assert_visible(page, "#avatarPickerModal")
            page.locator("#nicknameInput").click()
            page.keyboard.type("ab")
            assert page.evaluate("() => State.selectedPath.length === 0 && State.typedBuffer === ''"), (
                "Typing inside mid-game #nicknameInput leaked into board input"
            )
            page.click("#btnCloseAvatarPicker")
            assert_hidden(page, "#avatarPickerModal")

            # Rotate 90 degrees clockwise
            board_before_rotate = page.evaluate("() => State.board.slice()")
            page.click("#btnRotate")
            board_after_rotate = page.evaluate("() => State.board.slice()")
            assert board_after_rotate == rotate_90_cw(board_before_rotate, 4), "Rotate did not rotate board 90° CW"
            assert page.evaluate("() => State.rotatesThisRound >= 1"), "rotatesThisRound did not increment"

            # Hint
            page.click("#btnHint")
            assert page.evaluate("() => State.hintsThisRound >= 1"), "hintsThisRound did not increment"

            # Pause / Resume
            page.click("#btnPause")
            assert_visible(page, "#pauseOverlay")
            assert page.evaluate("() => State.isPaused === true"), "Expected State.isPaused === true"
            page.click("#btnResumeOverlay")
            assert_hidden(page, "#pauseOverlay")
            assert page.evaluate("() => State.isPaused === false"), "Expected State.isPaused === false"

            # In-game quick menu (auto-pauses offline round on open, resumes on close)
            page.click("#btnGameMenu")
            assert_visible(page, "#gameMenuModal")
            assert page.evaluate("() => State.isPaused === true"), "Expected Game Menu to auto-pause offline round"
            page.click("#btnCloseGameMenu")
            assert_hidden(page, "#gameMenuModal")
            assert page.evaluate("() => State.isPaused === false"), "Expected closing Game Menu to resume offline round"

            board_snapshot = page.evaluate("() => State.board.slice()")
            page.evaluate("() => { State.timeLeft = 0; endRound(); }")
            assert_visible(page, "#screenScoreboard")
            print(f"PASS [5/11]: Party Mode Full Gameplay Loop (swipe='{word1}', dup, kbd='{word2}', Esc, rotate, hint, pause, menu)")

            # 6. Scoreboard 2-Stage Bottom-Up Stagger, 3-Page Results, Path Tracing, Rematch & New Board
            assert "active" in (page.locator("#resultsTabSummary").get_attribute("class") or ""), "Expected #resultsTabSummary active"
            assert_visible(page, '[data-live-tally-card="1"]')
            assert "Tallying Your Score" in (page.locator("#winnerHeadline").text_content() or ""), "Expected Stage 1 tally headline"
            page.click('[data-live-tally-card="1"]')
            assert (page.locator("#winnerHeadline").text_content() or "").strip() != "Tallying Your Score…", "Expected 1-tap skip to advance to Stage 2"
            assert page.locator("#podiumGrid .podium-card.podium-slot-in").count() == 3, "Expected 3 staggered podium cards"
            card0_style = page.locator("#podiumGrid .podium-card").nth(0).get_attribute("style") or ""
            card2_style = page.locator("#podiumGrid .podium-card").nth(2).get_attribute("style") or ""
            assert "animation-delay:260ms" in card0_style and "animation-delay:0ms" in card2_style, (
                f"Expected bottom-up stagger delays (260ms -> 0ms), got card0='{card0_style}', card2='{card2_style}'"
            )
            assert_visible(page, "#newAchBanner")
            assert_visible(page, "#liveReactionBar")
            assert_no_overflow(page, "party scoreboard with bot reactions mobile")
            page.wait_for_function(
                """() => {
                  const allowed = ["😂", "😡", "😏", "🫩", "🤖"];
                  const b1 = document.querySelector('[data-podium-reaction="bot1"]');
                  const b2 = document.querySelector('[data-podium-reaction="bot2"]');
                  return !!(b1 && b2
                    && !b1.classList.contains("is-empty") && allowed.includes(b1.textContent.trim())
                    && !b2.classList.contains("is-empty") && allowed.includes(b2.textContent.trim()));
                }""",
                timeout=5000,
            )
            page.click('#liveReactionButtons [data-reaction-id="smirk"]')
            assert (page.locator('[data-podium-reaction="you"]').text_content() or "").strip() == "😏", (
                "Expected offline player reaction badge to show 😏"
            )
            page.click('#liveReactionButtons [data-reaction-id="smirk"]')
            assert "is-empty" in (page.locator('[data-podium-reaction="you"]').get_attribute("class") or ""), (
                "Expected offline player reaction badge to clear on second tap"
            )
            bot_robot_ok = page.evaluate(
                """() => {
                  const btns = Array.from(document.querySelectorAll('#liveReactionButtons [data-reaction-id]'));
                  const barOk = btns.length === 4 && !btns.some(b => b.dataset.reactionId === "robot");
                  const metaOk = getReactionMetaSafe("robot")?.emoji === "🤖";
                  const bot = { id: "bot1", total: 42 };
                  const sample = [bot, { id: "you", total: 35 }];
                  let sawRobot = false;
                  for (let i = 0; i < 30; i++) {
                    if (pickBotReaction(bot, 0, sample, "s" + i) === "robot") {
                      sawRobot = true;
                      break;
                    }
                  }
                  return barOk && metaOk && sawRobot;
                }"""
            )
            assert bot_robot_ok, "Expected human reaction bar to stay 4 emojis (no robot) and bots to be able to emit 🤖"
            page.click("#newAchBanner")
            assert_hidden(page, "#newAchBanner")
            assert "SmokeTest" in (page.locator("#podiumGrid").text_content() or ""), "Expected 'SmokeTest' in podium"

            page.click("#resultsTabAlmost")
            page.wait_for_timeout(350)
            assert "active" in (page.locator("#resultsTabAlmost").get_attribute("class") or ""), "Expected #resultsTabAlmost active"
            assert_visible(page, "#resultsPromoCard [data-promo-cta]")
            page.click("#resultsPromoCard [data-promo-cta]")
            assert_hidden(page, "#resultsPromoCard")
            almost_btns = page.locator(".almost-word-btn")
            if almost_btns.count() > 0:
                almost_btns.first.click()
                title = (page.locator("#almostMiniBoardTitle").text_content() or "").strip()
                assert title.startswith("Path:"), f"Unexpected #almostMiniBoardTitle: '{title}'"
                assert page.locator("#almostMiniBoardGrid span").count() > 0, "Expected order marker spans on #almostMiniBoardGrid"
            else:
                assert (page.locator("#almostWordsList").text_content() or "").strip() != "", "Expected text in #almostWordsList"

            page.click("#resultsTabMissed")
            page.wait_for_timeout(350)
            assert "active" in (page.locator("#resultsTabMissed").get_attribute("class") or ""), "Expected #resultsTabMissed active"
            missed_btns = page.locator(".missed-word-btn")
            assert missed_btns.count() > 0, "Expected at least one missed word chip"
            missed_btns.first.click()
            title = (page.locator("#miniBoardTitle").text_content() or "").strip()
            assert title.startswith("Path:"), f"Unexpected #miniBoardTitle: '{title}'"
            assert page.locator("#miniBoardGrid span").count() > 0, "Expected order marker spans on #miniBoardGrid"

            page.click("#btnRematchSame")
            assert_visible(page, "#screenGame")
            rematch_board = page.evaluate("() => State.board.slice()")
            assert rematch_board == board_snapshot, "Rematch did not reuse the previous board"

            # Verify early End vs Bots triggers Forfeit (YOU sorted last, no win/achievements, logged as forfeit)
            fw, fp = pick_solved_word(page)
            swipe_path(page, fp)
            assert page.evaluate("() => State.foundWords.length === 1"), f"Forfeit rematch swipe failed for '{fw}'"
            page.click("#btnEndNow")
            assert_visible(page, "#screenScoreboard")
            assert page.evaluate("() => State.roundOutcome === 'forfeit'"), "Expected State.roundOutcome === 'forfeit'"
            assert page.locator('[data-live-tally-card="1"]').count() == 0, "Expected no tally card on offline forfeit"
            assert "Forfeit" in (page.locator("#winnerHeadline").text_content() or ""), "Expected Forfeit headline"
            assert_hidden(page, "#hardWinBadge")
            assert_hidden(page, "#newAchBanner")
            podium_cards = page.locator("#podiumGrid .podium-card")
            assert podium_cards.count() == 3, "Expected 3 podium cards on forfeit"
            bot0_txt = podium_cards.nth(0).text_content() or ""
            you_last_txt = podium_cards.nth(2).text_content() or ""
            assert "👑" in bot0_txt, f"Expected crown on top bot card on forfeit, got '{bot0_txt}'"
            assert "FORFEIT" in you_last_txt and "Forfeited" in you_last_txt and "👑" not in you_last_txt, (
                f"Expected YOU sorted last with FORFEIT badge and no crown, got '{you_last_txt}'"
            )
            forfeit_hist_ok = page.evaluate(
                """() => {
                  const arr = JSON.parse(localStorage.getItem('poggle_party_history_v1') || '[]');
                  return arr.length >= 2 && arr[0].outcome === 'forfeit' && arr[0].rank === 3 && arr[0].playerCount === 3;
                }"""
            )
            assert forfeit_hist_ok, "Expected forfeit round logged in HistoryStore with rank=playerCount and outcome='forfeit'"

            # Verify early End in Solo Party triggers No Contest (no crown, not recorded in history)
            hist_before_nc = page.evaluate("() => JSON.parse(localStorage.getItem('poggle_party_history_v1') || '[]').length")
            page.click("#btnBackLobby")
            assert_visible(page, "#screenLobby")
            page.click('#playerCountGroup [data-players="1"]')
            page.click("#btnStartGame")
            assert_visible(page, "#screenGame")
            page.click("#btnEndNow")
            assert_visible(page, "#screenScoreboard")
            assert page.evaluate("() => State.roundOutcome === 'no_contest'"), "Expected State.roundOutcome === 'no_contest' in Solo early end"
            assert "No Contest" in (page.locator("#winnerHeadline").text_content() or ""), "Expected No Contest headline"
            assert "👑" not in (page.locator("#podiumGrid").text_content() or ""), "Expected no crown on No Contest"
            hist_after_nc = page.evaluate("() => JSON.parse(localStorage.getItem('poggle_party_history_v1') || '[]').length")
            assert hist_after_nc == hist_before_nc, f"No Contest should not record history ({hist_before_nc} -> {hist_after_nc})"

            page.click("#btnPlayAgain")
            assert_visible(page, "#screenGame")
            page.click("#btnGameExit")
            assert_visible(page, "#screenLobby")
            print("PASS [6/11]: Scoreboard 3-Page Results, Path Tracing, Rematch, Forfeit & No Contest")

            # 7. Survival Mode Core Experience (Difficulty Tiers, Escalating Drain, Pre-Swap Warning)
            page.click('#modeGroup [data-mode="survival"]')
            assert_visible(page, "#survivalDiffSection")
            page.click('#survivalDiffGroup [data-surv-skill="pro"]')
            page.click("#btnStartGame")
            assert_visible(page, "#screenGame")
            assert_visible(page, "#survivalStrip")
            stage = (page.locator("#survivalStageText").text_content() or "").strip()
            assert "Stage 1" in stage and "Hard" in stage, f"Unexpected #survivalStageText: '{stage}'"
            assert_hidden(page, "#partyFeedCard")
            assert_visible(page, "#soloHudScore")
            assert_visible(page, "#soloHudWords")
            assert page.evaluate("() => State.config.survivalSkill === 'pro'"), "Expected survivalSkill='pro'"
            assert page.evaluate("() => State.activeGridSize === 6"), "Expected State.activeGridSize === 6 in Survival mode"
            assert page.evaluate("() => State.timeLeft === 45 && State.maxTime === 45"), "Expected 45s starting bank in Survival mode"
            assert page.evaluate("() => getSurvivalTier().maxClock === 60 && SURVIVAL_SWAP_WARN_SEC === 6"), "Expected maxClock=60 and SURVIVAL_SWAP_WARN_SEC=6"
            assert page.evaluate("() => JSON.stringify(getSurvivalTier().expandSecs) === '[25,50,75,100]'"), "Expected expandSecs=[25,50,75,100]"
            assert page.locator(".poggle-tile").count() == 16, "Expected 16 active tiles in Survival Stage 1"
            assert page.locator(".poggle-slot-locked").count() == 20, "Expected 20 locked outer slots in Survival Stage 1"
            assert page.evaluate("() => getDeadTileIndices(State.solvedWords, 36, State.board).length === 0"), "Expected 0 dead tiles in Survival mode"

            surv_math = page.evaluate(
                """() => {
                  const earlyDrain = getSurvivalDrainRate(10, 1);
                  const lateDrain = getSurvivalDrainRate(150, 5);
                  State.elapsedSec = 0;
                  const earlyBoost = computeSurvivalWordBoost("cat");
                  State.elapsedSec = 140;
                  const lateBoost = computeSurvivalWordBoost("cat");
                  State.elapsedSec = 0;
                  return { earlyDrain, lateDrain, earlyBoost, lateBoost };
                }"""
            )
            assert surv_math["lateDrain"] > surv_math["earlyDrain"], f"Expected drain to scale up: {surv_math}"
            assert surv_math["lateBoost"] < surv_math["earlyBoost"], f"Expected boost to decay: {surv_math}"

            surv_word, surv_path = pick_solved_word(page)
            swipe_path(page, surv_path)
            assert page.evaluate("() => State.foundWords.length === 1"), f"Survival swipe failed for '{surv_word}'"

            # Expand all 4 directions (Up -> Right -> Down -> Left) and verify tile counts, cells & 0 dead tiles
            expected_expansions = [
                (2, 20, [1, 2, 3, 4], "Up"),
                (3, 25, [5, 11, 17, 23, 29], "Right"),
                (4, 30, [31, 32, 33, 34, 35], "Down"),
                (5, 36, [0, 6, 12, 18, 24, 30], "Left"),
            ]
            for exp_stage, exp_tiles, exp_cells, dir_name in expected_expansions:
                step = page.evaluate(
                    """() => {
                      triggerSurvivalExpansion();
                      return {
                        stage: State.survivalStage,
                        tileCount: document.querySelectorAll('.poggle-tile').length,
                        deadCount: getDeadTileIndices(State.solvedWords, 36, State.board).length,
                        filled: State.board.map((v, i) => v ? i : -1).filter(i => i >= 0),
                        newCnt: document.querySelectorAll('.poggle-tile.tile-new').length,
                      };
                    }"""
                )
                assert step["stage"] == exp_stage, f"After {dir_name}: expected stage {exp_stage}, got {step['stage']}"
                assert step["tileCount"] == exp_tiles, f"After {dir_name}: expected {exp_tiles} tiles, got {step['tileCount']}"
                assert step["deadCount"] == 0, f"After {dir_name}: expected 0 dead tiles, got {step['deadCount']}"
                for idx in exp_cells:
                    assert idx in step["filled"], f"After {dir_name}: expected cell {idx} to be filled"

            # Verify .tile-new glitch fix right after Expansion 4 (Left added 6 tiles: [0,6,12,18,24,30])
            new_before = page.locator(".poggle-tile.tile-new").count()
            assert new_before == 6, f"Expected 6 .tile-new tiles after Left expansion, got {new_before}"
            page.evaluate("() => flashTiles([0, 6], 'valid', 85, 400)")
            new_after_flash = page.locator(".poggle-tile.tile-new").count()
            assert new_after_flash == 4, f"Expected .tile-new stripped on flashed tiles (4 left), got {new_after_flash}"
            page.wait_for_timeout(550)
            new_after_timer = page.locator(".poggle-tile.tile-new").count()
            assert new_after_timer == 0, f"Expected all .tile-new cleared after 480ms timer, got {new_after_timer}"

            # Verify 6s blinking warning & clean swap on full 6x6
            page.evaluate(
                """() => {
                  State.pendingSwapIndices = pickPendingSwapIndices(getSurvivalTier().swapCount);
                  applyPendingSwapWarningVisuals();
                  State.elapsedSec = State.nextSwapAt - 5;
                  updateSurvivalStrip();
                }"""
            )
            warn_cnt = page.locator(".poggle-tile.tile-swap-warn").count()
            assert warn_cnt == 4, f"Expected 4 blinking pre-swap tiles on Hard, got {warn_cnt}"
            warn_text = page.locator("#survivalNextEvent").text_content() or ""
            assert "Swapping 4 tiles in 5s!" in warn_text, f"Expected 6s-window warning text, got '{warn_text}'"
            page.evaluate("() => triggerSurvivalTileSwap()")
            assert page.locator(".poggle-tile.tile-swap-warn").count() == 0, "Expected pre-swap warnings cleared after swap"
            assert page.evaluate("() => getDeadTileIndices(State.solvedWords, 36, State.board).length === 0"), "Expected 0 dead tiles after swap"

            page.click("#btnEndNow")
            assert_visible(page, "#screenScoreboard")
            assert_hidden(page, "#liveReactionBar")
            assert_hidden(page, "#btnRematchSame")
            assert "grid-cols-2" in (page.locator("#scoreboardActionBar").get_attribute("class") or ""), "Expected grid-cols-2 on Survival #scoreboardActionBar"
            subline = page.locator("#winnerSubline").text_content() or ""
            assert "Hard" in subline and "6×6" in subline, f"Expected Hard & 6×6 in Survival scoreboard subline, got '{subline}'"
            page.click("#btnBackLobby")
            assert_visible(page, "#screenLobby")
            print(f"PASS [7/11]: Survival Mode Core Experience (4 expansions Up→Right→Down→Left, tile-new fix, blinking swap warn={warn_cnt}, word='{surv_word}')")

            # 8. Daily Puzzle Core Experience & Top 100 Ranking
            page.click('#modeGroup [data-mode="daily"]')
            assert_visible(page, "#dailyUnplayedView")
            assert_hidden(page, "#dailyCompletedView")
            assert_hidden(page, "#btnOpenDailyLeaderboard")
            assert_in_viewport(page, "#btnStartGame", "daily lobby mobile")
            assert_no_overflow(page, "daily lobby mobile")

            page.click("#btnStartGame")
            assert_visible(page, "#screenGame")
            assert page.evaluate("() => State.activeGridSize === 4"), "Expected State.activeGridSize === 4 in Daily mode"
            assert page.locator(".poggle-tile").count() == 16, "Expected 16 tiles in Daily mode"
            matches_daily = page.evaluate(
                """() => {
                  const expected = generateBalancedBoard(4, 3, createSeededRng("poggle_daily_" + State.dailyDateKey)).board;
                  return expected.length === State.board.length && expected.every((v, i) => v === State.board[i]);
                }"""
            )
            assert matches_daily, "Daily board does not match deterministic seeded generation"

            daily_word, daily_path = pick_solved_word(page)
            swipe_path(page, daily_path)
            assert page.evaluate("() => State.foundWords.length === 1"), f"Daily swipe failed for '{daily_word}'"

            # Official 1st-try Daily end confirmation guard (both #btnGameExit and #btnEndNow pause clock while open)
            page.click("#btnGameExit")
            assert_visible(page, "#dailyEndConfirmModal")
            assert page.evaluate("() => State.screen === 'game' && State.isPaused === true"), "Expected Daily exit confirm to pause clock"
            page.click("#btnCancelDailyEnd")
            assert_hidden(page, "#dailyEndConfirmModal")
            assert page.evaluate("() => State.isPaused === false"), "Expected cancelling Daily exit confirm to resume clock"
            page.click("#btnEndNow")
            assert_visible(page, "#dailyEndConfirmModal")
            assert page.evaluate("() => State.screen === 'game' && State.isPaused === true"), "Expected to stay paused in game when Daily confirm opens"
            page.click("#btnCancelDailyEnd")
            assert_hidden(page, "#dailyEndConfirmModal")
            assert_visible(page, "#screenGame")
            assert page.evaluate("() => State.isPaused === false"), "Expected cancelling Daily end confirm to resume clock"
            page.click("#btnEndNow")
            assert_visible(page, "#dailyEndConfirmModal")
            page.click("#btnConfirmDailyEnd")
            assert_hidden(page, "#dailyEndConfirmModal")
            assert_visible(page, "#screenScoreboard")
            assert_visible(page, "#dailyRankCard")
            assert_hidden(page, "#podiumGrid")
            assert_hidden(page, "#btnRematchSame")
            assert (page.locator("#btnPlayAgain").text_content() or "").strip() == "Replay Daily", "Expected Replay Daily button on Daily scoreboard"
            assert_hidden(page, "#liveReactionBar")
            assert_no_overflow(page, "daily scoreboard mobile")

            # Verify Top 10 + pinned #11+ view helper & scoreboard render
            view_ok = page.evaluate(
                """() => {
                  const mk = (n) => Array.from({ length: n }, (_, i) => ({
                    uid: "u" + (i + 1), name: "P" + (i + 1), avatarId: "shiba_pup",
                    score: 200 - i * 2, wordCount: 20, longest: "word", rank: i + 1
                  }));
                  const v1 = DailyLeaderboardUI.buildTop10View(mk(40), 1, "u1");
                  const v10 = DailyLeaderboardUI.buildTop10View(mk(40), 10, "u10");
                  const v11 = DailyLeaderboardUI.buildTop10View(mk(40), 11, "u11");
                  const v15 = DailyLeaderboardUI.buildTop10View(mk(40), 15, "u15");
                  const v0 = DailyLeaderboardUI.buildTop10View(mk(40), 0, "unranked");
                  const vSmall = DailyLeaderboardUI.buildTop10View(mk(5), 3, "u3");
                  const tied = mk(12);
                  tied[10].score = tied[9].score;
                  const vTied = DailyLeaderboardUI.buildTop10View(tied, 11, "u11");
                  const noRankField = mk(12).map(({ rank, ...rest }) => rest);
                  const vDefRank = DailyLeaderboardUI.buildTop10View(noRankField, 12, "u12");
                  return (
                    v1.topEntries.length === 10 && v1.pinnedSelf === null && v1.isInTop10 === true
                    && v10.topEntries.length === 10 && v10.pinnedSelf === null && v10.isInTop10 === true
                    && v11.topEntries.length === 10 && v11.pinnedSelf && v11.pinnedSelf.rank === 11 && v11.ptsToTop10 === 2 && v11.isInTop10 === false
                    && v15.topEntries.length === 10 && v15.pinnedSelf && v15.pinnedSelf.rank === 15 && v15.ptsToTop10 === 10 && v15.isInTop10 === false
                    && v0.topEntries.length === 10 && v0.pinnedSelf === null && v0.isInTop10 === false
                    && vSmall.topEntries.length === 5 && vSmall.pinnedSelf === null && vSmall.isInTop10 === true
                    && vTied.pinnedSelf && vTied.ptsToTop10 === 0
                    && vDefRank.pinnedSelf && vDefRank.pinnedSelf.rank === 12
                  );
                }"""
            )
            assert view_ok, "DailyLeaderboardUI.buildTop10View edge cases failed"

            render_win_ok = page.evaluate(
                """() => {
                  const list = Array.from({ length: 40 }, (_, i) => ({
                    uid: "u" + (i + 1), name: "Player " + (i + 1), avatarId: "shiba_pup",
                    score: 180 - i * 2, wordCount: 25, longest: "puzzle", rank: i + 1
                  }));
                  DailyLeaderboardUI.renderScoreboardWindow({ entries: list, myRank: 15, myUid: "u15", total: 40 });
                  const title15 = document.getElementById("dailyRankTitle").textContent;
                  const rows15 = document.querySelectorAll("#dailyScoreboardRankList > *").length;
                  const pinEl15 = document.getElementById("dailyScoreboardPinnedSelf");
                  const pinShown15 = !pinEl15.classList.contains("hidden");
                  const pinText15 = pinEl15.textContent || "";

                  const tied = list.slice(0, 12).map(x => ({ ...x }));
                  tied[10].score = tied[9].score;
                  DailyLeaderboardUI.renderScoreboardWindow({ entries: tied, myRank: 11, myUid: "u11", total: 12 });
                  const tiedText = document.getElementById("dailyScoreboardPinnedSelf").textContent || "";

                  DailyLeaderboardUI.renderScoreboardWindow({ entries: [], myRank: 0, myUid: "u1", total: 0 });
                  const emptyPill = document.getElementById("dailyYourRankPill").textContent;

                  DailyLeaderboardUI.renderScoreboardWindow({ entries: list, myRank: 1, myUid: "u1", total: 40 });
                  const title1 = document.getElementById("dailyRankTitle").textContent;
                  const pill1 = document.getElementById("dailyYourRankPill").textContent;
                  const rows1 = document.querySelectorAll("#dailyScoreboardRankList > *").length;
                  const pinHidden1 = document.getElementById("dailyScoreboardPinnedSelf").classList.contains("hidden");
                  return (
                    title15 === "🏆 Top 10" && rows15 === 10 && pinShown15 && pinText15.includes("#15") && pinText15.includes("from Top 10")
                    && tiedText.includes("Tied pts with #10")
                    && emptyPill === "Be the 1st!"
                    && title1 === "🏆 Top 10" && pill1 === "👑 #1 Today!" && rows1 === 10 && pinHidden1
                  );
                }"""
            )
            assert render_win_ok, "DailyLeaderboardUI.renderScoreboardWindow failed for #15, tied #11, empty, or #1"

            # Verify collapsible Your Words drawer on Daily scoreboard
            assert_visible(page, "#btnDailyToggleMyWords")
            assert_hidden(page, "#dailyMyWordsDrawer")
            page.click("#btnDailyToggleMyWords")
            assert_visible(page, "#dailyMyWordsDrawer")
            assert daily_word.upper() in (page.locator("#dailyMyWordsDrawer").text_content() or ""), "Expected found Daily word inside drawer"
            page.click("#btnDailyToggleMyWords")
            assert_hidden(page, "#dailyMyWordsDrawer")

            # Verify syncPast7Ranks retries after a failed/offline fetch (does not permanently blacklist)
            retry_ok = page.evaluate(
                """() => new Promise((resolve) => {
                  const origFetch = window.LiveParty && window.LiveParty.fetchDailyLeaderboard;
                  const yest = DailyStore.getYesterdayDateKey();
                  const KEY = "poggle_daily_meta_v1";
                  const prevDaily = localStorage.getItem(KEY);
                  let calls = 0;
                  try {
                    const data = JSON.parse(prevDaily || "{}");
                    data.days = data.days || {};
                    data.days[yest] = { firstScore: 42, bestScore: 42, words: 11, longest: "table" };
                    localStorage.setItem(KEY, JSON.stringify(data));
                    DailyLeaderboardUI.invalidateCache();
                    window.LiveParty.fetchDailyLeaderboard = async (dk) => {
                      if (dk === yest) calls++;
                      return calls === 1 ? { ok: false, message: "offline" } : { ok: true, entries: [], total: 0, myRank: 0, myUid: "u" };
                    };
                    DailyLeaderboardUI.syncPast7Ranks();
                    setTimeout(() => {
                      DailyLeaderboardUI.syncPast7Ranks();
                      setTimeout(() => {
                        if (prevDaily === null) localStorage.removeItem(KEY);
                        else localStorage.setItem(KEY, prevDaily);
                        window.LiveParty.fetchDailyLeaderboard = origFetch;
                        DailyLeaderboardUI.invalidateCache();
                        resolve(calls >= 2);
                      }, 80);
                    }, 80);
                  } catch (e) {
                    if (prevDaily === null) localStorage.removeItem(KEY);
                    else localStorage.setItem(KEY, prevDaily);
                    window.LiveParty.fetchDailyLeaderboard = origFetch;
                    resolve(false);
                  }
                })"""
            )
            assert retry_ok, "Expected syncPast7Ranks to retry after offline/failed fetch"

            # Completed Daily lobby view shows 7-day history with points + #rank (no word count), prominent Today's Ranking with inline Top 3, and modal
            page.evaluate("() => DailyStore.setDayRank(State.dailyDateKey, 15)")
            page.click("#btnBackLobby")
            assert_visible(page, "#screenLobby")
            assert_hidden(page, "#dailyUnplayedDot")
            assert_hidden(page, "#dailyUnplayedView")
            assert_visible(page, "#dailyCompletedView")
            assert page.locator("#dailyWeekHistory > *").count() == 7, "Expected 7 entries in #dailyWeekHistory"
            today_tile_text = page.locator("#dailyWeekHistory > *").last.text_content() or ""
            assert "#15" in today_tile_text, f"Expected '#15' in today's 7-day tile, got '{today_tile_text}'"
            assert "1w" not in today_tile_text, f"Did not expect word count '1w' in today's tile, got '{today_tile_text}'"
            assert (page.locator("#btnStartGame").text_content() or "").strip() == "REPLAY DAILY", "Expected REPLAY DAILY CTA after completing"
            assert "Today's Ranking" in (page.locator("#btnOpenDailyLeaderboard").text_content() or ""), "Expected Today's Ranking label"
            assert "Top 100" not in (page.locator("#dailyCompletedView").text_content() or ""), "Did not expect Top 100 in #dailyCompletedView"

            page.evaluate(
                """() => {
                  const list = Array.from({ length: 15 }, (_, i) => ({
                    uid: "u" + (i + 1), name: "P" + (i + 1), avatarId: "shiba_pup",
                    score: 120 - i * 3, wordCount: 22, longest: "puzzle", rank: i + 1
                  }));
                  DailyLeaderboardUI.renderLobbyTop3Preview({ ok: true, entries: list, myRank: 15, myUid: "u15", total: 15 });
                }"""
            )
            assert_visible(page, "#dailyLobbyTop3")
            assert page.locator("#dailyLobbyTop3 > *").count() == 3, "Expected 3 entries in #dailyLobbyTop3"
            assert_no_overflow(page, "daily completed lobby mobile")

            # Verify compact iPhone SE viewport (375x667) fits cleanly without overflow, then restore 390x844
            page.set_viewport_size({"width": 375, "height": 667})
            page.wait_for_timeout(120)
            assert_hidden(page, "#dailyLobbyTop3")
            assert_in_viewport(page, "#btnStartGame", "daily completed lobby 375x667")
            assert_no_overflow(page, "daily completed lobby 375x667")
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(120)

            assert_visible(page, "#btnOpenDailyLeaderboard")
            page.click("#btnOpenDailyLeaderboard")
            assert_visible(page, "#dailyLeaderboardModal")
            assert_visible(page, "#btnDailyLbPrev")
            assert_visible(page, "#btnDailyLbNext")
            assert_visible(page, "#dailyLbDateLabel")
            assert_visible(page, "#dailyLbWeekDots")
            assert page.locator("#dailyLbWeekDots > *").count() == 7, "Expected 7 week dots in #dailyLbWeekDots"
            assert "Today" in (page.locator("#dailyLbDateLabel").text_content() or ""), "Expected Today in #dailyLbDateLabel"
            assert page.locator("#btnDailyLbNext").is_disabled(), "Expected Next button disabled on Today"
            assert not page.locator("#btnDailyLbPrev").is_disabled(), "Expected Prev button enabled on Today"
            page.click("#btnDailyLbPrev")
            assert "Yesterday" in (page.locator("#dailyLbDateLabel").text_content() or ""), "Expected Yesterday after stepping left"
            assert not page.locator("#btnDailyLbNext").is_disabled(), "Expected Next button enabled on Yesterday"
            page.click("#btnDailyLbNext")
            assert "Today" in (page.locator("#dailyLbDateLabel").text_content() or ""), "Expected Today after stepping right"
            assert page.locator("#btnDailyLbNext").is_disabled(), "Expected Next button disabled back on Today"
            modal_empty_ok = page.evaluate(
                """() => {
                  const s = document.getElementById("dailyLbSummary");
                  const l = document.getElementById("dailyLbList");
                  const p = document.getElementById("dailyLbPinnedSelf");
                  const list15 = Array.from({ length: 15 }, (_, i) => ({
                    uid: "u" + (i + 1), name: "P" + (i + 1), avatarId: "shiba_pup",
                    score: 150 - i * 2, wordCount: 20, longest: "word", rank: i + 1
                  }));
                  const v = DailyLeaderboardUI.buildTop10View(list15, 15, "u15");
                  p.innerHTML = DailyLeaderboardUI.renderRowsHtml([v.pinnedSelf], "u15");
                  p.classList.remove("hidden");
                  const pinHas15 = (p.textContent || "").includes("#15");
                  p.classList.add("hidden");
                  s.textContent = "No official scores recorded";
                  return pinHas15 && !s.textContent.includes("Top 0") && !l.textContent.includes("Top 100");
                }"""
            )
            assert modal_empty_ok, "Daily modal pinned self or empty-state check failed"
            assert "Top 100" not in (page.locator("#dailyLeaderboardModal").text_content() or ""), "Did not expect Top 100 in modal"
            assert_no_overflow(page, "daily leaderboard modal mobile")
            page.click("#btnCloseDailyLb")
            assert_hidden(page, "#dailyLeaderboardModal")

            # Direct tap on a Past 7 Days tile opens modal on that exact date and steps to oldest boundary
            mid_tile = page.locator("#dailyWeekHistory button[data-daily-date]").nth(4)
            expected_mid_date = mid_tile.get_attribute("data-daily-date")
            assert expected_mid_date, "Expected data-daily-date attribute on week tile"
            mid_tile.click()
            assert_visible(page, "#dailyLeaderboardModal")
            assert page.evaluate("() => DailyLeaderboardUI.getActiveDateKey()") == expected_mid_date, "Expected modal active date to match tapped week tile"
            assert not page.locator("#btnDailyLbPrev").is_disabled(), "Expected Prev enabled on middle day"
            assert not page.locator("#btnDailyLbNext").is_disabled(), "Expected Next enabled on middle day"
            for _ in range(4):
                page.click("#btnDailyLbPrev")
            assert page.locator("#btnDailyLbPrev").is_disabled(), "Expected Prev disabled on oldest day in Past 7 Days"
            assert not page.locator("#btnDailyLbNext").is_disabled(), "Expected Next enabled on oldest day"
            page.click("#btnCloseDailyLb")
            assert_hidden(page, "#dailyLeaderboardModal")

            # Daily replay bypasses confirmation guard
            page.click("#btnStartGame")
            assert_visible(page, "#screenGame")
            page.click("#btnEndNow")
            assert_hidden(page, "#dailyEndConfirmModal")
            assert_visible(page, "#screenScoreboard")
            assert_visible(page, "#dailyRankCard")
            assert_hidden(page, "#podiumGrid")
            assert_hidden(page, "#btnRematchSame")

            # Regression guard for P0 #2: returning to Lobby while in a Live room from Daily Scoreboard reconciles mode DOM
            p0_lobby_ok = page.evaluate(
                """() => {
                  const origInRoom = LiveRoomController.isInRoom;
                  try {
                    LiveRoomController.isInRoom = () => true;
                    showScreen("lobby");
                    const dailyHidden = document.getElementById("dailySummaryPanel").classList.contains("hidden");
                    const gridShown = !document.getElementById("gridMinLenSection").classList.contains("hidden");
                    const timerShown = !document.getElementById("timerSection").classList.contains("hidden");
                    return dailyHidden && gridShown && timerShown;
                  } finally {
                    LiveRoomController.isInRoom = origInRoom;
                  }
                }"""
            )
            assert p0_lobby_ok, "P0 #2 regression: entering Live room from Daily Scoreboard left Lobby mode DOM stale"

            # Regression guard for P0 #1: Daily -> Party vs Bots tally card MUST unhide #podiumGrid
            p0_tally_ok = page.evaluate(
                """() => {
                  applyLobbyConfig({ mode: "party", playerCount: 2, botSkill: "sharp" });
                  startRound(false);
                  endRound(false, false);
                  const grid = document.getElementById("podiumGrid");
                  const visible = grid && !grid.classList.contains("hidden") && getComputedStyle(grid).display !== "none";
                  cancelScoreReveal(true);
                  return !!visible;
                }"""
            )
            assert p0_tally_ok, "P0 #1 regression: #podiumGrid stayed hidden on Party tally after playing Daily"

            rank_ok = page.evaluate(
                """() => {
                  const sample = [
                    { uid: "c", name: "Carl", score: 50, wordCount: 10, createdAtMs: 300 },
                    { uid: "b", name: "Bea", score: 50, wordCount: 10, createdAtMs: 100 },
                    { uid: "d", name: "Dan", score: 50, wordCount: 12, createdAtMs: 500 },
                    { uid: "a", name: "Ace", score: 80, wordCount: 15, createdAtMs: 900 },
                    { uid: "e", name: "Abe", score: 50, wordCount: 10, createdAtMs: 100 }
                  ];
                  const res = DailyLeaderboardUI.rankEntries(sample, "b");
                  const order = res.entries.map(x => x.uid).join(",");
                  const big = Array.from({ length: 125 }, (_, i) => ({
                    uid: "u" + i, name: "P" + i, score: i, wordCount: 1, createdAtMs: 1000
                  }));
                  const capped = DailyLeaderboardUI.rankEntries(big, "u124");
                  return order === "a,d,e,b,c" && res.myRank === 4 && capped.entries.length === 100 && capped.myRank === 1;
                }"""
            )
            assert rank_ok, "DailyLeaderboardUI.rankEntries tie-break or Top-100 cap failed"

            profile_res_ok = page.evaluate(
                """() => {
                  const pastEntries = [
                    { uid: "u1", name: "OldName", avatarId: "shiba_pup", score: 60, wordCount: 12, longest: "puzzle", rank: 1 },
                    { uid: "u2", score: 45, wordCount: 10, longest: "board", rank: 2 }
                  ];
                  const profiles = {
                    u1: { name: "NewName", avatarId: "panda" },
                    u2: { name: "Friend", avatarId: "teddy" }
                  };
                  const resolved = DailyLeaderboardUI.resolveWithProfiles(pastEntries, profiles);
                  const html = DailyLeaderboardUI.renderRowsHtml(resolved, "other");
                  return (
                    resolved[0].name === "NewName"
                    && resolved[0].avatarId === "panda"
                    && resolved[1].name === "Friend"
                    && resolved[1].avatarId === "teddy"
                    && html.includes("NewName")
                    && !html.includes("OldName")
                    && html.includes("Friend")
                  );
                }"""
            )
            assert profile_res_ok, "DailyLeaderboardUI.resolveWithProfiles / renderRowsHtml did not show current canonical profile names"

            daily_ach_res = page.evaluate(
                """() => {
                  const KEY = "poggle_party_achievements_v1";
                  const prev = localStorage.getItem(KEY);
                  try {
                    localStorage.removeItem(KEY);
                    const r1 = AchievementsStore.evaluateRound({
                      mode: "daily",
                      gridSize: 4,
                      durationSec: 90,
                      minLen: 3,
                      botSkill: "sharp",
                      score: 78,
                      wordCount: 22,
                      longWordsCount: 2,
                      uniqueCount: 0,
                      longestLen: 7,
                      maxStreak: 2,
                      isPartyWin: false,
                      beatHardBots: false,
                      winMargin: -1,
                      playerCount: 1,
                      dailyStreak: 3,
                      dailyTotalDays: 3,
                      dailyReplayBeat: true,
                      dailyIsWeekend: true,
                      rotates: 0,
                      hints: 0,
                      pauses: 0,
                      invalids: 0,
                      dupes: 0,
                      maxSameStart: 2,
                      foundQu: false,
                      foundRare: false,
                      foundPalindrome: false,
                      foundVowelHeavy: false,
                      foundDoubleLetter: false,
                      foundPluralPair: false,
                      usedKeyboard: false
                    });
                    const r2 = AchievementsStore.evaluateDailyRank({ dateKey: "2026-12-23", rank: 1, totalPlayers: 5 });
                    return [...r1, ...r2].map(a => a.id).filter(id => id.startsWith("daily_"));
                  } finally {
                    if (prev === null) localStorage.removeItem(KEY);
                    else localStorage.setItem(KEY, prev);
                    AchievementsStore.renderDockCount();
                  }
                }"""
            )
            expected_daily_ids = {
                "daily_1",
                "daily_play_3",
                "daily_streak_3",
                "daily_score_40",
                "daily_score_75",
                "daily_words_20",
                "daily_long_7",
                "daily_clean",
                "daily_no_hint",
                "daily_replay_beat",
                "daily_weekend",
                "daily_rank_join",
                "daily_rank_top10",
                "daily_rank_podium",
                "daily_rank_1",
            }
            unlocked_daily_ids = set(daily_ach_res)
            missing_daily = sorted(expected_daily_ids - unlocked_daily_ids)
            unexpected_daily = sorted(unlocked_daily_ids - expected_daily_ids)
            assert not missing_daily, f"Missing unlocked Daily achievements: {missing_daily} (got {sorted(unlocked_daily_ids)})"
            assert not unexpected_daily, f"Unexpected unlocked Daily achievements: {unexpected_daily}"

            page.click("#btnBackLobby")
            assert_visible(page, "#screenLobby")
            print(f"PASS [8/11]: Daily Puzzle Core Experience (Top 10 modal & card, pinned #11+, Your Words, P0 guards, daily achievements, word='{daily_word}')")

            # 9. Stats, History, Reload Persistence & Mode Filters
            page.reload(wait_until="domcontentloaded")
            wait_for_app_ready(page)
            assert page.locator("#lobbyAvatarLabel").inner_text().strip() == "SmokeTest", (
                "Nickname 'SmokeTest' did not persist across reload"
            )
            prefs_ok = page.evaluate(
                """() => {
                  return {
                    haptics: HapticsEngine.isEnabled(),
                    themeMode: ThemeEngine.getThemeMode(),
                    soundKey: localStorage.getItem("poggle_sound_enabled_v1"),
                    voiceKey: localStorage.getItem("poggle_voice_enabled_v1"),
                    hapticsKey: localStorage.getItem("poggle_haptics_enabled_v1"),
                    themeKey: localStorage.getItem("poggle_theme_mode_v1"),
                  };
                }"""
            )
            assert prefs_ok == {
                "haptics": False,
                "themeMode": "classic",
                "soundKey": "1",
                "voiceKey": "1",
                "hapticsKey": "0",
                "themeKey": "classic",
            }, f"Settings persistence mismatch after reload: {prefs_ok}"
            # Restore defaults so later tests run on seasonal auto theme
            page.evaluate("() => { HapticsEngine.setEnabled(true); ThemeEngine.setThemeMode('auto'); }")
            page.click("#btnLobbyOpenStats")
            assert_visible(page, "#screenStats")
            assert page.locator("#btnExportBackup").count() == 0, "Expected #btnExportBackup removed"
            assert page.locator("#inputImportBackup").count() == 0, "Expected #inputImportBackup removed"
            assert page.locator("#storageHealthBar").count() == 0, "Expected #storageHealthBar removed"
            assert page.locator("#btnClearHistory").count() == 0, "Expected #btnClearHistory removed"
            cap_res = page.evaluate(
                """() => {
                  const sample = [];
                  for (const mode of ["party", "survival", "daily"]) {
                    for (let i = 0; i < 25; i++) {
                      sample.push({ mode, ts: 1000 - i, score: i + 1 });
                    }
                  }
                  const capped = HistoryStore.capEntriesPerMode(sample);
                  const count = (m) => capped.filter(x => x.mode === m).length;
                  const newestParty = capped.find(x => x.mode === "party");
                  const newestDaily = capped.find(x => x.mode === "daily");
                  return {
                    total: capped.length,
                    party: count("party"),
                    survival: count("survival"),
                    daily: count("daily"),
                    newestPartyTs: newestParty ? newestParty.ts : -1,
                    newestDailyTs: newestDaily ? newestDaily.ts : -1
                  };
                }"""
            )
            assert cap_res == {
                "total": 60,
                "party": 20,
                "survival": 20,
                "daily": 20,
                "newestPartyTs": 1000,
                "newestDailyTs": 1000,
            }, f"Unexpected HistoryStore.capEntriesPerMode result: {cap_res}"
            assert page.locator("#statHighScore").inner_text().strip() != "—", "Expected non-empty high score KPI"
            assert page.locator("#historyListContainer > *").count() > 0, "Expected recorded history items"
            for mode in ("party", "survival", "daily", "all"):
                page.click(f'#historyFilterGroup [data-hfilter="{mode}"]')
                label = page.locator("#historyCountLabel").inner_text().strip()
                count = extract_round_count(label)
                assert count >= 1, f"Expected >=1 round for history filter '{mode}', got '{label}'"
                if mode == "party":
                    hist_text = page.locator("#historyListContainer").text_content() or ""
                    assert "Forfeit" in hist_text, f"Expected 'Forfeit' badge in party history, got '{hist_text[:200]}'"
            # Verify lifetime high score survives past 20 capped rounds per mode
            lifetime_ok = page.evaluate(
                """() => {
                  const orig = localStorage.getItem("poggle_party_history_v1");
                  const origLife = localStorage.getItem("poggle_party_lifetime_v1");
                  try {
                    const savedLife = origLife ? JSON.parse(origLife) : {};
                    const prevScore = savedLife.highScore ? Number(savedLife.highScore.score || 0) : 0;
                    const high = Math.max(999, prevScore);
                    HistoryStore.record({ ts: Date.now(), mode: "party", gridSize: 4, durationSec: 90, score: high, wordCount: 50, uniqueCount: 5, longest: "poggle", rank: 1, playerCount: 2 });
                    for (let i = 0; i < 22; i++) {
                      HistoryStore.record({ ts: Date.now() + i + 1, mode: "party", gridSize: 4, durationSec: 90, score: 1, wordCount: 1, uniqueCount: 0, longest: "cat", rank: 2, playerCount: 2 });
                    }
                    const life = JSON.parse(localStorage.getItem("poggle_party_lifetime_v1") || "{}");
                    const histArr = JSON.parse(localStorage.getItem("poggle_party_history_v1") || "[]");
                    const cappedHist = histArr.filter(e => e.mode === "party").length;
                    return { highKept: !!(life.highScore && Number(life.highScore.score) >= high), cappedHist };
                  } finally {
                    if (orig !== null) localStorage.setItem("poggle_party_history_v1", orig);
                    else localStorage.removeItem("poggle_party_history_v1");
                    if (origLife !== null) localStorage.setItem("poggle_party_lifetime_v1", origLife);
                    else localStorage.removeItem("poggle_party_lifetime_v1");
                  }
                }"""
            )
            assert lifetime_ok.get("highKept") and lifetime_ok.get("cappedHist") == 20, f"Lifetime high score retention check failed: {lifetime_ok}"

            cloud_ok = page.evaluate(
                """async () => {
                  if (typeof CloudBackup === "undefined") return { ok: false, err: "missing CloudBackup" };

                  // 1. Strictly save-only (no fetchCloudSave / read / load API)
                  const saveOnlyApi = typeof window.LiveParty.fetchCloudSave === "undefined"
                    && typeof window.LiveParty.saveCloudBackup === "function"
                    && typeof CloudBackup.smartMergePayload === "undefined";

                  // 2. Patch notes include the latest version while active UI shows no backup toast/banner
                  const notesEl = document.getElementById("patchNotesPanel");
                  const latestVer = ((document.getElementById("settingsVersionBadge") || {}).textContent || "").trim();
                  const hasLatestPatchNote = !!(notesEl && latestVer && (notesEl.textContent || "").includes(latestVer));

                  const savedKeys = [
                    "poggle_party_history_v1", "poggle_party_lifetime_v1", "poggle_daily_meta_v1",
                    "poggle_party_achievements_v1", "poggle_avatar_id_v1", "poggle_nickname_v1",
                    "poggle_cloud_dirty_v1", "poggle_cloud_hash_v1", "poggle_cloud_meta_v1",
                    "poggle_pb_party_4"
                  ];
                  const backupLs = {};
                  savedKeys.forEach(k => { backupLs[k] = localStorage.getItem(k); });
                  const origSave = window.LiveParty.saveCloudBackup;
                  const origScreen = State.screen;
                  let saveCalls = 0;
                  let lastSavedDoc = null;
                  try {
                    window.LiveParty.saveCloudBackup = async (doc) => {
                      saveCalls++;
                      lastSavedDoc = doc;
                      return { ok: true, uid: "test-uid" };
                    };

                    // A) Active gameplay MUST defer with 0 writes & cancel pending timers
                    State.screen = "game";
                    CloudBackup.onScreenChange("game");
                    const deferred = await CloudBackup.syncNow();
                    const gameDeferred = deferred && deferred.skipped === true && saveCalls === 0;

                    // B) Meaningful state while in stats -> 1 valid write, clears dirty flag, does not mutate localStorage
                    State.screen = "stats";
                    localStorage.removeItem("poggle_cloud_hash_v1");
                    const beforeHist = localStorage.getItem("poggle_party_history_v1");
                    HistoryStore.record({ ts: 5000, mode: "party", gridSize: 4, durationSec: 90, score: 77, wordCount: 20, uniqueCount: 2, longest: "save", rank: 1, playerCount: 2 });
                    const afterRecordHist = localStorage.getItem("poggle_party_history_v1");
                    const visibleBeforeSync = document.body ? document.body.innerText : "";
                    const r1 = await CloudBackup.syncNow();
                    const visibleAfterSync = document.body ? document.body.innerText : "";
                    const noBackupToast = visibleAfterSync === visibleBeforeSync
                      && !/backing\\s*up|cloud\\s*backup|cloud\\s*save|synced\\s*to\\s*cloud|saving\\s*to\\s*cloud/i.test(visibleAfterSync);
                    const validDoc = !!lastSavedDoc
                      && typeof lastSavedDoc.payloadJson === "string"
                      && lastSavedDoc.payloadJson.length >= 2
                      && lastSavedDoc.payloadJson.length <= 65536
                      && lastSavedDoc.payloadJson[0] === "{"
                      && lastSavedDoc.summary
                      && typeof lastSavedDoc.summary.name === "string"
                      && lastSavedDoc.summary.name.length >= 1
                      && typeof lastSavedDoc.summary.highScore === "number";
                    const savedOnce = r1 && r1.ok === true && r1.wrote === true && saveCalls === 1 && validDoc && !CloudBackup.isDirty() && localStorage.getItem("poggle_party_history_v1") === afterRecordHist;

                    // C) Second sync with unchanged state skips write (0 extra writes)
                    const r2 = await CloudBackup.syncNow();
                    const skippedUnchanged = r2 && r2.ok === true && r2.wrote === false && saveCalls === 1;

                    // D) Default empty state skips write (0 extra writes)
                    localStorage.removeItem("poggle_cloud_hash_v1");
                    localStorage.removeItem("poggle_party_history_v1");
                    localStorage.removeItem("poggle_party_lifetime_v1");
                    localStorage.removeItem("poggle_daily_meta_v1");
                    localStorage.removeItem("poggle_party_achievements_v1");
                    localStorage.removeItem("poggle_pb_party_4");
                    localStorage.removeItem("poggle_nickname_v1");
                    localStorage.removeItem("poggle_cloud_meta_v1");
                    const emptyCheck = CloudBackup.hasMeaningfulData({
                      profile: { name: "You", avatarId: "shiba_pup", updatedAt: 0 },
                      prefs: { updatedAt: 0 },
                      lifetime: { total: 0 },
                      history: [],
                      achievements: { unlocked: {}, progress: {} },
                      dailyMeta: { days: {} },
                      personalBests: {}
                    }) === false;

                    return {
                      ok: saveOnlyApi && hasLatestPatchNote && noBackupToast && gameDeferred && savedOnce && skippedUnchanged && emptyCheck && beforeHist !== afterRecordHist,
                      saveOnlyApi,
                      hasLatestPatchNote,
                      noBackupToast,
                      gameDeferred,
                      savedOnce,
                      skippedUnchanged,
                      emptyCheck
                    };
                  } finally {
                    State.screen = origScreen;
                    window.LiveParty.saveCloudBackup = origSave;
                    savedKeys.forEach(k => {
                      if (backupLs[k] !== null) localStorage.setItem(k, backupLs[k]);
                      else localStorage.removeItem(k);
                    });
                    await HistoryStore.init();
                  }
                }"""
            )
            assert cloud_ok.get("ok"), f"CloudBackup save-only check failed: {cloud_ok}"
            page.click("#btnStatsBack")
            assert_visible(page, "#screenLobby")
            print("PASS [9/11]: Stats, History, Reload Persistence, Mode Filters & Save-Only CloudBackup")

            # 10. Desktop Viewport (1280x800) & 5x5 / 6x6 Boards
            page.set_viewport_size({"width": 1280, "height": 800})
            page.click('#modeGroup [data-mode="party"]')

            page.click('#gridGroup [data-grid="5"]')
            page.click("#btnStartGame")
            assert_visible(page, "#screenGame")
            assert page.locator(".poggle-tile").count() == 25, "Expected 25 tiles on 5x5 board"
            assert page.evaluate("() => getDeadTileIndices(State.solvedWords, 25, State.board).length === 0"), "Expected 0 dead tiles on 5x5 board"
            assert_no_overflow(page, "party 5x5 desktop")
            page.click("#btnGameExit")
            assert_visible(page, "#screenLobby")

            page.click('#gridGroup [data-grid="6"]')
            page.click("#btnStartGame")
            assert_visible(page, "#screenGame")
            assert page.locator(".poggle-tile").count() == 36, "Expected 36 tiles on 6x6 board"
            assert page.evaluate("() => getDeadTileIndices(State.solvedWords, 36, State.board).length === 0"), "Expected 0 dead tiles on 6x6 board"
            assert_no_overflow(page, "party 6x6 desktop")
            page.click("#btnGameExit")
            assert_visible(page, "#screenLobby")

            desk_y_party = page.locator("#modeGroup").bounding_box()["y"]
            page.click('#modeGroup [data-mode="daily"]')
            desk_y_daily = page.locator("#modeGroup").bounding_box()["y"]
            assert abs(desk_y_daily - desk_y_party) <= 2, f"Expected #modeGroup anchored on desktop Daily (party={desk_y_party}, daily={desk_y_daily})"
            assert_visible(page, "#dailySummaryPanel")
            assert_no_overflow(page, "daily lobby desktop")
            page.click('#modeGroup [data-mode="party"]')
            print("PASS [10/11]: Desktop Viewport (1280x800), Daily Lobby & 5x5 / 6x6 Boards")

            # 11. Live Play Multiplayer (Zero-Sign-In Modal, QR Round-Trip, Deterministic Bots, Deep Link)
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_function(
                "() => typeof window.LiveParty !== 'undefined' && window.LiveParty.getState().ready === true",
                timeout=15000,
            )
            parse_ok = page.evaluate(
                """() => {
                  return window.LiveParty.parseRoomInput("https://prestontai.github.io/poggleparty/?room=K7M4XP") === "K7M4XP"
                    && window.LiveParty.parseRoomInput("k7m4xp") === "K7M4XP"
                    && window.LiveParty.parseRoomInput("bad") === null
                    && typeof window.LiveParty.subscribeOpenRooms === "function"
                    && typeof window.LiveParty.sendReaction === "function"
                    && typeof window.LiveParty.isValidDateKey === "function"
                    && window.LiveParty.isValidDateKey("2024-02-29") === true
                    && window.LiveParty.isValidDateKey("2028-02-29") === true
                    && window.LiveParty.isValidDateKey("2026-02-29") === false
                    && window.LiveParty.isValidDateKey("2025-02-29") === false
                    && typeof LiveRoomController.readActiveRoomSession === "function"
                    && typeof LiveRoomController.clearActiveRoomSession === "function"
                    && LiveRoomController.getReactionList().length === 4;
                }"""
            )
            assert parse_ok, "window.LiveParty validation / reaction / leap-year helper checks failed"

            # Live Play timer resync check (simulates backgrounded mobile tab resuming after 18s)
            resync_ok = page.evaluate(
                """() => {
                  const prevScreen = State.screen;
                  const prevLive = State.isLiveRound;
                  const prevReveal = State.liveRevealAtMs;
                  const prevEnd = State.liveRoundEndMs;
                  const prevLeft = State.timeLeft;
                  const prevMax = State.maxTime;
                  const prevElapsed = State.elapsedSec;
                  try {
                    const nowMs = window.LiveParty.getServerNowMs();
                    State.screen = "game";
                    State.isLiveRound = true;
                    State.maxTime = 90;
                    State.timeLeft = 90;
                    State.elapsedSec = 0;
                    State.liveRevealAtMs = nowMs - 18000;
                    State.liveRoundEndMs = State.liveRevealAtMs + 90000;
                    const ran = syncLiveRoundClock();
                    return ran === true && State.elapsedSec >= 17 && State.timeLeft <= 73 && State.timeLeft >= 70;
                  } finally {
                    State.screen = prevScreen;
                    State.isLiveRound = prevLive;
                    State.liveRevealAtMs = prevReveal;
                    State.liveRoundEndMs = prevEnd;
                    State.timeLeft = prevLeft;
                    State.maxTime = prevMax;
                    State.elapsedSec = prevElapsed;
                  }
                }"""
            )
            assert resync_ok, "syncLiveRoundClock did not resync State.timeLeft on simulated background return"

            # Live Play reaction bar UI & in-place update preserving expanded player word card
            reaction_ui_ok = page.evaluate(
                """() => {
                  const origGetPlayers = LiveRoomController.getScoreboardPlayers;
                  const origWait = LiveRoomController.isWaitingForSubmissions;
                  const origMyR = LiveRoomController.getMyReaction;
                  const origSendR = LiveRoomController.sendReaction;
                  const origUpdateBtns = LiveRoomController.updateScoreboardButtons;
                  const origRecordWinners = LiveRoomController.recordRoundWinners;
                  const origStars = LiveRoomController.getStars;
                  const origStarHtml = LiveRoomController.renderStarBadgeHtml;
                  const prevRecorded = State.roundRecorded;
                  let peerReaction = "";
                  let myReaction = "";
                  try {
                    const mockPlayers = () => ([
                      { id: "me_uid", name: "SmokeTest", avatar: "🐱", isYou: true, isHuman: true, isHost: true, isPending: false, reaction: myReaction, words: ["cart", "star"] },
                      { id: "peer_uid", name: "Maya", avatar: "🦊", isYou: false, isHuman: true, isHost: false, isPending: false, reaction: peerReaction, words: ["cart", "lamp"] }
                    ]);
                    LiveRoomController.getScoreboardPlayers = mockPlayers;
                    LiveRoomController.isWaitingForSubmissions = () => false;
                    LiveRoomController.getMyReaction = () => myReaction;
                    LiveRoomController.sendReaction = (rid) => { myReaction = myReaction === rid ? "" : rid; return myReaction; };
                    LiveRoomController.updateScoreboardButtons = () => {};
                    LiveRoomController.recordRoundWinners = () => {};
                    LiveRoomController.getStars = () => 1;
                    LiveRoomController.renderStarBadgeHtml = () => "";

                    State.config.mode = "party";
                    State.isLiveRound = true;
                    State.liveRoomCode = "TEST81";
                    State.liveRoundNum = 1;
                    State.bots = [];
                    State.roundRecorded = true;
                    liveRevealStage = "revealed";
                    showScreen("scoreboard");
                    renderScoreboard(false);

                    const bar = document.getElementById("liveReactionBar");
                    const btns = document.querySelectorAll("#liveReactionButtons [data-reaction-id]");
                    if (!bar || bar.classList.contains("hidden") || btns.length !== 4) return false;

                    // Expand Maya's word card
                    const mayaCardBefore = document.querySelector('[data-podium-player-id="peer_uid"]');
                    const toggleBtn = mayaCardBefore && mayaCardBefore.querySelector("[data-podium-toggle]");
                    if (!toggleBtn) return false;
                    toggleBtn.click();
                    if (toggleBtn.getAttribute("aria-expanded") !== "true") return false;

                    // Tap smirk reaction
                    const smirkBtn = document.querySelector('#liveReactionButtons [data-reaction-id="smirk"]');
                    if (!smirkBtn) return false;
                    smirkBtn.click();
                    if (!smirkBtn.classList.contains("active")) return false;
                    const myBadge = document.querySelector('[data-podium-reaction="me_uid"]');
                    if (!myBadge || myBadge.classList.contains("is-empty") || myBadge.textContent !== "😏") return false;

                    // Simulate incoming peer reaction refresh (must NOT rebuild DOM or collapse Maya's card)
                    peerReaction = "angry";
                    renderScoreboard(true);
                    const mayaCardAfter = document.querySelector('[data-podium-player-id="peer_uid"]');
                    const stillSameNode = mayaCardAfter === mayaCardBefore;
                    const stillExpanded = mayaCardAfter && mayaCardAfter.querySelector('[data-podium-toggle]')?.getAttribute("aria-expanded") === "true";
                    const peerBadge = document.querySelector('[data-podium-reaction="peer_uid"]');
                    const peerOk = peerBadge && !peerBadge.classList.contains("is-empty") && peerBadge.textContent === "😡";

                    // Toggle own reaction off
                    smirkBtn.click();
                    const cleared = myBadge.classList.contains("is-empty") && !smirkBtn.classList.contains("active");

                    return stillSameNode && stillExpanded && peerOk && cleared;
                  } finally {
                    LiveRoomController.getScoreboardPlayers = origGetPlayers;
                    LiveRoomController.isWaitingForSubmissions = origWait;
                    LiveRoomController.getMyReaction = origMyR;
                    LiveRoomController.sendReaction = origSendR;
                    LiveRoomController.updateScoreboardButtons = origUpdateBtns;
                    LiveRoomController.recordRoundWinners = origRecordWinners;
                    LiveRoomController.getStars = origStars;
                    LiveRoomController.renderStarBadgeHtml = origStarHtml;
                    State.roundRecorded = prevRecorded;
                    State.isLiveRound = false;
                    State.liveRoomCode = "";
                    State.liveRoundNum = 0;
                    liveRevealStage = "idle";
                    showScreen("lobby");
                  }
                }"""
            )
            assert reaction_ui_ok, "Live Play reaction bar or in-place podium update check failed"

            for removed_sel in ("#btnGoogleSignIn", "#partyAuthPanel", "#btnPartySignOut", "#inputQrImage", "#btnOpenPartyRoom", "#headerPartyLabel"):
                assert page.locator(removed_sel).count() == 0, f"Expected removed element '{removed_sel}' to be absent"
            assert page.locator("#leaveRoomConfirmModal").count() == 1, "Expected #leaveRoomConfirmModal in DOM"
            assert_hidden(page, "#leaveRoomConfirmModal")
            assert page.evaluate("() => typeof LiveRoomController.requestLeaveRoom === 'function'"), "Expected LiveRoomController.requestLeaveRoom"

            page.click('#modeGroup [data-mode="party"]')
            page.click("#btnLobbyLivePlay")
            assert_visible(page, "#partyRoomModal")
            assert_visible(page, "#partySignedInPanel")
            assert_visible(page, "#partyTabJoin")
            assert_visible(page, "#partyTabHost")
            assert_visible(page, "#partyPanelJoin")
            assert_visible(page, "#roomJoinInput")
            assert_visible(page, "#btnStartQrScan")
            assert_visible(page, "#openRoomsList")
            modal_subtitle = (page.locator("#partyRoomModal p").first.text_content() or "").strip()
            assert "Online · Up to 10 players" in modal_subtitle and "bot" not in modal_subtitle.lower(), (
                f"Expected simplified Live Play subtitle, got '{modal_subtitle}'"
            )
            assert (page.locator("#partyBannerCount").text_content() or "").strip() == "0/10", "Expected banner count '0/10' while not in a room"
            assert (page.locator("#liveRoomStatusNote").text_content() or "").strip() == "Up to 10 players", "Expected default liveRoomStatusNote 'Up to 10 players'"
            assert page.locator("#btnClosePartyRoom").inner_text().strip() == "✕", "Expected '✕' close button while not in a room"
            assert_no_overflow(page, "party room join tab mobile")

            page.click("#partyTabHost")
            assert_visible(page, "#partyPanelHost")
            assert_visible(page, "#roomVisibilityGroup")
            assert_visible(page, "#btnCreateLiveRoom")
            assert page.locator('#roomVisibilityGroup [data-room-vis="public"].active').count() == 1, "Expected Public visibility active by default"
            page.click('#roomVisibilityGroup [data-room-vis="private"]')
            assert page.locator('#roomVisibilityGroup [data-room-vis="private"].active').count() == 1, "Expected Private visibility active after click"
            assert "Hidden" in (page.locator("#roomVisibilityHint").text_content() or ""), "Expected Private hint text"
            page.click('#roomVisibilityGroup [data-room-vis="public"]')
            assert_no_overflow(page, "party room host tab mobile")

            # Verify inline loading indicator while creating a hosted Live Play room
            page.evaluate("""() => {
              window.__origCreateRoom = window.LiveParty.createRoom;
              window.__resolveCreateRoom = null;
              window.LiveParty.createRoom = () => new Promise(resolve => { window.__resolveCreateRoom = resolve; });
            }""")
            try:
                page.click("#btnCreateLiveRoom")
                pending_state = page.evaluate("""() => {
                  const btn = document.getElementById('btnCreateLiveRoom');
                  const visDisabled = Array.from(document.querySelectorAll('#roomVisibilityGroup button')).every(b => b.disabled);
                  return {
                    disabled: btn.disabled,
                    busy: btn.getAttribute('aria-busy'),
                    hasSpinner: !!btn.querySelector('.btn-spinner'),
                    text: (btn.textContent || '').trim(),
                    visDisabled
                  };
                }""")
                assert pending_state == {
                    "disabled": True,
                    "busy": "true",
                    "hasSpinner": True,
                    "text": "Creating room…",
                    "visDisabled": True,
                }, f"Unexpected #btnCreateLiveRoom pending state: {pending_state}"
                page.evaluate("() => window.__resolveCreateRoom({ ok: false, message: 'Test' })")
                page.wait_for_function("() => !document.getElementById('btnCreateLiveRoom').disabled", timeout=3000)
                restored_state = page.evaluate("""() => {
                  const btn = document.getElementById('btnCreateLiveRoom');
                  const visEnabled = Array.from(document.querySelectorAll('#roomVisibilityGroup button')).every(b => !b.disabled);
                  const authStatus = document.getElementById('partyAuthStatus');
                  return {
                    disabled: btn.disabled,
                    busy: btn.getAttribute('aria-busy'),
                    text: (btn.textContent || '').trim(),
                    visEnabled,
                    statusVisible: !!authStatus && !authStatus.classList.contains('hidden')
                  };
                }""")
                assert restored_state == {
                    "disabled": False,
                    "busy": None,
                    "text": "🎉 Create Live Play Room",
                    "visEnabled": True,
                    "statusVisible": True,
                }, f"Unexpected #btnCreateLiveRoom restored state: {restored_state}"
            finally:
                page.evaluate("""() => {
                  if (window.__origCreateRoom) window.LiveParty.createRoom = window.__origCreateRoom;
                  delete window.__origCreateRoom;
                  delete window.__resolveCreateRoom;
                  const a = document.getElementById('partyAuthStatus');
                  if (a) a.classList.add('hidden');
                }""")

            page.click("#btnClosePartyRoom")
            assert_hidden(page, "#partyRoomModal")

            open_rooms_ok = page.evaluate(
                """() => {
                  const now = 10000000;
                  const sample = [
                    { roomCode: "PRIV01", status: "lobby", isPublic: false, memberIds: ["h1"], botCount: 0, tzOffsetMin: 480, updatedAtMs: now - 1000 },
                    { roomCode: "FULL01", status: "lobby", isPublic: true, memberIds: ["h1","h2","h3","h4","h5","h6","h7","h8","h9","h10"], botCount: 0, tzOffsetMin: 480, updatedAtMs: now - 1000 },
                    { roomCode: "BOTS01", status: "lobby", isPublic: true, memberIds: ["h1","h2","h3","h4","h5","h6","h7","h8"], botCount: 3, tzOffsetMin: 480, updatedAtMs: now - 2000 },
                    { roomCode: "OLD001", status: "lobby", isPublic: true, memberIds: ["h1"], botCount: 0, tzOffsetMin: 480, updatedAtMs: now - (21 * 60 * 1000) },
                    { roomCode: "PLAY01", status: "playing", isPublic: true, memberIds: ["h1"], botCount: 1, tzOffsetMin: 480, updatedAtMs: now - 1000 },
                    { roomCode: "PLAYOK", status: "playing", isPublic: true, memberIds: ["h1"], botCount: 0, timerSec: 90, roundStartAtMs: now - 40000, tzOffsetMin: 480, updatedAtMs: now - 40000 },
                    { roomCode: "PLAYCD", status: "playing", isPublic: true, memberIds: ["h1"], botCount: 0, timerSec: 30, roundStartAtMs: now - 1500, tzOffsetMin: 480, updatedAtMs: now - 1500 },
                    { roomCode: "PLAYLO", status: "playing", isPublic: true, memberIds: ["h1"], botCount: 0, timerSec: 90, roundStartAtMs: now - 65000, tzOffsetMin: 480, updatedAtMs: now - 65000 },
                    { roomCode: "PLAY30", status: "playing", isPublic: true, memberIds: ["h1"], botCount: 0, timerSec: 30, roundStartAtMs: now - 5000, tzOffsetMin: 480, updatedAtMs: now - 5000 },
                    { roomCode: "MINE01", status: "lobby", isPublic: true, memberIds: ["me"], botCount: 0, tzOffsetMin: 480, updatedAtMs: now - 1000 },
                    { roomCode: "FAR001", status: "lobby", isPublic: true, memberIds: ["h2"], botCount: 0, tzOffsetMin: 0, updatedAtMs: now - 500 },
                    { roomCode: "SAME_O", status: "lobby", isPublic: true, memberIds: ["h3"], botCount: 0, tzOffsetMin: 480, updatedAtMs: now - 60000 },
                    { roomCode: "SAME_N", status: "lobby", isPublic: true, memberIds: ["h4"], botCount: 1, tzOffsetMin: 480, updatedAtMs: now - 5000 }
                  ];
                  const res = window.LiveParty.sortAndFilterOpenRooms(sample, {
                    nowMs: now,
                    myTzOffsetMin: 480,
                    myUid: "me"
                  });
                  const codesOk = res.map(r => r.roomCode).join(",") === "PLAYCD,BOTS01,SAME_N,PLAYOK,SAME_O,FAR001";
                  const playOk = res.find(r => r.roomCode === "PLAYOK");
                  const playCd = res.find(r => r.roomCode === "PLAYCD");
                  const remOk = window.LiveParty.getPlayingRoomRemainingMs({ status: "playing", timerSec: 90, roundStartAtMs: now - 40000 }, now) === 53000
                    && window.LiveParty.getPlayingRoomRemainingMs({ status: "playing", timerSec: 30, roundStartAtMs: now - 1500 }, now) === 30000
                    && window.LiveParty.getPlayingRoomRemainingMs({ status: "lobby", timerSec: 90, roundStartAtMs: now }, now) === 0;
                  return codesOk && playOk?.roundLeftSec === 53 && playCd?.roundLeftSec === 30 && remOk;
                }"""
            )
            assert open_rooms_ok, "sortAndFilterOpenRooms mid-round filtering or ordering check failed"

            # QR encode + decode round-trip (0 deg AND rotated 90 deg) for room invite link
            invite_url = f"{base_url}/index.html?room=K7M4XP"
            qr_decode_res = page.evaluate(
                """async (targetUrl) => {
                  const svgStr = QRCode.toSvg(targetUrl, { pixelSize: 210, margin: 4, darkColor: "#000000", lightColor: "#ffffff" });
                  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  try {
                    const img = new Image();
                    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
                    const c = document.createElement('canvas');
                    c.width = 256; c.height = 256;
                    const ctx = c.getContext('2d');
                    ctx.fillStyle = '#fff';
                    ctx.fillRect(0, 0, 256, 256);
                    ctx.drawImage(img, 0, 0, 256, 256);
                    const straight = QRCode.decodeImageData(ctx.getImageData(0, 0, 256, 256).data, 256, 256);

                    const r = document.createElement('canvas');
                    r.width = 256; r.height = 256;
                    const rctx = r.getContext('2d');
                    rctx.fillStyle = '#fff';
                    rctx.fillRect(0, 0, 256, 256);
                    rctx.translate(256, 0);
                    rctx.rotate(Math.PI / 2);
                    rctx.drawImage(img, 0, 0, 256, 256);
                    const rot90 = QRCode.decodeImageData(rctx.getImageData(0, 0, 256, 256).data, 256, 256);
                    return { straight, rot90 };
                  } finally {
                    URL.revokeObjectURL(url);
                  }
                }""",
                invite_url,
            )
            assert qr_decode_res["straight"] == invite_url, f"QR 0° decode mismatch: {qr_decode_res}"
            assert qr_decode_res["rot90"] == invite_url, f"QR 90° decode mismatch: {qr_decode_res}"

            # Deterministic bots (identical output for same seed, capped at 3)
            page.click('#gridGroup [data-grid="4"]')
            page.click("#btnStartGame")
            assert_visible(page, "#screenGame")
            bot_check = page.evaluate(
                """() => {
                  const snap = (bots) => bots.map(b => ({
                    name: b.name,
                    avatarId: b.avatarId,
                    words: Array.from(b.words || []).sort()
                  }));
                  buildBotsForRound(createSeededRng("K7M4XP|1|abcd1234"), 3);
                  const run1 = snap(State.bots);
                  buildBotsForRound(createSeededRng("K7M4XP|1|abcd1234"), 3);
                  const run2 = snap(State.bots);
                  buildBotsForRound(createSeededRng("K7M4XP|1|abcd1234"), 5);
                  const cappedLen = State.bots.length;
                  return {
                    len1: run1.length,
                    cappedLen,
                    identical: JSON.stringify(run1) === JSON.stringify(run2)
                  };
                }"""
            )
            assert bot_check["len1"] == 3, f"Expected 3 deterministic bots, got {bot_check}"
            assert bot_check["cappedLen"] == 3, f"Expected bot count clamped to 3, got {bot_check}"
            assert bot_check["identical"], f"Expected identical deterministic bots across runs: {bot_check}"
            page.click("#btnGameExit")
            assert_visible(page, "#screenLobby")

            # Lobby Win Stars (unit check via controller)
            stars_ok = page.evaluate(
                """() => {
                  LiveRoomController.recordRoundWinners("TEST99", 1, [{ id: "u1", total: 20 }, { id: "u2", total: 12 }]);
                  LiveRoomController.recordRoundWinners("TEST99", 1, [{ id: "u1", total: 20 }, { id: "u2", total: 12 }]); // idempotent
                  LiveRoomController.recordRoundWinners("TEST99", 2, [{ id: "u1", total: 15 }, { id: "u2", total: 15 }]); // tie awards both
                  const s1 = LiveRoomController.getStars("u1");
                  const s2 = LiveRoomController.getStars("u2");
                  const html = LiveRoomController.renderStarBadgeHtml(s1);
                  sessionStorage.removeItem("poggle_room_stars_TEST99");
                  return s1 === 2 && s2 === 1 && html.includes("★2");
                }"""
            )
            assert stars_ok, "Lobby win stars tracking/idempotency/tie check failed"

            # Live Play achievements evaluation (isolated — restores localStorage afterwards)
            live_ach_res = page.evaluate(
                """() => {
                  const KEY = "poggle_party_achievements_v1";
                  const prev = localStorage.getItem(KEY);
                  try {
                    const unlocked = AchievementsStore.evaluateRound({
                      mode: "party",
                      gridSize: 4,
                      durationSec: 90,
                      minLen: 3,
                      botSkill: "sharp",
                      score: 40,
                      wordCount: 8,
                      longWordsCount: 1,
                      uniqueCount: 5,
                      longestLen: 6,
                      maxStreak: 2,
                      isPartyWin: true,
                      beatHardBots: false,
                      winMargin: 0,
                      playerCount: 4,
                      dailyStreak: 0,
                      rotates: 0,
                      hints: 0,
                      pauses: 0,
                      invalids: 0,
                      dupes: 0,
                      maxSameStart: 2,
                      foundQu: false,
                      foundRare: false,
                      foundPalindrome: false,
                      foundVowelHeavy: false,
                      foundDoubleLetter: false,
                      foundPluralPair: false,
                      usedKeyboard: false,
                      isLiveRound: true,
                      isLiveHost: true,
                      isLiveRematch: true,
                      isLiveWin: true,
                      isLiveTieFirst: true,
                      liveHumanCount: 2,
                      liveBotCount: 2,
                      liveLobbyStars: 3,
                      liveWinStreak: 2
                    });
                    return unlocked.map(a => a.id);
                  } finally {
                    if (prev === null) localStorage.removeItem(KEY);
                    else localStorage.setItem(KEY, prev);
                    AchievementsStore.renderDockCount();
                  }
                }"""
            )
            expected_live_ids = {
                "live_first",
                "live_host_1",
                "live_win_1",
                "live_human_win",
                "live_rematch",
                "live_stars_3",
                "live_streak_2",
                "live_squad_4",
                "live_hybrid_win",
                "live_clean_win",
                "live_tie",
            }
            unlocked_live_ids = {aid for aid in live_ach_res if aid.startswith("live_")}
            missing_live_ids = sorted(expected_live_ids - unlocked_live_ids)
            unexpected_live_ids = sorted(unlocked_live_ids - expected_live_ids)
            assert not missing_live_ids, f"Missing unlocked Live Play achievements: {missing_live_ids} (got {sorted(unlocked_live_ids)})"
            assert not unexpected_live_ids, f"Unexpected unlocked Live Play achievements: {unexpected_live_ids}"

            voiceover_ok = page.evaluate(
                """async () => {
                  if (typeof UK_VOICE_CLIPS !== "undefined") return { ok: false, reason: "embedded_still_present" };
                  const keys = VoiceoverEngine.getCueKeys();
                  if (keys.length !== 23) return { ok: false, reason: "len", keys: keys.length };
                  await VoiceoverEngine.preloadPack("all");
                  const loaded = VoiceoverEngine.getLoadedCount();
                  if (loaded !== 23) return { ok: false, reason: "decode", loaded };
                  const mk = (id, isYou, total, base, uniqueCount = 0) => ({
                    id, isYou, total, uniqueCount, scored: [{ word: "test", base, pts: total, unique: uniqueCount > 0 }]
                  });
                  const tieMe = mk("a", true, 30, 30);
                  const streakMe = mk("a", true, 40, 40);
                  const closeMe = mk("a", true, 32, 32);
                  const uniqMe = mk("a", true, 40, 20, 2);
                  const winMe = mk("a", true, 40, 35, 1);
                  const secMe = mk("a", true, 30, 30);
                  const thirdMe = mk("a", true, 15, 15);
                  const checks = [
                    pickMultiplayerResultCue([tieMe, mk("b", false, 30, 30)], tieMe, true, 1) === "mp_tie",
                    pickMultiplayerResultCue([streakMe, mk("b", false, 30, 30)], streakMe, true, 2) === "mp_win_streak",
                    pickMultiplayerResultCue([closeMe, mk("b", false, 30, 30)], closeMe, true, 1) === "mp_win_close",
                    pickMultiplayerResultCue([uniqMe, mk("b", false, 30, 25)], uniqMe, true, 1) === "mp_win_uniques",
                    pickMultiplayerResultCue([winMe, mk("b", false, 30, 25)], winMe, true, 1) === "mp_win",
                    pickMultiplayerResultCue([mk("b", false, 33, 33), secMe], secMe, true, 0) === "mp_close_second",
                    pickMultiplayerResultCue([mk("b", false, 50, 50), mk("c", false, 35, 35), thirdMe], thirdMe, true, 0) === ""
                  ];
                  if (checks.includes(false)) return { ok: false, reason: "cue_map", checks };
                  return { ok: true, loaded };
                }"""
            )
            assert voiceover_ok.get("ok"), f"23-clip voiceover or pickMultiplayerResultCue check failed: {voiceover_ok}"

            # Second independent browser context opening ?room=K7M4XP deep link (default nickname 'You')
            ctx_b = browser.new_context(viewport={"width": 390, "height": 844})
            ctx_b.route(
                re.compile(r"^https?://fonts\.(googleapis|gstatic)\.com/"),
                lambda route: route.fulfill(status=200, content_type="text/css", body=""),
            )
            ctx_b.route(
                re.compile(r"^https?://(firestore|identitytoolkit|securetoken)\.googleapis\.com/"),
                lambda route: route.abort(),
            )
            page_b = ctx_b.new_page()
            page_b.set_default_timeout(10000)
            page_b.on("pageerror", lambda err: page_errors.append(f"[Guest] {err}"))
            page_b.on("requestfailed", lambda req: local_failed_requests.append(f"[Guest] FAILED {req.url}: {req.failure}") if req.url.startswith(origin_prefix) else None)
            page_b.on("response", lambda resp: local_failed_requests.append(f"[Guest] HTTP {resp.status} {resp.url}") if resp.url.startswith(origin_prefix) and resp.status >= 400 else None)
            try:
                page_b.goto(invite_url, wait_until="domcontentloaded")
                wait_for_app_ready(page_b)
                page_b.wait_for_function(
                    "() => typeof window.LiveParty !== 'undefined' && window.LiveParty.getState().ready === true",
                    timeout=15000,
                )
                assert "room=" not in page_b.evaluate("() => window.location.search"), "Expected ?room= stripped from URL after boot"
                assert_visible(page_b, "#partyRoomModal")
                assert_visible(page_b, "#partyPanelJoin")
                prefilled = page_b.locator("#roomJoinInput").input_value()
                assert prefilled == "K7M4XP", f"Expected #roomJoinInput prefilled with 'K7M4XP', got '{prefilled}'"
                page_b.wait_for_selector("#avatarPickerModal", state="visible", timeout=5000)
                assert_visible(page_b, "#avatarPromptBanner")
                page_b.fill("#nicknameInput", "You")
                page_b.click("#btnSaveNickname")
                assert_visible(page_b, "#avatarPickerModal")
                assert_visible(page_b, "#avatarPromptHint")
                page_b.fill("#nicknameInput", "GuestStar")
                page_b.click("#btnSaveNickname")
                assert_hidden(page_b, "#avatarPickerModal")
                assert page_b.evaluate("() => AvatarStore.getNickname()") == "GuestStar", "Expected custom name saved after prompt"
                assert_no_overflow(page_b, "party room deep link mobile")
            finally:
                ctx_b.close()

            early_end_ok = page.evaluate(
                """() => {
                  const early = LiveRoomController.isRoomEndedEarly({
                    status: "finished",
                    timerSec: 90,
                    roundStartAt: { toMillis: () => 100000 },
                    finishedAt: { toMillis: () => 143000 }
                  });
                  const normal = LiveRoomController.isRoomEndedEarly({
                    status: "finished",
                    timerSec: 90,
                    roundStartAt: { toMillis: () => 100000 },
                    finishedAt: { toMillis: () => 193200 }
                  });
                  const playing = LiveRoomController.isRoomEndedEarly({
                    status: "playing",
                    timerSec: 90,
                    roundStartAt: { toMillis: () => 100000 },
                    finishedAt: { toMillis: () => 0 }
                  });
                  return early === true && normal === false && playing === null;
                }"""
            )
            assert early_end_ok, "LiveRoomController.isRoomEndedEarly returned unexpected results"

            cd_vo_ok = page.evaluate(
                """() => new Promise((resolve) => {
                  const tickOk = typeof AudioEngine.countdownTick === "function";
                  if (!tickOk) return resolve({ ok: false, reason: "no_countdown_tick" });
                  const origTrigger = VoiceoverEngine.triggerCue;
                  const origRematch = LiveRoomController.isCurrentRoundRematch;
                  const calls = [];
                  try {
                    VoiceoverEngine.triggerCue = (k) => { calls.push(k); };
                    LiveRoomController.isCurrentRoundRematch = () => false;

                    // 1) Live Play 3-2-1 countdown: voiceover fires immediately during overlay, NOT again on reveal
                    startRound(false, {
                      roomCode: "TEST99",
                      boardNum: 1,
                      roundSeed: "cd_test",
                      gridSize: 4,
                      minLen: 3,
                      timerSec: 90,
                      botCount: 1,
                      botSkill: "sharp",
                      isHost: true,
                      revealAtMs: window.LiveParty.getServerNowMs() + 2800
                    });
                    const cdOv = document.getElementById("roundCountdownOverlay");
                    const liveOverlayVisible = !!(State.inCountdown && cdOv && !cdOv.classList.contains("hidden"));
                    const liveFiredDuringCd = calls.filter(c => c === "mp_round_start").length;
                    if (typeof liveBeginActiveClockFn === "function") liveBeginActiveClockFn();

                    setTimeout(() => {
                      const liveFiredTotal = calls.filter(c => c === "mp_round_start").length;
                      clearTimers();
                      State.isLiveRound = false;
                      showScreen("lobby");

                      // 2) Single-player Party: NO countdown overlay, round_start still fires after 180ms
                      calls.length = 0;
                      State.config.mode = "party";
                      State.config.playerCount = 1;
                      startRound(false, null);
                      const spInCountdown = State.inCountdown;
                      const spOverlayHidden = !cdOv || cdOv.classList.contains("hidden");
                      const spImmediateCalls = calls.length;

                      setTimeout(() => {
                        const spFiredRoundStart = calls.filter(c => c === "round_start").length;
                        clearTimers();
                        showScreen("lobby");
                        VoiceoverEngine.triggerCue = origTrigger;
                        LiveRoomController.isCurrentRoundRematch = origRematch;
                        resolve({
                          ok: liveOverlayVisible && liveFiredDuringCd === 1 && liveFiredTotal === 1
                            && !spInCountdown && spOverlayHidden && spImmediateCalls === 0 && spFiredRoundStart === 1,
                          liveOverlayVisible, liveFiredDuringCd, liveFiredTotal,
                          spInCountdown, spOverlayHidden, spImmediateCalls, spFiredRoundStart,
                          calls
                        });
                      }, 280);
                    }, 280);
                  } catch (e) {
                    clearTimers();
                    State.isLiveRound = false;
                    showScreen("lobby");
                    VoiceoverEngine.triggerCue = origTrigger;
                    LiveRoomController.isCurrentRoundRematch = origRematch;
                    resolve({ ok: false, reason: String(e) });
                  }
                })"""
            )
            assert cd_vo_ok.get("ok"), f"Countdown voiceover timing / single-player isolation check failed: {cd_vo_ok}"

            mid_round_join_ok = page.evaluate(
                """() => new Promise((resolve) => {
                  const origTrigger = VoiceoverEngine.triggerCue;
                  const origRematch = LiveRoomController.isCurrentRoundRematch;
                  const calls = [];
                  try {
                    VoiceoverEngine.triggerCue = (k) => { calls.push(k); };
                    LiveRoomController.isCurrentRoundRematch = () => false;
                    startRound(false, {
                      roomCode: "MIDRND",
                      boardNum: 1,
                      roundSeed: "mid_test",
                      gridSize: 4,
                      minLen: 3,
                      timerSec: 90,
                      botCount: 2,
                      botSkill: "sharp",
                      isHost: false,
                      revealAtMs: window.LiveParty.getServerNowMs() - 25000
                    });
                    const cdOv = document.getElementById("roundCountdownOverlay");
                    const noCountdown = !State.inCountdown && (!cdOv || cdOv.classList.contains("hidden"));
                    const clockOk = State.elapsedSec >= 24 && State.timeLeft >= 63 && State.timeLeft <= 67;
                    setTimeout(() => {
                      const snappyCue = calls.filter(c => c === "round_start").length === 1
                        && calls.filter(c => c === "mp_round_start").length === 0;
                      clearTimers();
                      State.isLiveRound = false;
                      showScreen("lobby");
                      VoiceoverEngine.triggerCue = origTrigger;
                      LiveRoomController.isCurrentRoundRematch = origRematch;
                      resolve({ ok: noCountdown && clockOk && snappyCue, noCountdown, clockOk, snappyCue, elapsedSec: State.elapsedSec, timeLeft: State.timeLeft, calls });
                    }, 280);
                  } catch (e) {
                    clearTimers();
                    State.isLiveRound = false;
                    showScreen("lobby");
                    VoiceoverEngine.triggerCue = origTrigger;
                    LiveRoomController.isCurrentRoundRematch = origRematch;
                    resolve({ ok: false, reason: String(e) });
                  }
                })"""
            )
            assert mid_round_join_ok.get("ok"), f"Mid-round Live Play join check failed: {mid_round_join_ok}"

            # Open Rooms LIVE pill layout & in-place 1s countdown tick (never destroys Join button mid-tap)
            open_rooms_live_ok = page.evaluate(
                """() => new Promise((resolve) => {
                  const origSub = window.LiveParty.subscribeOpenRooms;
                  const origFetch = window.LiveParty.fetchOpenRooms;
                  const origFilter = window.LiveParty.sortAndFilterOpenRooms;
                  const startMs = Date.now() - 20000;
                  const room = {
                    roomCode: "LIVETK",
                    hostUid: "h1",
                    hostName: "PrestonTai",
                    hostAvatarId: "shiba_pup",
                    status: "playing",
                    roundStartAtMs: startMs,
                    roundLeftSec: 70,
                    memberIds: ["h1"],
                    humanCount: 1,
                    botCount: 0,
                    totalSlots: 1,
                    gridSize: 4,
                    minLen: 3,
                    timerSec: 90,
                    botSkill: "sharp",
                    isPublic: true,
                    tzOffsetMin: new Date().getTimezoneOffset(),
                    updatedAtMs: Date.now()
                  };
                  try {
                    window.LiveParty.fetchOpenRooms = async () => ({ ok: true, rooms: [room] });
                    window.LiveParty.subscribeOpenRooms = (cb) => {
                      setTimeout(() => cb({ ok: true, rooms: [room] }), 10);
                      return () => {};
                    };
                    document.getElementById("btnLobbyLivePlay").click();
                    const tabJoin = document.getElementById("partyTabJoin");
                    if (tabJoin) tabJoin.click();
                    const btnRef = document.getElementById("btnRefreshOpenRooms");
                    if (btnRef) btnRef.click();
                    setTimeout(() => {
                      const btnBefore = document.querySelector('#openRoomsList [data-join-room-code="LIVETK"]');
                      const pill = document.querySelector('#openRoomsList [data-live-left="LIVETK"]');
                      const textBefore = pill ? pill.textContent : "";
                      const hostSpan = btnBefore ? btnBefore.parentElement.querySelector(".truncate.text-xs") : null;
                      const hostWidth = hostSpan ? hostSpan.getBoundingClientRect().width : 0;
                      setTimeout(() => {
                        const btnAfter = document.querySelector('#openRoomsList [data-join-room-code="LIVETK"]');
                        const textAfter = pill ? pill.textContent : "";
                        LiveRoomController.closeModal();
                        window.LiveParty.subscribeOpenRooms = origSub;
                        window.LiveParty.fetchOpenRooms = origFetch;
                        window.LiveParty.sortAndFilterOpenRooms = origFilter;
                        resolve({
                          ok: !!btnBefore && btnBefore === btnAfter && !!pill && textBefore !== textAfter && hostWidth >= 60,
                          sameNode: btnBefore === btnAfter,
                          textBefore,
                          textAfter,
                          hostWidth
                        });
                      }, 1300);
                    }, 200);
                  } catch (e) {
                    LiveRoomController.closeModal();
                    window.LiveParty.subscribeOpenRooms = origSub;
                    window.LiveParty.fetchOpenRooms = origFetch;
                    window.LiveParty.sortAndFilterOpenRooms = origFilter;
                    resolve({ ok: false, reason: String(e) });
                  }
                })"""
            )
            assert open_rooms_live_ok.get("ok"), f"Open Rooms LIVE in-place tick / host-width check failed: {open_rooms_live_ok}"

            sync_fixes_ok = page.evaluate(
                """() => {
                  try {
                    const apisOk = typeof window.LiveParty.refreshRoomState === "function"
                      && typeof window.LiveParty.getLastRoomSnapAt === "function"
                      && typeof window.LiveParty.ensureSubmissionsLoaded === "function"
                      && typeof LiveRoomController.canHostSkipSync === "function"
                      && typeof LiveRoomController.getPendingSyncNames === "function"
                      && typeof LiveRoomController.retrySyncNow === "function";

                    // Regression: lifting a finger mid-swipe right after endRound() must NOT add a word
                    State.isLiveRound = false;
                    startRound(false, null);
                    const firstEntry = State.solvedWords.entries().next().value;
                    const path = firstEntry ? firstEntry[1] : [0, 1, 2];
                    State.isSwiping = true;
                    State.pointerMovedTiles = true;
                    State.selectedPath = path.slice();
                    endRound();
                    const locked = State.roundLocked === true;
                    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
                    const foundAfter = State.foundSet.size;
                    const swipingAfter = State.isSwiping;
                    clearTimers();
                    showScreen("lobby");
                    return {
                      ok: apisOk && locked && foundAfter === 0 && !swipingAfter,
                      apisOk,
                      locked,
                      foundAfter,
                      swipingAfter
                    };
                  } catch (e) {
                    clearTimers();
                    showScreen("lobby");
                    return { ok: false, reason: String(e) };
                  }
                }"""
            )
            assert sync_fixes_ok.get("ok"), f"Live Play sync / post-round swipe lock check failed: {sync_fixes_ok}"
            live_mode_ok = page.evaluate(
                """() => {
                  const origInRoom = LiveRoomController.isInRoom;
                  const origRender = LiveRoomController.renderUI;
                  try {
                    LiveRoomController.isInRoom = () => true;
                    LiveRoomController.renderUI = () => {};
                    applyLobbyConfig({ mode: "party" });
                    const slot = document.getElementById("lobbyMiddleSlot");
                    const liveBtn = document.getElementById("btnLobbyLivePlay");
                    return slot.classList.contains("mode-live-room")
                      && !slot.classList.contains("mode-party")
                      && liveBtn.classList.contains("hidden");
                  } finally {
                    LiveRoomController.isInRoom = origInRoom;
                    LiveRoomController.renderUI = origRender;
                    applyLobbyConfig({ mode: "party" });
                  }
                }"""
            )
            assert live_mode_ok, "Expected mode-live-room active, mode-party removed, and #btnLobbyLivePlay hidden inside Live Play room"
            print("PASS [11/11]: Live Play Multiplayer (no sign-in UI, name prompt gate, win stars, QR 0°/90° decode, 0–3 bots, ?room= deep link, mid-round join & LIVE tick)")
        finally:
            browser.close()

    if page_errors or app_console_errors or local_failed_requests:
        details = []
        if page_errors:
            details.append("Page errors:\n  - " + "\n  - ".join(page_errors))
        if app_console_errors:
            details.append("App console errors:\n  - " + "\n  - ".join(app_console_errors))
        if local_failed_requests:
            details.append("Local failed requests:\n  - " + "\n  - ".join(local_failed_requests))
        raise AssertionError("Runtime errors detected:\n" + "\n".join(details))

    print("\nALL CHECKS PASSED: 3/3 static + 11/11 E2E scenarios, 0 page/console errors, 0 failed local requests.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run static and headless Playwright E2E smoke tests for Poggle Party.")
    parser.add_argument("--url", help="Base URL of an already running server (default: start ephemeral local server).")
    args = parser.parse_args()

    repo_root = find_repo_root()
    server = None
    try:
        run_static_checks(repo_root)
        if args.url:
            run_e2e_checks(args.url)
        else:
            server, _, base_url = start_ephemeral_server(repo_root)
            run_e2e_checks(base_url)
    except Exception as exc:  # noqa: BLE001
        print(f"\nFAIL ({type(exc).__name__}): {exc}", file=sys.stderr)
        if not str(exc):
            traceback.print_exc()
        return 1
    finally:
        if server is not None:
            server.shutdown()
            server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
