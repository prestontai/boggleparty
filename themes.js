// =========================================================================
// SEASONAL THEME ENGINE (Auto Seasonal vs. Classic Mode)
// =========================================================================
const ThemeEngine = (() => {
  const THEME_MODE_KEY = "poggle_theme_mode_v1";
  const SEASON_META = {
    cny:          { icon: "🧧", label: "Chinese New Year", meta: "#e81c24", emojis: ["🧧", "🏮", "🐉", "🎆", "🪙", "✨"], mode: "rise",  count: 10, garland: "cny" },
    spring:       { icon: "🌸", label: "Spring",           meta: "#7ad8b9", emojis: ["🌸", "🌷", "🦋", "🌼", "✨"],       mode: "fall",  count: 9,  garland: "" },
    summer:       { icon: "☀️", label: "Summer",           meta: "#24b6f0", emojis: ["☀️", "🫧", "🌴", "🏖️", "🍦"],       mode: "rise",  count: 9,  garland: "" },
    fall:         { icon: "🍂", label: "Fall",             meta: "#ff7324", emojis: ["🍂", "🍁", "🌰", "🌾", "✨"],       mode: "fall",  count: 10, garland: "" },
    halloween:    { icon: "🎃", label: "Halloween",        meta: "#1f0a40", emojis: ["👻", "🦇", "🎃", "🌙", "✨"],       mode: "float", count: 9,  garland: "" },
    thanksgiving: { icon: "🦃", label: "Thanksgiving",     meta: "#f29d4b", emojis: ["🦃", "🥧", "🌽", "🍁", "🍂", "✨"], mode: "fall",  count: 10, garland: "" },
    christmas:    { icon: "🎄", label: "Christmas",        meta: "#6ec8ff", emojis: ["❄️", "❅", "❆", "❄️", "⛄", "❄️", "✨", "🎄", "🎁"], mode: "fall", count: 10, garland: "xmas" },
    classic:      { icon: "🎨", label: "Classic",          meta: "#62d0ff", emojis: [],                                   mode: "fall",  count: 0,  garland: "" }
  };
  const THEME_CLASSES = ["theme-cny", "theme-spring", "theme-summer", "theme-fall", "theme-halloween", "theme-thanksgiving", "theme-christmas"];

  let themeMode = "auto";
  try {
    if (localStorage.getItem(THEME_MODE_KEY) === "classic") themeMode = "classic";
  } catch (_) {}

  function getThemeMode() {
    return themeMode;
  }

  function setThemeMode(mode) {
    themeMode = mode === "classic" ? "classic" : "auto";
    try { localStorage.setItem(THEME_MODE_KEY, themeMode); } catch (_) {}
    applySeasonalTheme(true);
    if (typeof CloudBackup !== "undefined" && typeof CloudBackup.markDirty === "function") CloudBackup.markDirty("prefs");
  }

  function getSeasonalThemeForToday() {
    const m = new Date().getMonth(); // 1=Feb, 2=Mar, 5=Jun, 8=Sep, 9=Oct, 10=Nov, 11=Dec
    if (m === 1) return "cny";
    if (m === 2) return "spring";
    if (m === 5) return "summer";
    if (m === 8) return "fall";
    if (m === 9) return "halloween";
    if (m === 10) return "thanksgiving";
    if (m === 11) return "christmas";
    return "classic";
  }

  function getActiveThemeId() {
    return themeMode === "classic" ? "classic" : getSeasonalThemeForToday();
  }

  function renderSeasonalWhimsy(activeId) {
    const decor = document.getElementById("seasonalDecor");
    const garland = document.getElementById("seasonalGarland");
    const lobbyBadge = document.getElementById("lobbySeasonEmoji");
    const cfg = SEASON_META[activeId] || SEASON_META.classic;

    if (lobbyBadge) {
      if (activeId !== "classic") {
        lobbyBadge.textContent = cfg.icon;
        lobbyBadge.classList.remove("hidden");
      } else {
        lobbyBadge.textContent = "";
        lobbyBadge.classList.add("hidden");
      }
    }

    if (decor) {
      if (!cfg.emojis || !cfg.emojis.length) {
        decor.innerHTML = "";
      } else {
        const items = [];
        for (let i = 0; i < cfg.count; i++) {
          const em = cfg.emojis[i % cfg.emojis.length];
          const leftPct = ((i * 19 + 5) % 94) + 2;
          const dur = (7.5 + (i % 6) * 1.6).toFixed(1);
          const delay = (-1 * ((i * 1.37) % 10)).toFixed(2);
          const sz = (15 + (i % 4) * 5) + "px";
          const topPct = cfg.mode === "float" ? `top:${10 + ((i * 17) % 78)}vh;` : "";
          const cls = cfg.mode === "rise" ? "seasonal-particle rise" : cfg.mode === "float" ? "seasonal-particle float" : "seasonal-particle";
          const posStyle = cfg.mode === "float" ? topPct : `left:${leftPct}%;`;
          items.push(`<span class="${cls}" style="${posStyle}--dur:${dur}s;--delay:${delay}s;--sz:${sz}">${em}</span>`);
        }
        decor.innerHTML = items.join("");
      }
    }

    if (garland) {
      if (cfg.garland === "xmas") {
        const bulbColors = [
          { bg: "#ff2a3c", glow: "0 0 8px #ff2a3c" },
          { bg: "#ffd700", glow: "0 0 8px #ffd700" },
          { bg: "#29e368", glow: "0 0 8px #29e368" },
          { bg: "#4dd2ff", glow: "0 0 8px #4dd2ff" }
        ];
        const bulbs = [];
        for (let i = 0; i < 10; i++) {
          const c = bulbColors[i % bulbColors.length];
          const bd = ((i % 4) * 0.38).toFixed(2);
          bulbs.push(`<span class="xmas-bulb" style="background:${c.bg};box-shadow:${c.glow};--bd:${bd}s"></span>`);
        }
        garland.innerHTML = `<div class="xmas-garland">${bulbs.join("")}</div>`;
      } else if (cfg.garland === "cny") {
        const lanterns = [];
        for (let i = 0; i < 10; i++) {
          const bd = ((i % 3) * 0.45).toFixed(2);
          lanterns.push(`<span class="cny-lantern" style="--bd:${bd}s"></span>`);
        }
        garland.innerHTML = `<div class="xmas-garland">${lanterns.join("")}</div>`;
      } else {
        garland.innerHTML = "";
      }
    }
  }

  function applySeasonalTheme(playFx = false) {
    const activeId = getActiveThemeId();
    THEME_CLASSES.forEach(c => document.body.classList.remove(c));
    if (activeId !== "classic") {
      document.body.classList.add("theme-" + activeId);
    }
    const cfg = SEASON_META[activeId] || SEASON_META.classic;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute("content", cfg.meta);
    renderSeasonalWhimsy(activeId);
    if (playFx) {
      if (typeof AudioEngine !== "undefined") AudioEngine.tileSelect(3);
      if (typeof HapticsEngine !== "undefined") HapticsEngine.trigger("select");
    }
  }

  return {
    SEASON_META,
    THEME_CLASSES,
    getThemeMode,
    setThemeMode,
    getSeasonalThemeForToday,
    getActiveThemeId,
    renderSeasonalWhimsy,
    applySeasonalTheme
  };
})();
