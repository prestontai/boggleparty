// Shared formatting/escaping helpers + local persistence stores (Daily, History, Achievements)
function escapeHtml(raw) {
  return String(raw == null ? "" : raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function formatDateKey(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function formatBotSkillLabel(skill) {
  return skill === "casual" ? "Easy" : skill === "pro" ? "Hard" : "Med";
}

// =========================================================================
// DAILY PUZZLE STORE (STREAKS & 7-DAY HISTORY)
// =========================================================================
const DailyStore = (() => {
  const KEY = "poggle_daily_meta_v1";
  const LEGACY_KEY = "boggle_daily_meta_v1";

  function load() {
    try {
      const raw = localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object"
        ? {
            streak: Number(parsed.streak) || 0,
            bestStreak: Number(parsed.bestStreak) || 0,
            lastDate: String(parsed.lastDate || ""),
            days: parsed.days && typeof parsed.days === "object" ? parsed.days : {},
            syncedDates: parsed.syncedDates && typeof parsed.syncedDates === "object" ? parsed.syncedDates : {}
          }
        : { streak: 0, bestStreak: 0, lastDate: "", days: {}, syncedDates: {} };
    } catch (_) {
      return { streak: 0, bestStreak: 0, lastDate: "", days: {}, syncedDates: {} };
    }
  }

  function save(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {}
  }

  function prevDayKey(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() - 1);
    return formatDateKey(dt);
  }

  function getYesterdayDateKey() {
    const today = typeof getTodayDateKey === "function" ? getTodayDateKey() : formatDateKey(new Date());
    return prevDayKey(today);
  }

  function getDayRecord(dateKey) {
    const data = load();
    const rec = dateKey && data.days ? data.days[dateKey] : null;
    return rec && typeof rec === "object" ? { ...rec } : null;
  }

  function getTotalDaysCompleted() {
    const data = load();
    return Object.keys(data.days || {}).length;
  }

  function isDateSynced(dateKey) {
    const data = load();
    return !!(dateKey && data.syncedDates && data.syncedDates[dateKey]);
  }

  function markDateSynced(dateKey) {
    if (!dateKey) return;
    const data = load();
    data.syncedDates = data.syncedDates && typeof data.syncedDates === "object" ? data.syncedDates : {};
    data.syncedDates[dateKey] = Date.now();
    save(data);
  }

  function getDisplayStreak(data, todayKey) {
    if (!data.streak || !data.lastDate) return 0;
    return (data.lastDate === todayKey || data.lastDate === prevDayKey(todayKey)) ? data.streak : 0;
  }

  function recordCompletion(dateKey, score, words, longest) {
    const data = load();
    const isFirstToday = !data.days[dateKey];
    let beatFirstOnReplay = false;
    if (isFirstToday) {
      data.days[dateKey] = { firstScore: Number(score) || 0, bestScore: Number(score) || 0, words: Number(words) || 0, longest: String(longest || "") };
      if (data.lastDate === prevDayKey(dateKey)) {
        data.streak = (data.streak || 0) + 1;
      } else if (data.lastDate !== dateKey) {
        data.streak = 1;
      }
      data.lastDate = dateKey;
      data.bestStreak = Math.max(data.bestStreak || 0, data.streak);
    } else {
      const prevFirst = Number(data.days[dateKey].firstScore) || 0;
      beatFirstOnReplay = (Number(score) || 0) > prevFirst;
      data.days[dateKey].bestScore = Math.max(Number(data.days[dateKey].bestScore) || 0, Number(score) || 0);
    }
    save(data);
    renderLobbyBadge();
    const dayRec = data.days[dateKey];
    return {
      isFirstToday,
      streak: data.streak,
      firstScore: Number(dayRec.firstScore) || 0,
      bestScore: Number(dayRec.bestScore) || 0,
      words: Number(dayRec.words) || 0,
      longest: String(dayRec.longest || ""),
      totalDays: Object.keys(data.days).length,
      beatFirstOnReplay
    };
  }

  function formatDayShort(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getDay()];
    return { wd, md: `${m}/${d}` };
  }

  function getPast7DateKeys() {
    const keys = [];
    const now = new Date();
    for (let offset = 6; offset >= 0; offset--) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      keys.push(formatDateKey(dt));
    }
    return keys;
  }

  function renderLobbyBadge() {
    const data = load();
    const today = getTodayDateKey();
    const activeStreak = getDisplayStreak(data, today);
    const badge = document.getElementById("dailyStreakBadge");
    if (badge) {
      if (activeStreak > 0) {
        badge.textContent = `🔥${activeStreak}`;
        badge.classList.remove("hidden");
      } else {
        badge.classList.add("hidden");
      }
    }

    const panelDate = document.getElementById("dailyPanelDate");
    const panelStreak = document.getElementById("dailyPanelStreak");
    const panelToday = document.getElementById("dailyPanelTodayStatus");
    const weekGrid = document.getElementById("dailyWeekHistory");
    const weekAvg = document.getElementById("dailyWeekAvg");
    const startBtn = document.getElementById("btnStartGame");

    if (panelDate) {
      const info = formatDayShort(today);
      panelDate.textContent = `Daily Puzzle · ${info.wd} ${info.md}`;
    }
    if (panelStreak) {
      panelStreak.textContent = `🔥 ${activeStreak}-Day Streak`;
    }
    const todayRec = data.days[today];
    if (panelToday) {
      if (todayRec) {
        const firstScore = Number(todayRec.firstScore) || 0;
        const bestScore = Number(todayRec.bestScore) || 0;
        const words = Number(todayRec.words) || 0;
        panelToday.innerHTML = `<span class="text-[#32f58c]">✓ Completed today:</span> <b>${firstScore} pts</b> (${words} words)${bestScore > firstScore ? ` · Best replay: ${bestScore}` : ""}`;
      } else {
        panelToday.textContent = "Ready to play today's official 90s board!";
      }
    }
    if (startBtn && typeof State !== "undefined" && State.config.mode === "daily") {
      startBtn.textContent = todayRec ? "REPLAY DAILY" : "PLAY DAILY PUZZLE";
      startBtn.disabled = false;
    }

    if (weekGrid) {
      const keys = getPast7DateKeys();
      let playedCount = 0;
      let scoreSum = 0;
      weekGrid.innerHTML = keys.map(k => {
        const rec = data.days[k];
        const isToday = k === today;
        const { wd, md } = formatDayShort(k);
        const recScore = rec ? (Number(rec.firstScore) || 0) : 0;
        const recWords = rec ? (Number(rec.words) || 0) : 0;
        if (rec) {
          playedCount++;
          scoreSum += recScore;
        }
        return `
          <div class="flex flex-col items-center justify-center rounded-xl border py-1.5 px-0.5 text-center ${
            isToday
              ? "border-[#ffe600] bg-[#ffe600]/15"
              : rec
                ? "border-[#32f58c]/45 bg-[#32f58c]/15"
                : "border-white/10 bg-white/5 opacity-65"
          }">
            <span class="text-[9px] font-extrabold uppercase ${isToday ? "text-[#ffe600]" : "text-white/75"}">${isToday ? "Today" : wd}</span>
            <span class="mt-0.5 text-xs font-black leading-none ${rec ? "text-[#32f58c]" : "text-white/40"}">${rec ? recScore : "—"}</span>
            <span class="mt-0.5 text-[8px] font-semibold text-white/60">${rec ? `${recWords}w` : md}</span>
          </div>
        `;
      }).join("");

      if (weekAvg) {
        weekAvg.textContent = playedCount > 0
          ? `${playedCount}/7 played · Avg ${Math.round(scoreSum / playedCount)} pts`
          : "No daily rounds yet";
      }
    }
  }

  return {
    load,
    recordCompletion,
    renderLobbyBadge,
    getDayRecord,
    getTotalDaysCompleted,
    isDateSynced,
    markDateSynced,
    getYesterdayDateKey
  };
})();

// =========================================================================
// SCORE HISTORY & LIFETIME STATS STORE (DUAL localStorage + IndexedDB)
// =========================================================================
const HistoryStore = (() => {
  const STORAGE_KEY = "poggle_party_history_v1";
  const LEGACY_STORAGE_KEY = "boggle_party_history_v1";
  const IDB_NAME = "poggle_party_offline_stats_db";
  const IDB_STORE = "kv";
  let cache = [];
  let filterMode = "all";
  let clearArmed = false;
  let clearArmTimer = null;
  let storageModeLabel = "Checking offline storage…";
  let dbPromise = null;

  function openStatsDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) {
          dbPromise = null;
          return resolve(null);
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => { dbPromise = null; };
          db.onversionchange = () => {
            try { db.close(); } catch (_) {}
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          dbPromise = null;
          resolve(null);
        };
      } catch (_) {
        dbPromise = null;
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbGet(key) {
    const db = await openStatsDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }

  async function idbSet(key, val) {
    const db = await openStatsDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) { resolve(false); }
    });
  }

  function readLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function writeLocal(entries) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, 50)));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function init() {
    let persisted = false;
    try {
      if (navigator.storage && navigator.storage.persist) {
        persisted = await navigator.storage.persist();
      }
    } catch (_) {}

    const localArr = readLocal();
    const idbArr = await idbGet(STORAGE_KEY);
    const merged = Array.isArray(idbArr) && idbArr.length >= localArr.length ? idbArr : localArr;
    cache = merged.slice(0, 50);

    const localOk = writeLocal(cache);
    const idbOk = await idbSet(STORAGE_KEY, cache);

    const proto = (window.location && window.location.protocol) || "";
    if (proto === "content:" || (!localOk && !idbOk)) {
      storageModeLabel = "⚠️ Opened from a temporary file URI — browser storage may reset. Open from an https:// host and Add to Home Screen for persistent history.";
    } else if (proto === "file:") {
      storageModeLabel = `✅ Local file storage active (${idbOk ? "IndexedDB" : "localStorage"}) — keep the file in the same folder on your device.`;
    } else {
      storageModeLabel = `✅ Offline storage active (${localOk && idbOk ? "IndexedDB + localStorage" : idbOk ? "IndexedDB" : "localStorage"}${persisted ? " · persistent lock granted" : ""}).`;
    }

    renderLobbyStrip();
    updateHealthBanner();
  }

  function updateHealthBanner() {
    const el = document.getElementById("storageHealthBar");
    if (el) el.textContent = storageModeLabel;
  }

  function load() {
    if (!cache.length) {
      const localArr = readLocal();
      if (localArr.length) cache = localArr;
    }
    return cache;
  }

  function save(entries) {
    cache = entries.slice(0, 50);
    writeLocal(cache);
    idbSet(STORAGE_KEY, cache);
  }

  function record(entry) {
    const list = load().slice();
    list.unshift(entry);
    save(list);
    renderLobbyStrip();
  }

  function computeSummary(list) {
    let highScore = null;
    let longestWord = "";
    let longestMeta = "";
    let mostWords = 0;
    let mostWordsMeta = "";
    let mpGames = 0;
    let mpWins = 0;
    let bestSurvivalSec = 0;

    list.forEach(item => {
      if (!item || typeof item !== "object") return;
      const score = Number(item.score) || 0;
      const wordCount = Number(item.wordCount) || 0;
      const durationSec = Number(item.durationSec) || 0;
      const gridSize = Number(item.gridSize) || 4;
      const playerCount = Number(item.playerCount) || 1;
      const rank = Number(item.rank) || 1;
      const longest = String(item.longest || "");

      if (!highScore || score > (Number(highScore.score) || 0)) highScore = item;
      if (longest.length > longestWord.length) {
        longestWord = longest;
        longestMeta = `${longest.length} letters · ${gridSize}×${gridSize}`;
      }
      if (wordCount > mostWords) {
        mostWords = wordCount;
        mostWordsMeta = `${gridSize}×${gridSize} ${item.mode === "survival" ? "Survival" : durationSec + "s"}`;
      }
      if (item.mode === "party" && playerCount > 1) {
        mpGames++;
        if (rank === 1) mpWins++;
      }
      if (item.mode === "survival" && durationSec > bestSurvivalSec) {
        bestSurvivalSec = durationSec;
      }
    });
    return { highScore, longestWord, longestMeta, mostWords, mostWordsMeta, mpGames, mpWins, bestSurvivalSec, total: list.length };
  }

  function renderLobbyStrip() {
    const list = load();
    const dockBest = document.getElementById("dockBestScore");
    if (!dockBest) return;
    if (!list.length) {
      dockBest.textContent = "Best: —";
      return;
    }
    const s = computeSummary(list);
    dockBest.textContent = s.highScore ? `Best: ${Number(s.highScore.score) || 0}` : "Best: —";
  }

  function renderStatsScreen() {
    updateHealthBanner();
    const list = load();
    const s = computeSummary(list);

    document.getElementById("statHighScore").textContent = s.highScore ? `${Number(s.highScore.score) || 0}` : "—";
    document.getElementById("statHighScoreMeta").textContent = s.highScore
      ? `${Number(s.highScore.gridSize) || 4}×${Number(s.highScore.gridSize) || 4} · ${s.highScore.mode === "survival" ? "Survival" : (Number(s.highScore.durationSec) || 0) + "s"}`
      : "No rounds yet";

    document.getElementById("statLongestWord").textContent = s.longestWord || "—";
    document.getElementById("statLongestMeta").textContent = s.longestMeta || "Play a round!";

    document.getElementById("statMostWords").textContent = s.mostWords ? String(s.mostWords) : "—";
    document.getElementById("statMostWordsMeta").textContent = s.mostWordsMeta || "Single round";

    document.getElementById("statWinSummary").textContent = s.mpGames > 0 ? `${s.mpWins}/${s.mpGames} W` : String(s.total);
    document.getElementById("statBestSurvival").textContent = s.bestSurvivalSec > 0
      ? `Best survival: ${formatTime(s.bestSurvivalSec)}`
      : `${s.total} total round${s.total === 1 ? "" : "s"}`;

    const filtered = filterMode === "all" ? list : list.filter(x => x && x.mode === filterMode);
    document.getElementById("historyCountLabel").textContent = `${filtered.length} round${filtered.length === 1 ? "" : "s"} shown`;

    const box = document.getElementById("historyListContainer");
    if (!filtered.length) {
      box.innerHTML = `<div class="rounded-2xl border border-white/10 bg-[#170b42]/70 p-6 text-center text-xs text-slate-300">No completed rounds yet in this category. Finish a game to log your scores and longest words!</div>`;
      return;
    }

    box.innerHTML = filtered.map(item => {
      const gridSize = Number(item.gridSize) || 4;
      const durationSec = Number(item.durationSec) || 0;
      const playerCount = Number(item.playerCount) || 1;
      const rank = Number(item.rank) || 1;
      const wordCount = Number(item.wordCount) || 0;
      const uniqueCount = Number(item.uniqueCount) || 0;
      const score = Number(item.score) || 0;
      const longest = escapeHtml(item.longest || "—");

      const dt = new Date(item.ts);
      const dateStr = isNaN(dt.getTime()) ? "" : dt.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + " " + dt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      const modeLabel = item.mode === "daily"
        ? "Daily · 90s"
        : item.mode === "survival"
          ? `Survival · ${formatTime(durationSec)}`
          : `Party · ${durationSec}s`;
      const badge = item.mode === "party" && playerCount > 1
        ? (rank === 1
            ? `<span class="rounded-lg border-2 border-[#170838] bg-[#ffe600] px-2 py-0.5 text-[10px] font-black text-[#170838]">🏆 #1/${playerCount}</span>`
            : `<span class="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-200">#${rank}/${playerCount}</span>`)
        : `<span class="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200">${item.mode === "daily" ? "📅 Daily" : (item.mode === "survival" ? "⏱️ Survival" : "Solo")}</span>`;

      return `
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#170838] bg-[#2a166b]/85 px-3.5 py-2.5 text-xs">
          <div class="space-y-0.5">
            <div class="flex flex-wrap items-center gap-1.5">
              ${badge}
              <span class="font-extrabold text-white">${gridSize}×${gridSize} · ${modeLabel}</span>
              <span class="text-[11px] text-slate-300">· ${escapeHtml(dateStr)}</span>
            </div>
            <div class="text-[11px] text-slate-200">
              Words: <b>${wordCount}</b>${uniqueCount ? ` (${uniqueCount} unique 2×)` : ""} · Longest: <b class="uppercase text-[#32f58c]">${longest}</b>
            </div>
          </div>
          <div class="text-right">
            <div class="font-display text-xl font-black text-[#ffe600] leading-none">${score}</div>
            <div class="text-[10px] font-bold uppercase text-slate-300">pts</div>
          </div>
        </div>
      `;
    }).join("");
  }

  function setFilter(f) {
    filterMode = f;
    renderStatsScreen();
  }

  function handleClearClick(btn) {
    if (!clearArmed) {
      clearArmed = true;
      btn.textContent = "Confirm Clear?";
      clearArmTimer = setTimeout(() => {
        clearArmed = false;
        btn.textContent = "Clear";
      }, 3500);
      return;
    }
    clearArmed = false;
    if (clearArmTimer) clearTimeout(clearArmTimer);
    btn.textContent = "Clear";
    cache = [];
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch (_) {}
    idbSet(STORAGE_KEY, []);
    renderLobbyStrip();
    renderStatsScreen();
  }

  return { init, record, renderLobbyStrip, renderStatsScreen, setFilter, handleClearClick };
})();

// =========================================================================
// ACHIEVEMENTS & TROPHY ROOM STORE (120 MILESTONES: 20 PER CATEGORY)
// =========================================================================
const AchievementsStore = (() => {
  const STORAGE_KEY = "poggle_party_achievements_v1";
  const LEGACY_STORAGE_KEY = "boggle_party_achievements_v1";
  let activeFilter = "all";

  const CAT_META = {
    easy:      { label: "Easy",      cls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30" },
    difficult: { label: "Difficult", cls: "bg-rose-500/20 text-rose-300 border-rose-400/30" },
    grindy:    { label: "Grindy",    cls: "bg-amber-500/20 text-amber-300 border-amber-400/30" },
    silly:     { label: "Silly",     cls: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/30" },
    live:      { label: "Live Play", cls: "bg-cyan-500/20 text-cyan-300 border-cyan-400/30" },
    daily:     { label: "Daily",     cls: "bg-yellow-400/20 text-yellow-200 border-yellow-300/35" }
  };

  const DEFS = [
    // ---- EASY (20) ----
    { id: "first_round",   cat: "easy", icon: "🎬", title: "First Round",        desc: "Complete your very first game",                     target: 1,   metric: p => p.roundsPlayed },
    { id: "first_five",    cat: "easy", icon: "🖐️", title: "High Five Words",    desc: "Find 5+ words in a single round",                   target: 5,   metric: p => p.bestWordsInRound },
    { id: "warm_up_10",    cat: "easy", icon: "✍️", title: "Warming Up",         desc: "Find 10+ words in a single round",                  target: 10,  metric: p => p.bestWordsInRound },
    { id: "solo_play",     cat: "easy", icon: "🎧", title: "Solo Explorer",      desc: "Complete a 1-player Solo round",                    target: 1,   metric: p => p.soloRounds },
    { id: "party_win",     cat: "easy", icon: "👑", title: "Party Champion",     desc: "Finish #1 against bots in Party Mode",              target: 1,   metric: p => p.partyWins },
    { id: "easy_win",      cat: "easy", icon: "🧸", title: "Easy Peasy",         desc: "Finish #1 on Easy bot difficulty",                  target: 1,   metric: p => p.easyWins },
    { id: "fresh_angle",   cat: "easy", icon: "🔄", title: "Fresh Perspective",  desc: "Rotate the board 90° during a round",               target: 1,   metric: p => p.totalRotates },
    { id: "little_nudge",  cat: "easy", icon: "💡", title: "Little Nudge",       desc: "Use a lightbulb hint during a round",               target: 1,   metric: p => p.totalHints },
    { id: "daily_1",       cat: "easy", icon: "📅", title: "Day One",            desc: "Complete your first Daily Puzzle",                  target: 1,   metric: p => p.bestDailyStreak },
    { id: "surv_start",    cat: "easy", icon: "⏳", title: "Survival Starter",   desc: "Play your first Survival Mode round",               target: 1,   metric: p => p.survivalRounds },
    { id: "word_5",        cat: "easy", icon: "🔤", title: "Five-Letter Fan",    desc: "Find a 5+ letter word in any round",                target: 5,   metric: p => p.longestWordLen },
    { id: "word_6",        cat: "easy", icon: "📏", title: "Wordsmith",          desc: "Find a 6+ letter word in any round",                target: 6,   metric: p => p.longestWordLen },
    { id: "unique_3",      cat: "easy", icon: "✨", title: "Double Trouble",     desc: "Score 3+ unique (2×) words in one Party round",     target: 3,   metric: p => p.bestUniqueInRound },
    { id: "streak_3_e",    cat: "easy", icon: "💨", title: "Speedy Trio",        desc: "Hit a 3+ word rapid streak (≤0.75s gaps)",          target: 3,   metric: p => p.bestStreak },
    { id: "score_25",      cat: "easy", icon: "🪙", title: "Quarter Score",      desc: "Score 25+ points in a single round",                target: 25,  metric: p => p.bestScore },
    { id: "score_50",      cat: "easy", icon: "🥈", title: "Half Century",       desc: "Score 50+ points in a single round",                target: 50,  metric: p => p.bestScore },
    { id: "blitz_30",      cat: "easy", icon: "⚡", title: "Quick Sprint",       desc: "Finish a 30-second Party blitz round",              target: 1,   metric: p => p.blitzRounds },
    { id: "grid_5x5",      cat: "easy", icon: "🟦", title: "Big Board Beginner", desc: "Complete a round on a 5×5 grid",                    target: 1,   metric: p => (p.gridsPlayed || []).includes(5) ? 1 : 0 },
    { id: "grid_6x6",      cat: "easy", icon: "🟪", title: "Super Grid Sampler", desc: "Complete a round on a 6×6 grid",                    target: 1,   metric: p => (p.gridsPlayed || []).includes(6) ? 1 : 0 },
    { id: "clean_round",   cat: "easy", icon: "🧼", title: "Clean Sweep",        desc: "Finish a round (5+ words) with 0 invalid guesses",  target: 1,   metric: p => p.cleanRounds },

    // ---- DIFFICULT (20) ----
    { id: "hard_slayer",   cat: "difficult", icon: "🔥", title: "Hard Bot Slayer",    desc: "Beat Hard bots in a Party Mode round",              target: 1,   metric: p => p.hardWins },
    { id: "full_house_hd", cat: "difficult", icon: "🏆", title: "Full House Crusher", desc: "Win a 4-player Party round on Hard difficulty",     target: 1,   metric: p => p.hard4pWins },
    { id: "med_4p_win",    cat: "difficult", icon: "🎯", title: "Medium Master",      desc: "Win a 4-player Party round on Medium difficulty",   target: 1,   metric: p => p.med4pWins },
    { id: "word_8",        cat: "difficult", icon: "💎", title: "Lexicon Legend",     desc: "Find an 8+ letter word in any round",               target: 8,   metric: p => p.longestWordLen },
    { id: "word_9",        cat: "difficult", icon: "🦖", title: "9-Letter Monster",   desc: "Find a 9+ letter word in any round",                target: 9,   metric: p => p.longestWordLen },
    { id: "word_10",       cat: "difficult", icon: "👑", title: "10-Letter Titan",    desc: "Find a 10-letter word in any round",                target: 10,  metric: p => p.longestWordLen },
    { id: "speed_5",       cat: "difficult", icon: "⚡", title: "Speed Demon",        desc: "Hit a 5+ word rapid streak (≤0.75s gaps)",          target: 5,   metric: p => p.bestStreak },
    { id: "speed_7",       cat: "difficult", icon: "🚀", title: "Untouchable Blur",   desc: "Hit a 7+ word rapid streak (≤0.75s gaps)",          target: 7,   metric: p => p.bestStreak },
    { id: "unique_15",     cat: "difficult", icon: "🌟", title: "Unique Genius",      desc: "Score 15+ unique (2×) words in one Party round",    target: 15,  metric: p => p.bestUniqueInRound },
    { id: "score_200",     cat: "difficult", icon: "💯", title: "Double Century",     desc: "Score 200+ points in a single round",               target: 200, metric: p => p.bestScore },
    { id: "score_300",     cat: "difficult", icon: "🌠", title: "Triple Century",     desc: "Score 300+ points in a single round",               target: 300, metric: p => p.bestScore },
    { id: "words_50",      cat: "difficult", icon: "⚙️", title: "Word Machine",       desc: "Find 50+ words in a single round",                  target: 50,  metric: p => p.bestWordsInRound },
    { id: "words_75",      cat: "difficult", icon: "🌋", title: "Seventy-Five Club",  desc: "Find 75+ words in a single round",                  target: 75,  metric: p => p.bestWordsInRound },
    { id: "sharpshooter",  cat: "difficult", icon: "🏹", title: "Sharpshooter",       desc: "Find 20+ words in a round with 0 invalid guesses",  target: 1,   metric: p => p.sharpshooterRounds },
    { id: "no_hint_hard",  cat: "difficult", icon: "🧠", title: "No Hints Needed",    desc: "Beat Hard bots without using a single hint",        target: 1,   metric: p => p.hardNoHintWins },
    { id: "blitz_boss",    cat: "difficult", icon: "🏎️", title: "Blitz Boss",         desc: "Score 30+ points in a 30-second round",             target: 30,  metric: p => p.bestBlitzScore },
    { id: "strict_4_win",  cat: "difficult", icon: "🔒", title: "Strictly Four",      desc: "Win a Party round with 4+ min word length",         target: 1,   metric: p => p.min4Wins },
    { id: "strict_5_win",  cat: "difficult", icon: "🗝️", title: "Five-Letter Purist", desc: "Win a Party round with 5+ min word length",         target: 1,   metric: p => p.min5Wins },
    { id: "surv_120",      cat: "difficult", icon: "🛡️", title: "Two-Min Survivor",   desc: "Survive 2+ minutes (120s) in Survival Mode",        target: 120, metric: p => p.bestSurvivalSec },
    { id: "blowout_40",    cat: "difficult", icon: "🥊", title: "Uncontested",        desc: "Win a Party round by 40+ points over 2nd place",    target: 40,  metric: p => p.bestWinMargin },

    // ---- GRINDY (20) ----
    { id: "collector_250",  cat: "grindy", icon: "📚", title: "Word Collector",       desc: "Find 250 total words across all rounds",            target: 250,   metric: p => p.totalWords },
    { id: "collector_1k",   cat: "grindy", icon: "🏛️", title: "Walking Dictionary",   desc: "Find 1,000 total words across all rounds",          target: 1000,  metric: p => p.totalWords },
    { id: "collector_2500", cat: "grindy", icon: "🐉", title: "Grand Lexicographer",  desc: "Find 2,500 total words across all rounds",          target: 2500,  metric: p => p.totalWords },
    { id: "collector_5k",   cat: "grindy", icon: "🌌", title: "Five Thousand Club",   desc: "Find 5,000 total words across all rounds",          target: 5000,  metric: p => p.totalWords },
    { id: "collector_10k",  cat: "grindy", icon: "👑", title: "Ten Thousand Titan",   desc: "Find 10,000 total words across all rounds",         target: 10000, metric: p => p.totalWords },
    { id: "pts_1k",         cat: "grindy", icon: "💰", title: "Point Hoarder",        desc: "Earn 1,000 lifetime points across all rounds",      target: 1000,  metric: p => p.totalPoints },
    { id: "pts_5k",         cat: "grindy", icon: "🏦", title: "Score Tycoon",         desc: "Earn 5,000 lifetime points across all rounds",      target: 5000,  metric: p => p.totalPoints },
    { id: "pts_15k",        cat: "grindy", icon: "💎", title: "Point Mogul",          desc: "Earn 15,000 lifetime points across all rounds",     target: 15000, metric: p => p.totalPoints },
    { id: "rounds_25",      cat: "grindy", icon: "🎟️", title: "Party Regular",        desc: "Complete 25 total rounds",                          target: 25,    metric: p => p.roundsPlayed },
    { id: "rounds_50",      cat: "grindy", icon: "🎉", title: "Fifty Rounds Deep",    desc: "Complete 50 total rounds",                          target: 50,    metric: p => p.roundsPlayed },
    { id: "rounds_100",     cat: "grindy", icon: "🎪", title: "Life of the Party",    desc: "Complete 100 total rounds",                         target: 100,   metric: p => p.roundsPlayed },
    { id: "rounds_250",     cat: "grindy", icon: "🏆", title: "Quarter-Thousand",     desc: "Complete 250 total rounds",                         target: 250,   metric: p => p.roundsPlayed },
    { id: "grid_master",    cat: "grindy", icon: "📐", title: "Grid Master",          desc: "Play on all 3 grid sizes (4×4, 5×5, 6×6)",          target: 3,     metric: p => (p.gridsPlayed || []).length },
    { id: "daily_7",        cat: "grindy", icon: "🗓️", title: "Daily Devotee",        desc: "Reach a 7-day Daily Puzzle streak",                 target: 7,     metric: p => p.bestDailyStreak },
    { id: "daily_30",       cat: "grindy", icon: "📆", title: "Daily Month",          desc: "Reach a 30-day Daily Puzzle streak",                target: 30,    metric: p => p.bestDailyStreak },
    { id: "wins_10",        cat: "grindy", icon: "🥇", title: "Ten-Time Champ",       desc: "Win 10 Party Mode rounds against bots",             target: 10,    metric: p => p.partyWins },
    { id: "wins_25",        cat: "grindy", icon: "🏅", title: "Twenty-Five Wins",     desc: "Win 25 Party Mode rounds against bots",             target: 25,    metric: p => p.partyWins },
    { id: "wins_50",        cat: "grindy", icon: "👑", title: "Fifty-Time Legend",    desc: "Win 50 Party Mode rounds against bots",             target: 50,    metric: p => p.partyWins },
    { id: "hard_vet_10",    cat: "grindy", icon: "⚔️", title: "Hard Mode Veteran",    desc: "Beat Hard bots 10 times",                           target: 10,    metric: p => p.hardWins },
    { id: "long_arch_50",   cat: "grindy", icon: "📜", title: "Long-Word Archivist",  desc: "Find 50 total words of 6+ letters across rounds",   target: 50,    metric: p => p.totalLongWords },

    // ---- SILLY (20) ----
    { id: "dizzy_5",        cat: "silly", icon: "🌀", title: "Dizzy Spells",         desc: "Rotate the board 5+ times in a single round",       target: 5,  metric: p => p.maxRotatesInRound },
    { id: "butterfingers",  cat: "silly", icon: "🙈", title: "Butterfingers",        desc: "Submit 8+ invalid words in a single round",         target: 8,  metric: p => p.maxInvalidsInRound },
    { id: "broken_record",  cat: "silly", icon: "🦜", title: "Broken Record",        desc: "Try submitting an already-found word 3+ times",     target: 3,  metric: p => p.maxDupesInRound },
    { id: "qu_word",        cat: "silly", icon: "🧀", title: "Qu-te Little Word",    desc: "Find any valid word containing QU",                 target: 1,  metric: p => p.foundQuWords },
    { id: "rare_letter",    cat: "silly", icon: "🔤", title: "Rare-Letter Flex",     desc: "Find a word containing X, Z, or J",                 target: 1,  metric: p => p.foundRareLetterWords },
    { id: "minimalist",     cat: "silly", icon: "🐌", title: "Minimalist",           desc: "Finish a round with 1 to 3 words (hey, it counts)", target: 1,  metric: p => p.minimalistRounds },
    { id: "zero_zen",       cat: "silly", icon: "🧘", title: "Zero-Point Zen",       desc: "Finish a round with 0 words (just vibing)",         target: 1,  metric: p => p.zeroWordRounds },
    { id: "survivor_6x6",   cat: "silly", icon: "⏱️", title: "Max Survivor",         desc: "Expand all the way to 6×6 in Survival Mode",        target: 1,  metric: p => p.survivalMaxGrid ? 1 : 0 },
    { id: "night_owl",      cat: "silly", icon: "🦉", title: "Night Owl",            desc: "Finish a round between midnight and 5 AM",          target: 1,  metric: p => p.nightOwlRounds },
    { id: "early_bird",     cat: "silly", icon: "🐦", title: "Early Bird",           desc: "Finish a round between 5 AM and 8 AM",              target: 1,  metric: p => p.earlyBirdRounds },
    { id: "lunch_poggle",   cat: "silly", icon: "🥪", title: "Lunch Break Poggle",   desc: "Finish a round between 12 PM and 2 PM",             target: 1,  metric: p => p.lunchRounds },
    { id: "palindrome",     cat: "silly", icon: "🪞", title: "Palindrome Party",     desc: "Find a palindrome word (reads same backwards!)",    target: 1,  metric: p => p.foundPalindromes },
    { id: "vowel_overload", cat: "silly", icon: "🫧", title: "Vowel Overload",       desc: "Find a single word containing 4+ vowels",           target: 1,  metric: p => p.foundVowelHeavy },
    { id: "double_letters", cat: "silly", icon: "👯", title: "Seeing Double",        desc: "Find a word with consecutive double letters",       target: 1,  metric: p => p.foundDoubleLetters },
    { id: "same_letter_3",  cat: "silly", icon: "🅰️", title: "Alliteration Fan",     desc: "Find 4+ words starting with the same letter",       target: 4,  metric: p => p.maxSameStartInRound },
    { id: "pluralizer",     cat: "silly", icon: "🐑", title: "Pluralizer",           desc: "Find both a word and its -s plural in one round",   target: 1,  metric: p => p.foundPluralPairs },
    { id: "pause_fan",      cat: "silly", icon: "⏸️", title: "Hold That Thought",    desc: "Pause the game 3+ times in a single round",         target: 3,  metric: p => p.maxPausesInRound },
    { id: "hint_addict",    cat: "silly", icon: "🔦", title: "Lamp Lover",           desc: "Tap the lightbulb hint 5+ times in one round",      target: 5,  metric: p => p.maxHintsInRound },
    { id: "kbd_warrior",    cat: "silly", icon: "⌨️", title: "Keyboard Warrior",     desc: "Submit a valid word by typing on a keyboard",       target: 1,  metric: p => p.keyboardRounds },
    { id: "close_call",     cat: "silly", icon: "😅", title: "By a Whisker",         desc: "Win a Party round by 3 points or fewer",            target: 1,  metric: p => p.closeCallWins },

    // ---- LIVE PLAY (20) ----
    { id: "live_first",      cat: "live", icon: "🌐", title: "Online Debut",        desc: "Complete your first Live Play round",                  target: 1,  metric: p => p.liveRounds },
    { id: "live_host_1",     cat: "live", icon: "👑", title: "Party Host",          desc: "Host and complete a Live Play round",                  target: 1,  metric: p => p.liveHostRounds },
    { id: "live_guest_1",    cat: "live", icon: "🎟️", title: "Crash the Party",     desc: "Join a friend's Live Play room and finish a round",    target: 1,  metric: p => p.liveGuestRounds },
    { id: "live_win_1",      cat: "live", icon: "🏆", title: "First Live Victory",  desc: "Win a Live Play round",                                target: 1,  metric: p => p.liveWins },
    { id: "live_human_win",  cat: "live", icon: "🤝", title: "Human Touch",         desc: "Win a Live Play round with 2+ human players",          target: 1,  metric: p => p.liveHumanWins },
    { id: "live_rematch",    cat: "live", icon: "🔁", title: "Run It Back",         desc: "Play a Live Play rematch on the same board",           target: 1,  metric: p => p.liveRematchRounds },
    { id: "live_stars_3",    cat: "live", icon: "⭐", title: "Hat Trick",           desc: "Earn 3+ ★ stars in a single Live Play lobby",          target: 3,  metric: p => p.bestLiveLobbyStars },
    { id: "live_stars_5",    cat: "live", icon: "🌟", title: "Lobby Legend",        desc: "Earn 5+ ★ stars in a single Live Play lobby",          target: 5,  metric: p => p.bestLiveLobbyStars },
    { id: "live_streak_2",   cat: "live", icon: "🔥", title: "Back-to-Back",        desc: "Win 2 Live Play rounds in a row in one lobby",         target: 2,  metric: p => p.bestLiveWinStreak },
    { id: "live_streak_3",   cat: "live", icon: "⚡", title: "Unstoppable",         desc: "Win 3 Live Play rounds in a row in one lobby",         target: 3,  metric: p => p.bestLiveWinStreak },
    { id: "live_squad_4",    cat: "live", icon: "🎉", title: "Squad Up",            desc: "Finish a Live Play round with 4+ total players",       target: 4,  metric: p => p.maxLiveLobbySize },
    { id: "live_full_house", cat: "live", icon: "🏟️", title: "Packed House",        desc: "Finish a Live Play round with 6+ total players",       target: 6,  metric: p => p.maxLiveLobbySize },
    { id: "live_hybrid_win", cat: "live", icon: "🤖", title: "Humans vs. Machines", desc: "Win a Live Play round with both humans and bots",      target: 1,  metric: p => p.liveHybridWins },
    { id: "live_unique_10",  cat: "live", icon: "💎", title: "Original Thinker",    desc: "Score 10+ unique (2×) words in a Live Play round",     target: 10, metric: p => p.bestLiveUnique },
    { id: "live_blowout_25", cat: "live", icon: "💥", title: "Dominant Force",      desc: "Win a Live Play round by 25+ points over 2nd place",   target: 25, metric: p => p.bestLiveMargin },
    { id: "live_clean_win",  cat: "live", icon: "🧼", title: "Flawless Victory",    desc: "Win a Live Play round (5+ words) with 0 invalid guesses", target: 1, metric: p => p.liveCleanWins },
    { id: "live_rounds_10",  cat: "live", icon: "📡", title: "Live Regular",        desc: "Complete 10 Live Play rounds",                         target: 10, metric: p => p.liveRounds },
    { id: "live_wins_10",    cat: "live", icon: "🥇", title: "Ten-Time Live Champ", desc: "Win 10 Live Play rounds",                              target: 10, metric: p => p.liveWins },
    { id: "live_tie",        cat: "live", icon: "👯", title: "Photo Finish",        desc: "Tie for 1st place in a Live Play round",               target: 1,  metric: p => p.liveTies },
    { id: "live_close_win",  cat: "live", icon: "😅", title: "Nerves of Steel",     desc: "Win a Live Play round by 1 to 3 points",               target: 1,  metric: p => p.liveCloseWins },

    // ---- DAILY (20) ----
    { id: "daily_play_3",      cat: "daily", icon: "📅", title: "Getting Habitual",   desc: "Complete Daily Puzzles on 3 different days",                target: 3,   metric: p => p.dailyDaysCompleted },
    { id: "daily_play_10",     cat: "daily", icon: "🗓️", title: "Ten-Day Regular",    desc: "Complete Daily Puzzles on 10 different days",               target: 10,  metric: p => p.dailyDaysCompleted },
    { id: "daily_play_25",     cat: "daily", icon: "📆", title: "Daily Veteran",      desc: "Complete Daily Puzzles on 25 different days",               target: 25,  metric: p => p.dailyDaysCompleted },
    { id: "daily_play_50",     cat: "daily", icon: "🏛️", title: "Fifty Days Strong",  desc: "Complete Daily Puzzles on 50 different days",               target: 50,  metric: p => p.dailyDaysCompleted },
    { id: "daily_streak_3",    cat: "daily", icon: "🔥", title: "Three-Day Flame",    desc: "Reach a 3-day Daily Puzzle streak",                         target: 3,   metric: p => p.bestDailyStreak },
    { id: "daily_streak_14",   cat: "daily", icon: "☄️", title: "Fortnight Fire",     desc: "Reach a 14-day Daily Puzzle streak",                        target: 14,  metric: p => p.bestDailyStreak },
    { id: "daily_score_40",    cat: "daily", icon: "🥉", title: "Daily Bronze",       desc: "Score 40+ points in a Daily Puzzle",                        target: 40,  metric: p => p.bestDailyScore },
    { id: "daily_score_75",    cat: "daily", icon: "🥈", title: "Daily Silver",       desc: "Score 75+ points in a Daily Puzzle",                        target: 75,  metric: p => p.bestDailyScore },
    { id: "daily_score_120",   cat: "daily", icon: "🥇", title: "Daily Gold",         desc: "Score 120+ points in a Daily Puzzle",                       target: 120, metric: p => p.bestDailyScore },
    { id: "daily_words_20",    cat: "daily", icon: "✍️", title: "Daily Wordsmith",    desc: "Find 20+ words in a single Daily Puzzle",                   target: 20,  metric: p => p.bestDailyWords },
    { id: "daily_words_35",    cat: "daily", icon: "⚡", title: "Daily Dynamo",       desc: "Find 35+ words in a single Daily Puzzle",                   target: 35,  metric: p => p.bestDailyWords },
    { id: "daily_long_7",      cat: "daily", icon: "📏", title: "Daily Big Find",     desc: "Find a 7+ letter word in a Daily Puzzle",                   target: 7,   metric: p => p.bestDailyWordLen },
    { id: "daily_clean",       cat: "daily", icon: "🧼", title: "Daily Precision",    desc: "Finish a Daily Puzzle (10+ words) with 0 invalid guesses",  target: 1,   metric: p => p.dailyCleanRounds },
    { id: "daily_no_hint",     cat: "daily", icon: "🧠", title: "Pure Daily",         desc: "Score 50+ points in a Daily Puzzle with 0 hints",           target: 1,   metric: p => p.dailyNoHint50 },
    { id: "daily_replay_beat", cat: "daily", icon: "🔄", title: "Second Wind",        desc: "Beat your official 1st score on a Daily Puzzle replay",     target: 1,   metric: p => p.dailyReplayBeats },
    { id: "daily_weekend",     cat: "daily", icon: "🌅", title: "Weekend Warrior",    desc: "Complete a Daily Puzzle on a Saturday or Sunday",           target: 1,   metric: p => p.dailyWeekendDays },
    { id: "daily_rank_join",   cat: "daily", icon: "🌐", title: "On the Board",       desc: "Post an official score to the Daily Top 100 ranking",       target: 1,   metric: p => p.dailyRankSubmits },
    { id: "daily_rank_top10",  cat: "daily", icon: "🔟", title: "Daily Top 10",       desc: "Place in the Top 10 on the Daily ranking",                  target: 1,   metric: p => p.dailyTop10Finishes },
    { id: "daily_rank_podium", cat: "daily", icon: "🏆", title: "Daily Podium",       desc: "Place in the Top 3 on the Daily ranking",                   target: 1,   metric: p => p.dailyTop3Finishes },
    { id: "daily_rank_1",      cat: "daily", icon: "👑", title: "Daily #1",           desc: "Claim the #1 spot on the Daily ranking",                    target: 1,   metric: p => p.dailyFirstPlaces }
  ];

  function defaultData() {
    return {
      unlocked: {},
      progress: {
        roundsPlayed: 0,
        soloRounds: 0,
        survivalRounds: 0,
        blitzRounds: 0,
        partyWins: 0,
        easyWins: 0,
        med4pWins: 0,
        hardWins: 0,
        hard4pWins: 0,
        hardNoHintWins: 0,
        min4Wins: 0,
        min5Wins: 0,
        closeCallWins: 0,
        cleanRounds: 0,
        sharpshooterRounds: 0,
        longestWordLen: 0,
        bestStreak: 0,
        bestUniqueInRound: 0,
        bestScore: 0,
        bestBlitzScore: 0,
        bestWinMargin: 0,
        bestSurvivalSec: 0,
        bestWordsInRound: 0,
        gridsPlayed: [],
        survivalMaxGrid: false,
        bestDailyStreak: 0,
        totalWords: 0,
        totalPoints: 0,
        totalLongWords: 0,
        totalRotates: 0,
        totalHints: 0,
        maxRotatesInRound: 0,
        maxHintsInRound: 0,
        maxPausesInRound: 0,
        maxInvalidsInRound: 0,
        maxDupesInRound: 0,
        maxSameStartInRound: 0,
        foundQuWords: 0,
        foundRareLetterWords: 0,
        foundPalindromes: 0,
        foundVowelHeavy: 0,
        foundDoubleLetters: 0,
        foundPluralPairs: 0,
        minimalistRounds: 0,
        zeroWordRounds: 0,
        nightOwlRounds: 0,
        earlyBirdRounds: 0,
        lunchRounds: 0,
        keyboardRounds: 0,
        liveRounds: 0,
        liveHostRounds: 0,
        liveGuestRounds: 0,
        liveWins: 0,
        liveHumanWins: 0,
        liveHybridWins: 0,
        liveRematchRounds: 0,
        liveCleanWins: 0,
        liveTies: 0,
        liveCloseWins: 0,
        bestLiveLobbyStars: 0,
        bestLiveWinStreak: 0,
        maxLiveLobbySize: 0,
        bestLiveUnique: 0,
        bestLiveMargin: 0,
        dailyDaysCompleted: 0,
        bestDailyScore: 0,
        bestDailyWords: 0,
        bestDailyWordLen: 0,
        dailyCleanRounds: 0,
        dailyNoHint50: 0,
        dailyReplayBeats: 0,
        dailyWeekendDays: 0,
        dailyRankSubmits: 0,
        dailyTop10Finishes: 0,
        dailyTop3Finishes: 0,
        dailyFirstPlaces: 0
      }
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) return defaultData();
      const parsed = JSON.parse(raw);
      return {
        unlocked: parsed.unlocked || {},
        progress: { ...defaultData().progress, ...(parsed.progress || {}) }
      };
    } catch (_) {
      return defaultData();
    }
  }

  function save(data) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (_) {}
  }

  function evaluateRound(ctx) {
    const data = load();
    const p = data.progress;
    p.roundsPlayed++;
    if (ctx.playerCount === 1 && ctx.mode === "party") p.soloRounds++;
    if (ctx.mode === "survival") {
      p.survivalRounds++;
      p.bestSurvivalSec = Math.max(p.bestSurvivalSec, ctx.durationSec);
    }
    if (ctx.mode === "party" && ctx.durationSec === 30) {
      p.blitzRounds++;
      p.bestBlitzScore = Math.max(p.bestBlitzScore, ctx.score);
    }

    p.totalWords += ctx.wordCount;
    p.totalPoints += ctx.score;
    p.totalLongWords += ctx.longWordsCount;
    p.bestScore = Math.max(p.bestScore, ctx.score);
    p.bestWordsInRound = Math.max(p.bestWordsInRound, ctx.wordCount);
    p.longestWordLen = Math.max(p.longestWordLen, ctx.longestLen);
    p.bestStreak = Math.max(p.bestStreak, ctx.maxStreak);
    p.bestUniqueInRound = Math.max(p.bestUniqueInRound, ctx.uniqueCount);
    if (!p.gridsPlayed.includes(ctx.gridSize)) p.gridsPlayed.push(ctx.gridSize);

    if (ctx.isPartyWin) {
      p.partyWins++;
      if (ctx.botSkill === "casual") p.easyWins++;
      if (ctx.botSkill === "sharp" && ctx.playerCount >= 4) p.med4pWins++;
      if (ctx.minLen === 4) p.min4Wins++;
      if (ctx.minLen >= 5) p.min5Wins++;
      if (ctx.winMargin > 0) p.bestWinMargin = Math.max(p.bestWinMargin, ctx.winMargin);
      if (ctx.winMargin >= 0 && ctx.winMargin <= 3) p.closeCallWins++;
    }
    if (ctx.beatHardBots) {
      p.hardWins++;
      if (ctx.playerCount >= 4) p.hard4pWins++;
      if (ctx.hints === 0) p.hardNoHintWins++;
    }
    if (ctx.isLiveRound) {
      p.liveRounds++;
      if (ctx.isLiveHost) p.liveHostRounds++;
      else p.liveGuestRounds++;
      if (ctx.isLiveRematch) p.liveRematchRounds++;
      p.maxLiveLobbySize = Math.max(p.maxLiveLobbySize, Number(ctx.playerCount) || 0);
      p.bestLiveUnique = Math.max(p.bestLiveUnique, Number(ctx.uniqueCount) || 0);
      p.bestLiveLobbyStars = Math.max(p.bestLiveLobbyStars, Number(ctx.liveLobbyStars) || 0);
      p.bestLiveWinStreak = Math.max(p.bestLiveWinStreak, Number(ctx.liveWinStreak) || 0);
      if (ctx.isLiveTieFirst) p.liveTies++;
      if (ctx.isLiveWin) {
        p.liveWins++;
        if ((Number(ctx.liveHumanCount) || 0) >= 2) p.liveHumanWins++;
        if ((Number(ctx.liveHumanCount) || 0) >= 2 && (Number(ctx.liveBotCount) || 0) >= 1) p.liveHybridWins++;
        if (ctx.wordCount >= 5 && ctx.invalids === 0) p.liveCleanWins++;
        if (ctx.winMargin > 0) p.bestLiveMargin = Math.max(p.bestLiveMargin, ctx.winMargin);
        if (ctx.winMargin >= 1 && ctx.winMargin <= 3) p.liveCloseWins++;
      }
    }
    if (ctx.mode === "survival" && ctx.gridSize >= 6) p.survivalMaxGrid = true;
    if (ctx.dailyStreak) p.bestDailyStreak = Math.max(p.bestDailyStreak, ctx.dailyStreak);
    if (ctx.mode === "daily") {
      p.dailyDaysCompleted = Math.max(p.dailyDaysCompleted, Number(ctx.dailyTotalDays) || 1);
      p.bestDailyScore = Math.max(p.bestDailyScore, Number(ctx.score) || 0);
      p.bestDailyWords = Math.max(p.bestDailyWords, Number(ctx.wordCount) || 0);
      p.bestDailyWordLen = Math.max(p.bestDailyWordLen, Number(ctx.longestLen) || 0);
      if (ctx.wordCount >= 10 && ctx.invalids === 0) p.dailyCleanRounds++;
      if (ctx.score >= 50 && ctx.hints === 0) p.dailyNoHint50++;
      if (ctx.dailyReplayBeat) p.dailyReplayBeats++;
      if (ctx.dailyIsWeekend) p.dailyWeekendDays++;
    }

    if (ctx.wordCount >= 5 && ctx.invalids === 0) p.cleanRounds++;
    if (ctx.wordCount >= 20 && ctx.invalids === 0) p.sharpshooterRounds++;

    p.totalRotates += ctx.rotates;
    p.totalHints += ctx.hints;
    p.maxRotatesInRound = Math.max(p.maxRotatesInRound, ctx.rotates);
    p.maxHintsInRound = Math.max(p.maxHintsInRound, ctx.hints);
    p.maxPausesInRound = Math.max(p.maxPausesInRound, ctx.pauses);
    p.maxInvalidsInRound = Math.max(p.maxInvalidsInRound, ctx.invalids);
    p.maxDupesInRound = Math.max(p.maxDupesInRound, ctx.dupes);
    p.maxSameStartInRound = Math.max(p.maxSameStartInRound, ctx.maxSameStart);

    if (ctx.foundQu) p.foundQuWords++;
    if (ctx.foundRare) p.foundRareLetterWords++;
    if (ctx.foundPalindrome) p.foundPalindromes++;
    if (ctx.foundVowelHeavy) p.foundVowelHeavy++;
    if (ctx.foundDoubleLetter) p.foundDoubleLetters++;
    if (ctx.foundPluralPair) p.foundPluralPairs++;
    if (ctx.wordCount >= 1 && ctx.wordCount <= 3) p.minimalistRounds++;
    if (ctx.wordCount === 0) p.zeroWordRounds++;
    if (ctx.usedKeyboard) p.keyboardRounds++;

    const hr = new Date().getHours();
    if (hr >= 0 && hr < 5) p.nightOwlRounds++;
    if (hr >= 5 && hr < 8) p.earlyBirdRounds++;
    if (hr >= 12 && hr < 14) p.lunchRounds++;

    const newlyUnlocked = [];
    DEFS.forEach(def => {
      if (!data.unlocked[def.id] && def.metric(p) >= def.target) {
        data.unlocked[def.id] = Date.now();
        newlyUnlocked.push(def);
      }
    });

    save(data);
    renderDockCount();
    return newlyUnlocked;
  }

  function renderDockCount() {
    const data = load();
    const count = Object.keys(data.unlocked).length;
    const el = document.getElementById("dockAchCount");
    if (el) el.textContent = `${count} / ${DEFS.length}`;
  }

  function setFilter(cat) {
    activeFilter = cat;
    renderScreen();
  }

  function renderScreen() {
    const data = load();
    const p = data.progress;
    const unlockedCount = Object.keys(data.unlocked).length;

    const sub = document.getElementById("achSummarySub");
    if (sub) sub.textContent = `${unlockedCount} of ${DEFS.length} unlocked`;
    const bar = document.getElementById("achOverallBar");
    if (bar) bar.style.width = `${Math.round((unlockedCount / DEFS.length) * 100)}%`;

    const grid = document.getElementById("achievementsGrid");
    if (!grid) return;

    const list = activeFilter === "all" ? DEFS : DEFS.filter(d => d.cat === activeFilter);
    const sorted = list.slice().sort((a, b) => (data.unlocked[b.id] ? 1 : 0) - (data.unlocked[a.id] ? 1 : 0));

    grid.innerHTML = sorted.map(def => {
      const isUnlocked = !!data.unlocked[def.id];
      const cur = Math.min(def.target, def.metric(p));
      const pct = Math.min(100, Math.round((cur / def.target) * 100));
      const cm = CAT_META[def.cat];
      return `
        <div class="rounded-2xl border-2 ${isUnlocked ? "border-[#32f58c] bg-gradient-to-br from-[#2a166b] to-[#1b3a5c] shadow-[0_4px_0_#170838]" : "border-[#170838] bg-[#170b42]/80 opacity-85"} p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#170838] ${isUnlocked ? "bg-[#ffe600]" : "bg-[#2a166b] grayscale"} text-lg">${def.icon}</span>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-xs sm:text-sm font-black ${isUnlocked ? "text-white" : "text-slate-300"}">${def.title}</span>
                  <span class="rounded border px-1.5 py-0.2 text-[9px] font-bold uppercase ${cm.cls}">${cm.label}</span>
                </div>
                <div class="text-[11px] text-slate-300 leading-snug mt-0.5">${def.desc}</div>
              </div>
            </div>
            ${isUnlocked
              ? '<span class="shrink-0 rounded-md bg-[#32f58c] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#170838]">✓</span>'
              : `<span class="shrink-0 text-[10px] font-extrabold text-slate-400">${cur}/${def.target}</span>`
            }
          </div>
          <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/30">
            <div class="h-full rounded-full ${isUnlocked ? "bg-[#32f58c]" : "bg-[#ff2e93]"}" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    }).join("");
  }

  function evaluateDailyRank({ dateKey, rank, totalPlayers } = {}) {
    const r = Number(rank) || 0;
    if (r < 1) return [];
    const data = load();
    const p = data.progress;
    p.dailyRankSubmits = Math.max(p.dailyRankSubmits, 1);
    if (r <= 10) p.dailyTop10Finishes = Math.max(p.dailyTop10Finishes, 1);
    if (r <= 3) p.dailyTop3Finishes = Math.max(p.dailyTop3Finishes, 1);
    if (r === 1) p.dailyFirstPlaces = Math.max(p.dailyFirstPlaces, 1);

    const newlyUnlocked = [];
    DEFS.forEach(def => {
      if (!data.unlocked[def.id] && def.metric(p) >= def.target) {
        data.unlocked[def.id] = Date.now();
        newlyUnlocked.push(def);
      }
    });

    save(data);
    renderDockCount();
    return newlyUnlocked;
  }

  return { load, evaluateRound, evaluateDailyRank, renderDockCount, renderScreen, setFilter };
})();

// =========================================================================
// DAILY TOP 100 LEADERBOARD UI CONTROLLER
// =========================================================================
const DailyLeaderboardUI = (() => {
  let activeTab = "today";
  let modalWired = false;
  let lastFetchKey = "";
  const cache = new Map(); // dateKey -> { ts, res }

  function rankEntries(entries, myUid = "") {
    if (window.LiveParty && typeof window.LiveParty.rankDailyEntries === "function") {
      return window.LiveParty.rankDailyEntries(entries, myUid);
    }
    const list = Array.isArray(entries) ? entries.slice() : [];
    list.sort((a, b) => {
      const scoreDiff = (Number(b.score) || 0) - (Number(a.score) || 0);
      if (scoreDiff !== 0) return scoreDiff;
      const wordDiff = (Number(b.wordCount) || 0) - (Number(a.wordCount) || 0);
      if (wordDiff !== 0) return wordDiff;
      const aMs = (Number(a.createdAtMs) || 0) > 0 ? Number(a.createdAtMs) : Number.MAX_SAFE_INTEGER;
      const bMs = (Number(b.createdAtMs) || 0) > 0 ? Number(b.createdAtMs) : Number.MAX_SAFE_INTEGER;
      if (aMs !== bMs) return aMs - bMs;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    const top = list.slice(0, 100).map((e, idx) => ({ ...e, rank: idx + 1 }));
    const myEntry = myUid ? (top.find((e) => e.uid === myUid) || null) : null;
    return { entries: top, myRank: myEntry ? myEntry.rank : 0, myEntry };
  }

  function resolveWithProfiles(entries, profilesByUid) {
    if (window.LiveParty && typeof window.LiveParty.resolveDailyEntriesWithProfiles === "function") {
      return window.LiveParty.resolveDailyEntriesWithProfiles(entries, profilesByUid);
    }
    const list = Array.isArray(entries) ? entries : [];
    return list.map((e) => {
      const uid = e && typeof e.uid === "string" ? e.uid : "";
      let prof = null;
      if (profilesByUid instanceof Map) {
        prof = uid ? (profilesByUid.get(uid) || null) : null;
      } else if (profilesByUid && typeof profilesByUid === "object" && uid) {
        prof = profilesByUid[uid] || null;
      }
      return {
        ...e,
        name: (prof && prof.name) || (e && e.name) || "Player",
        avatarId: (prof && prof.avatarId) || (e && e.avatarId) || "shiba_pup"
      };
    });
  }

  function invalidateCache() {
    cache.clear();
  }

  function getAvatarSvg(avatarId) {
    if (typeof AvatarStore !== "undefined" && typeof AvatarStore.getSvgById === "function") {
      return AvatarStore.getSvgById(avatarId);
    }
    return "🎮";
  }

  function hasCustomName() {
    if (typeof AvatarStore !== "undefined" && typeof AvatarStore.hasCustomName === "function") {
      return AvatarStore.hasCustomName();
    }
    return true;
  }

  function getDateKeyForTab(tab) {
    if (tab === "yesterday") {
      return DailyStore.getYesterdayDateKey();
    }
    return typeof getTodayDateKey === "function" ? getTodayDateKey() : formatDateKey(new Date());
  }

  function renderRowsHtml(entries, myUid = "") {
    if (!Array.isArray(entries) || !entries.length) return "";
    return entries.map((e, idx) => {
      const rank = Number(e.rank) || (idx + 1);
      const isMe = !!(myUid && e.uid === myUid);
      const displayName = (isMe && typeof AvatarStore !== "undefined" && typeof AvatarStore.getNickname === "function")
        ? AvatarStore.getNickname()
        : (e.name || "Player");
      const displayAvatarId = (isMe && typeof AvatarStore !== "undefined" && typeof AvatarStore.getCurrent === "function")
        ? AvatarStore.getCurrent().id
        : (e.avatarId || "shiba_pup");
      const rankLabel = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;
      const rowCls = isMe
        ? "border-[#32f58c]/70 bg-gradient-to-r from-[#234f6e]/90 to-[#2a1869]/90"
        : "border-white/10 bg-[#170b42]/75";
      const longestText = e.longest ? ` · ${escapeHtml(String(e.longest).toUpperCase())}` : "";
      return `
        <div ${isMe ? 'data-daily-me="1" ' : ""}class="flex items-center justify-between gap-2 rounded-xl border ${rowCls} px-2.5 py-1.5">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-7 shrink-0 text-center text-xs font-black tabular-nums ${rank <= 3 ? "text-base leading-none" : "text-purple-200"}">${rankLabel}</span>
            <span class="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/20 bg-[#2d0854]">${getAvatarSvg(displayAvatarId)}</span>
            <div class="min-w-0">
              <div class="flex items-center gap-1 min-w-0">
                <span class="truncate text-xs font-black ${isMe ? "text-[#32f58c]" : "text-white"}">${escapeHtml(displayName)}</span>
                ${isMe ? '<span class="shrink-0 rounded bg-[#32f58c] px-1 py-0.2 text-[8px] font-black uppercase text-[#170838]">YOU</span>' : ""}
              </div>
              <div class="truncate text-[10px] font-semibold text-purple-200/80">${Number(e.wordCount) || 0} words${longestText}</div>
            </div>
          </div>
          <div class="shrink-0 text-right">
            <div class="font-display text-sm font-black leading-none tabular-nums ${isMe ? "text-[#ffe600]" : "text-white"}">${Number(e.score) || 0}</div>
            <div class="text-[9px] font-bold uppercase text-purple-200/70">pts</div>
          </div>
        </div>
      `;
    }).join("");
  }

  function appendUnlockedBanner(newlyUnlocked) {
    if (!Array.isArray(newlyUnlocked) || !newlyUnlocked.length) return;
    const achBanner = document.getElementById("newAchBanner");
    if (!achBanner) return;
    const extra = newlyUnlocked.map(a => `${a.icon} ${a.title}`).join(" · ");
    if (!achBanner.classList.contains("hidden") && achBanner.textContent) {
      achBanner.textContent = `${achBanner.textContent} · ${extra}`;
    } else {
      achBanner.textContent = `🏅 Achievement${newlyUnlocked.length > 1 ? "s" : ""} Unlocked: ${extra}`;
      achBanner.classList.remove("hidden");
    }
  }

  function updateLobbyBadgeFromCache(dateKey) {
    const dk = dateKey || getDateKeyForTab("today");
    const badge = document.getElementById("dailyLobbyRankBadge");
    if (!badge) return;
    const cached = cache.get(dk);
    if (cached && cached.res && cached.res.ok && cached.res.myRank > 0) {
      badge.textContent = `#${cached.res.myRank} · View →`;
    } else if (cached && cached.res && cached.res.ok && cached.res.total > 0) {
      badge.textContent = `${cached.res.total} ranked · View →`;
    } else {
      badge.textContent = "View →";
    }
  }

  function toggleSetNameBtn(id, show) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("hidden", !show);
  }

  async function ensureTodaySubmitted(dateKey) {
    if (!window.LiveParty || typeof window.LiveParty.submitDailyScore !== "function") return;
    const rec = DailyStore.getDayRecord(dateKey);
    if (!rec || DailyStore.isDateSynced(dateKey)) return;
    const name = (typeof AvatarStore !== "undefined" && AvatarStore.getNickname) ? AvatarStore.getNickname() : "You";
    const avatarId = (typeof AvatarStore !== "undefined" && AvatarStore.getCurrent) ? AvatarStore.getCurrent().id : "shiba_pup";
    const subRes = await window.LiveParty.submitDailyScore({
      dateKey,
      score: Number(rec.firstScore) || 0,
      wordCount: Number(rec.words) || 0,
      longest: String(rec.longest || ""),
      name,
      avatarId
    });
    if (subRes && subRes.ok) {
      DailyStore.markDateSynced(dateKey);
    }
  }

  const inFlightByDate = new Map();

  function fetchAndCache(dateKey, { submitFirst = false, forceRefresh = false } = {}) {
    const dk = dateKey || getDateKeyForTab("today");
    if (!forceRefresh) {
      const cached = cache.get(dk);
      if (cached && (Date.now() - cached.ts) < 30000 && cached.res && cached.res.ok) {
        return Promise.resolve(cached.res);
      }
      if (inFlightByDate.has(dk)) {
        return inFlightByDate.get(dk);
      }
    }
    const promise = (async () => {
      try {
        if (submitFirst) {
          await ensureTodaySubmitted(dk);
        }
        const res = await window.LiveParty.fetchDailyLeaderboard(dk, 100);
        if (res && res.ok) {
          cache.set(dk, { ts: Date.now(), res });
          if (dk === getDateKeyForTab("today")) {
            updateLobbyBadgeFromCache(dk);
          }
        }
        return res;
      } finally {
        if (inFlightByDate.get(dk) === promise) {
          inFlightByDate.delete(dk);
        }
      }
    })();
    inFlightByDate.set(dk, promise);
    return promise;
  }

  function prefetchToday() {
    if (!window.LiveParty || typeof window.LiveParty.fetchDailyLeaderboard !== "function") return;
    fetchAndCache(getDateKeyForTab("today"), { submitFirst: true, forceRefresh: false }).catch(() => {});
  }

  async function syncAndLoadForScoreboard(dateKey) {
    const dk = dateKey || getDateKeyForTab("today");
    const listEl = document.getElementById("dailyScoreboardRankList");
    const pillEl = document.getElementById("dailyYourRankPill");
    if (pillEl) pillEl.textContent = "Syncing…";
    if (listEl) {
      listEl.innerHTML = '<div class="py-4 text-center text-xs font-bold text-purple-200/80">Loading today\'s Top 100…</div>';
    }
    toggleSetNameBtn("btnDailyRankSetName", !hasCustomName());

    if (!window.LiveParty || typeof window.LiveParty.fetchDailyLeaderboard !== "function") {
      if (pillEl) pillEl.textContent = "Offline";
      if (listEl) {
        listEl.innerHTML = '<div class="py-4 text-center text-xs font-bold text-purple-200/80">Rankings available when online.</div>';
      }
      return;
    }

    const res = await fetchAndCache(dk, { submitFirst: true, forceRefresh: true });
    if (res && res.ok) {
      if (pillEl) {
        pillEl.textContent = res.myRank > 0 ? `You: #${res.myRank} / ${res.total}` : `${res.total} players`;
      }
      if (listEl) {
        listEl.innerHTML = res.entries.length
          ? renderRowsHtml(res.entries, res.myUid)
          : '<div class="py-4 text-center text-xs font-bold text-purple-200/80">No scores posted yet today!</div>';
        const myRow = listEl.querySelector('[data-daily-me="1"]');
        if (myRow) {
          myRow.classList.add("rank-slot-pop");
          requestAnimationFrame(() => {
            try { myRow.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {}
          });
        }
      }
      if (res.myRank > 0) {
        const newly = AchievementsStore.evaluateDailyRank({ dateKey: dk, rank: res.myRank, totalPlayers: res.total });
        appendUnlockedBanner(newly);
      }
    } else {
      if (pillEl) pillEl.textContent = "Offline";
      if (listEl) {
        listEl.innerHTML = `<div class="py-4 text-center text-xs font-bold text-purple-200/80">${escapeHtml((res && res.message) || "Rankings unavailable right now.")}</div>`;
      }
    }
  }

  async function loadModalTab(tab, forceRefresh = false) {
    activeTab = tab === "yesterday" ? "yesterday" : "today";
    const tToday = document.getElementById("dailyLbTabToday");
    const tYest = document.getElementById("dailyLbTabYesterday");
    if (tToday) tToday.classList.toggle("active", activeTab === "today");
    if (tYest) tYest.classList.toggle("active", activeTab === "yesterday");

    const dk = getDateKeyForTab(activeTab);
    lastFetchKey = dk;
    const summaryEl = document.getElementById("dailyLbSummary");
    const listEl = document.getElementById("dailyLbList");
    toggleSetNameBtn("btnDailyLbSetName", activeTab === "today" && !hasCustomName());

    const cached = cache.get(dk);
    if (!forceRefresh && cached && Date.now() - cached.ts < 30000 && cached.res && cached.res.ok) {
      const res = cached.res;
      if (summaryEl) {
        summaryEl.textContent = res.myRank > 0
          ? `${dk} · You ranked #${res.myRank} of ${res.total}`
          : `${dk} · Top ${res.total} official 1st-try scores`;
      }
      if (listEl) {
        listEl.innerHTML = res.entries.length
          ? renderRowsHtml(res.entries, res.myUid)
          : '<div class="py-6 text-center text-xs font-bold text-purple-200/80">No scores recorded for this day yet.</div>';
      }
      return;
    }

    if (summaryEl) summaryEl.textContent = `${dk} · Loading Top 100…`;
    if (listEl) {
      listEl.innerHTML = '<div class="py-6 text-center text-xs font-bold text-purple-200/80">Fetching leaderboard…</div>';
    }

    if (!window.LiveParty || typeof window.LiveParty.fetchDailyLeaderboard !== "function") {
      if (summaryEl) summaryEl.textContent = `${dk} · Offline`;
      if (listEl) {
        listEl.innerHTML = '<div class="py-6 text-center text-xs font-bold text-purple-200/80">Daily Rankings need an internet connection.</div>';
      }
      return;
    }

    const res = await fetchAndCache(dk, { submitFirst: activeTab === "today", forceRefresh });
    if (lastFetchKey !== dk) return;
    if (res && res.ok) {
      if (activeTab === "today" && res.myRank > 0) {
        const newly = AchievementsStore.evaluateDailyRank({ dateKey: dk, rank: res.myRank, totalPlayers: res.total });
        appendUnlockedBanner(newly);
      }
      if (summaryEl) {
        summaryEl.textContent = res.myRank > 0
          ? `${dk} · You ranked #${res.myRank} of ${res.total}`
          : `${dk} · Top ${res.total} official 1st-try scores`;
      }
      if (listEl) {
        listEl.innerHTML = res.entries.length
          ? renderRowsHtml(res.entries, res.myUid)
          : '<div class="py-6 text-center text-xs font-bold text-purple-200/80">No scores recorded for this day yet.</div>';
      }
    } else {
      if (summaryEl) summaryEl.textContent = `${dk} · Unavailable`;
      if (listEl) {
        listEl.innerHTML = `<div class="py-6 text-center text-xs font-bold text-purple-200/80">${escapeHtml((res && res.message) || "Could not load Daily Ranking right now.")}</div>`;
      }
    }
  }

  function openModal(tab = "today") {
    const modal = document.getElementById("dailyLeaderboardModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    loadModalTab(tab, false);
  }

  function closeModal() {
    const modal = document.getElementById("dailyLeaderboardModal");
    if (modal) modal.classList.add("hidden");
  }

  function promptSetNameForRanking() {
    if (typeof AvatarStore === "undefined" || typeof AvatarStore.openModal !== "function") return;
    AvatarStore.openModal({
      requireCustomName: true,
      promptText: "Pick a display name for the Daily Top 100 leaderboard!",
      onComplete: () => {
        toggleSetNameBtn("btnDailyRankSetName", false);
        toggleSetNameBtn("btnDailyLbSetName", false);
        const modal = document.getElementById("dailyLeaderboardModal");
        if (modal && !modal.classList.contains("hidden")) {
          loadModalTab(activeTab, true);
        } else if (typeof State !== "undefined" && State.screen === "scoreboard" && State.config.mode === "daily") {
          syncAndLoadForScoreboard(State.dailyDateKey);
        }
      }
    });
  }

  function bindModalEvents() {
    if (modalWired) return;
    modalWired = true;
    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("click", fn);
    };
    bind("btnOpenDailyLeaderboard", () => openModal("today"));
    bind("btnDailyRankFullModal", () => openModal("today"));
    bind("btnCloseDailyLb", closeModal);
    bind("dailyLbTabToday", () => loadModalTab("today", false));
    bind("dailyLbTabYesterday", () => loadModalTab("yesterday", false));
    bind("btnDailyLbRefresh", () => loadModalTab(activeTab, true));
    bind("btnDailyRankSetName", promptSetNameForRanking);
    bind("btnDailyLbSetName", promptSetNameForRanking);
    const modal = document.getElementById("dailyLeaderboardModal");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
    }
  }

  return {
    rankEntries,
    resolveWithProfiles,
    invalidateCache,
    renderRowsHtml,
    prefetchToday,
    syncAndLoadForScoreboard,
    openModal,
    closeModal,
    bindModalEvents,
    updateLobbyBadgeFromCache
  };
})();
